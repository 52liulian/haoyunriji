package com.liulian.haoyun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.TimeZone;

/**
 * 桌面组件：在桌面显示当前孕周、距预产期天数、预产期与孕期进度。
 *
 * 设计要点：
 * 1. 纯原生 RemoteViews，不进 WebView，与 MainActivity 完全解耦；
 * 2. 数据直接读应用私有的 haoyun.db（同包同 uid），不联网、不新增任何权限；
 * 3. 孕周计算与页面 src/30-core.js 的 gestAge() 同口径（本地日历日期按 UTC 午夜算差）；
 * 4. App 内写库成功后由 MainActivity 调 refreshAll() 主动刷新，
 *    解决系统 updatePeriodMillis 最小 30 分钟且不保证准时导致的数据不实时；
 * 5. 不提供「一键添加到桌面」：国产 ROM（小米 / HyperOS 等）对
 *    requestPinAppWidget 有额外限制、成功与否不可靠，统一引导用户
 *    从桌面「小部件」列表手动添加，路径稳定且各家 ROM 行为一致。
 */
public class HaoyunWidgetProvider extends AppWidgetProvider {

    /** 数据库名，与 MainActivity.AndroidBridge.DB_NAME 保持一致 */
    private static final String DB_NAME = "haoyun.db";
    private static final long DAY_MS = 86400000L;
    /** 孕期总天数（LMP 起算），与页面 getEdd() 的 +280 天一致 */
    private static final int PREGNANCY_DAYS = 280;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refreshAll(context);
    }

    /**
     * 重新读库构建 RemoteViews 并推送给全部已添加的桌面组件实例。
     * MainActivity 每次写库成功后调用此方法，实现「改了就变」的准实时刷新。
     *
     * @param context 任意应用上下文（Provider 或 Activity 均可）
     */
    public static void refreshAll(Context context) {
        if (context == null) {
            return;
        }
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, HaoyunWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) {
                return;
            }
            RemoteViews rv = buildRemoteViews(context);
            manager.updateAppWidget(ids, rv);
        } catch (Exception ignored) {
            /* widget 刷新失败不影响主流程 */
        }
    }

    /**
     * 桌面是否已存在本应用的组件实例。以系统查询为单一事实来源，
     * 不依赖本地偏好，避免「桌面删了但 App 里还显示已添加」的割裂。
     */
    public static boolean isPinned(Context context) {
        try {
            AppWidgetManager awm = AppWidgetManager.getInstance(context);
            int[] ids = awm.getAppWidgetIds(new ComponentName(context, HaoyunWidgetProvider.class));
            return ids != null && ids.length > 0;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 构建一个桌面组件视图：读 profile 算孕周，无档案或解析失败显示空态。
     *
     * @param context 应用上下文
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    public static RemoteViews buildRemoteViews(Context context) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_haoyun);

        String pillText = "好孕日记";
        String weekNumText = "";
        String dayNumText = "";
        String metaText = "打开 App 填写孕期档案";
        String daysText = "";
        String pctText = "";
        int progress = 0;
        boolean hasData = false;

        SQLiteDatabase db = null;
        Cursor c = null;
        try {
            db = openReadableDb(context);
            c = db.rawQuery("SELECT lmp,edd FROM profile WHERE id=1", null);
            if (c != null && c.moveToFirst()) {
                String lmp = c.getString(0);
                String edd = c.getString(1);
                long[] info = weekInfo(lmp, edd);
                if (info != null) {
                    long days = info[0];
                    long toEdd = info[1];
                    hasData = true;

                    pillText = stageName(days);
                    weekNumText = String.valueOf(days / 7);
                    dayNumText = String.valueOf(days % 7);

                    String leftTxt;
                    if (toEdd > 0) {
                        leftTxt = "距预产期还有 " + toEdd + " 天";
                    } else if (toEdd == 0) {
                        leftTxt = "今天就是预产期";
                    } else {
                        leftTxt = "已超过预产期 " + (-toEdd) + " 天";
                    }
                    String eddStr = (edd != null && !edd.isEmpty()) ? edd : lmpPlus280(lmp);
                    metaText = eddStr.isEmpty() ? leftTxt : (leftTxt + " · 预产期 " + eddStr);

                    progress = (int) Math.max(0, Math.min(100,
                            Math.round(days * 100.0 / PREGNANCY_DAYS)));
                    daysText = "已孕 " + days + " 天";
                    pctText = progress + "%";
                }
            }
        } catch (Exception ignored) {
            /* 读库或解析失败：保持空态文案，不崩溃 */
        } finally {
            if (c != null) {
                c.close();
            }
            if (db != null) {
                db.close();
            }
        }

        rv.setTextViewText(R.id.wkPill, pillText);
        rv.setTextViewText(R.id.wkDate, todayCn());
        rv.setTextViewText(R.id.wkWeekNum, weekNumText);
        rv.setTextViewText(R.id.wkDayNum, dayNumText);
        rv.setTextViewText(R.id.wkMeta, metaText);
        rv.setTextViewText(R.id.wkDays, daysText);
        rv.setTextViewText(R.id.wkPct, pctText);
        rv.setProgressBar(R.id.wkProgress, 100, progress, false);
        /* 无档案时整行孕周数字隐藏，避免出现「0 周 0 天」的误导 */
        rv.setViewVisibility(R.id.wkWeekRow, hasData ? View.VISIBLE : View.GONE);

        /* 点击组件 → 打开应用：复用已有任务，避免在桌面点一下就新建一个 Activity */
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, 0, intent, flags);
        rv.setOnClickPendingIntent(R.id.wkRoot, pi);

        return rv;
    }

    /**
     * 计算孕周天数与距预产期天数，口径与页面 gestAge() / getEdd() 完全一致。
     *
     * @param lmp 末次月经 'YYYY-MM-DD'，可为空
     * @param edd 预产期 'YYYY-MM-DD'，可为空（空时按 LMP + 280 天）
     * @return long[]{days, toEdd}；lmp 缺失/非法或 days < 0 返回 null
     */
    private static long[] weekInfo(String lmp, String edd) {
        if (lmp == null || lmp.isEmpty()) {
            return null;
        }
        long lmpMs = parseUtcMidnight(lmp);
        if (lmpMs == Long.MIN_VALUE) {
            return null;
        }
        long todayMs = todayLocalDateUtcMidnight();
        long days = Math.round((todayMs - lmpMs) / (double) DAY_MS);
        if (days < 0) {
            return null;
        }

        long eddMs;
        if (edd != null && !edd.isEmpty()) {
            eddMs = parseUtcMidnight(edd);
            if (eddMs == Long.MIN_VALUE) {
                eddMs = lmpMs + (long) PREGNANCY_DAYS * DAY_MS;
            }
        } else {
            eddMs = lmpMs + (long) PREGNANCY_DAYS * DAY_MS;
        }
        long toEdd = Math.round((eddMs - todayMs) / (double) DAY_MS);
        return new long[]{days, toEdd};
    }

    /**
     * 孕期阶段名称，阈值与页面 src/30-core.js 的 stageOf() 一致。
     *
     * @param days 已孕天数
     * @return 孕早期 / 孕中期 / 孕晚期
     */
    private static String stageName(long days) {
        if (days < 98) {
            return "孕早期";
        }
        if (days < 196) {
            return "孕中期";
        }
        return "孕晚期";
    }

    /** 今天（本地时区）的中文日期，如 '12月15日'，与页面 fmtCN(todayStr()) 一致 */
    private static String todayCn() {
        Calendar now = Calendar.getInstance();
        return (now.get(Calendar.MONTH) + 1) + "月" + now.get(Calendar.DAY_OF_MONTH) + "日";
    }

    /** lmp + 280 天 → 'YYYY-MM-DD'，与页面 getEdd() 的 fallback 一致 */
    private static String lmpPlus280(String lmp) {
        long ms = parseUtcMidnight(lmp);
        if (ms == Long.MIN_VALUE) {
            return "";
        }
        return formatUtcDate(ms + (long) PREGNANCY_DAYS * DAY_MS);
    }

    /** 'YYYY-MM-DD' → 该日 UTC 午夜的毫秒数；非法返回 Long.MIN_VALUE */
    private static long parseUtcMidnight(String s) {
        try {
            String[] p = s.trim().split("-");
            if (p.length != 3) {
                return Long.MIN_VALUE;
            }
            int y = Integer.parseInt(p[0]);
            int m = Integer.parseInt(p[1]);
            int d = Integer.parseInt(p[2]);
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.clear();
            cal.set(y, m - 1, d);
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return Long.MIN_VALUE;
        }
    }

    /**
     * 今天（本地时区）的日历日期 → 对应 UTC 午夜毫秒。
     * 等价于页面 d2n(todayStr())：todayStr 取本地日期，d2n 按 UTC 解析。
     */
    private static long todayLocalDateUtcMidnight() {
        Calendar now = Calendar.getInstance();
        int y = now.get(Calendar.YEAR);
        int m = now.get(Calendar.MONTH);
        int d = now.get(Calendar.DAY_OF_MONTH);
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.clear();
        cal.set(y, m, d);
        return cal.getTimeInMillis();
    }

    /** UTC 毫秒 → 'YYYY-MM-DD' */
    private static String formatUtcDate(long ms) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        return cal.get(Calendar.YEAR) + "-"
                + pad(cal.get(Calendar.MONTH) + 1) + "-"
                + pad(cal.get(Calendar.DAY_OF_MONTH));
    }

    private static String pad(int n) {
        return n < 10 ? "0" + n : String.valueOf(n);
    }

    /**
     * 打开数据库并确保 profile 表存在。
     * widget 可能在 App 首次启动前就被添加到桌面，此时表尚未由 MainActivity 创建；
     * 这里就地建表（IF NOT EXISTS），保证读空态不崩。表结构与 MainActivity.openDb() 一致。
     */
    private static SQLiteDatabase openReadableDb(Context context) {
        SQLiteDatabase db = context.openOrCreateDatabase(DB_NAME, Context.MODE_PRIVATE, null);
        try {
            db.execSQL("CREATE TABLE IF NOT EXISTS profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), "
                    + "name TEXT, lmp TEXT, edd TEXT, height TEXT, preWeight TEXT, "
                    + "province TEXT, city TEXT)");
        } catch (Exception ignored) {
            /* 建表失败不阻断：读空态时 rawQuery 会抛异常，由外层兜底 */
        }
        return db;
    }
}
