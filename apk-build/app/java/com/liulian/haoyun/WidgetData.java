package com.liulian.haoyun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * 桌面组件的共享数据层：一次读库算出所有尺寸组件需要的字段。
 *
 * 设计要点：
 * 1. 三个尺寸（4×2 孕周 / 4×1 精简 / 2×2 今日）共用同一份计算，避免各自重写口径；
 * 2. 孕周、进度、阶段、下次产检的判定规则与页面 src 一一对应，改口径时两边同时改；
 * 3. 只读本应用私有的 haoyun.db，不联网、不需要任何权限。
 */
final class WidgetData {

    /** 数据库名，与 MainActivity.AndroidBridge.DB_NAME 保持一致 */
    private static final String DB_NAME = "haoyun.db";
    private static final long DAY_MS = 86400000L;
    /** 孕期总天数（LMP 起算），与页面 getEdd() 的 +280 天一致 */
    static final int PREGNANCY_DAYS = 280;
    /** 待产包预设项数，与 src/38-views-birth.js 的 BAG_CATS 预设条数一致 */
    private static final int PRESET_BAG_TOTAL = 27;

    /**
     * 产检计划：与页面 src/32-data-exam.js 的 PLAN 完全一致（天数区间，按 LMP 起算）。
     * 顺序即优先级，nextExam 取第一个「未完成且没超过建议期」的项。
     */
    private static final String[][] PLAN = {
            {"us1", "42", "63"},
            {"nt", "77", "97"},
            {"tang", "105", "140"},
            {"struct", "140", "168"},
            {"ogtt", "168", "196"},
            {"nst", "224", "280"},
            {"gbs", "245", "259"}
    };

    /** 检查项 key → 中文名，与页面 EXAM_TYPES 的 label 一致 */
    private static final Map<String, String> TYPE_LABEL = new HashMap<String, String>();

    static {
        TYPE_LABEL.put("us1", "早孕B超");
        TYPE_LABEL.put("nt", "NT 检查");
        TYPE_LABEL.put("tang", "唐氏筛查");
        TYPE_LABEL.put("nipt", "无创 DNA");
        TYPE_LABEL.put("amnio", "羊水穿刺");
        TYPE_LABEL.put("struct", "大排畸B超");
        TYPE_LABEL.put("ogtt", "糖耐量试验");
        TYPE_LABEL.put("routine", "血尿常规");
        TYPE_LABEL.put("thyroid", "甲功 / 肝肾功能");
        TYPE_LABEL.put("nst", "胎心监护 NST");
        TYPE_LABEL.put("us2", "孕晚期B超");
        TYPE_LABEL.put("gbs", "B 族链球菌");
        TYPE_LABEL.put("other", "其他检查");
    }

    /** 有档案时 days >= 0；无档案时 days = -1，各组件显示空态 */
    int days = -1;
    /** 距预产期天数，可为负（已过预产期） */
    long toEdd = 0;
    /** 预产期 'YYYY-MM-DD' */
    String edd = "";
    /** 孕期进度百分比 0–100 */
    int pct = 0;
    /** 孕期阶段：孕早期 / 孕中期 / 孕晚期 */
    String stage = "";
    /** 下次产检名称，如「NT 检查」；无待做项时为空 */
    String nextExam = "";
    /** 下次产检时间提示，如「现在可做」「约 2 周后」 */
    String nextExamWhen = "";
    /** 下次产检的建议日期区间，如「11-26 ~ 12-10」 */
    String examWindow = "";
    /** 待产包：已备项数 / 总项数 */
    int bagDone = 0;
    int bagTotal = 0;
    /** 今日补剂：已打卡项数 / 清单总项数 */
    int suppDone = 0;
    int suppTotal = 0;
    /** 最新体重（kg，两位小数去尾）与较孕前增重；无数据时为空 */
    String weight = "";
    String weightGain = "";

    /** 末次月经对应的 UTC 午夜毫秒，用于把产检计划天数换算成日期 */
    private long lmpMs = Long.MIN_VALUE;

    /** 是否有可用孕期档案 */
    boolean hasProfile() {
        return days >= 0;
    }

    /** 孕周文本：24 周 4 天 → 24 / 4 分开返回，供布局用不同字号 */
    int weekNum() {
        return days < 0 ? 0 : days / 7;
    }

    int dayNum() {
        return days < 0 ? 0 : days % 7;
    }

    /**
     * 读库并算出所有组件需要的字段。
     * 任何异常都吞掉，返回空态数据，保证桌面组件不会因数据问题崩溃。
     *
     * @param context 应用上下文
     * @return 计算好的快照，永不为 null
     */
    static WidgetData load(Context context) {
        WidgetData d = new WidgetData();
        SQLiteDatabase db = null;
        try {
            db = context.openOrCreateDatabase(DB_NAME, Context.MODE_PRIVATE, null);
            ensureTables(db);
            readProfile(db, d);
            if (d.hasProfile()) {
                readNextExam(db, d);
            }
            readWeights(db, d);
            readSupplements(db, d);
            readDeliveryBag(db, d);
        } catch (Exception ignored) {
            /* 读库失败：保持空态 */
        } finally {
            if (db != null) {
                db.close();
            }
        }
        return d;
    }

    /** 建表兜底：组件可能在 App 首次启动前就被添加到桌面 */
    private static void ensureTables(SQLiteDatabase db) {
        try {
            db.execSQL("CREATE TABLE IF NOT EXISTS profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), "
                    + "name TEXT, lmp TEXT, edd TEXT, height TEXT, preWeight TEXT, "
                    + "province TEXT, city TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS exams ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, type TEXT, hospital TEXT, "
                    + "result TEXT, fee TEXT, feeType TEXT, note TEXT, created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS weights ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, kg TEXT, note TEXT, "
                    + "created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS misc (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
        } catch (Exception ignored) {
            /* 建表失败不阻断，后续查询异常由外层兜底 */
        }
    }

    /** 读档案：算孕周、预产期、进度、阶段 */
    private static void readProfile(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT lmp,edd FROM profile WHERE id=1", null);
            if (c == null || !c.moveToFirst()) {
                return;
            }
            String lmp = c.getString(0);
            String edd = c.getString(1);
            long lmpMs = parseUtcMidnight(lmp);
            if (lmpMs == Long.MIN_VALUE) {
                return;
            }
            long todayMs = todayLocalDateUtcMidnight();
            long days = Math.round((todayMs - lmpMs) / (double) DAY_MS);
            if (days < 0) {
                return;
            }
            long eddMs = parseUtcMidnight(edd);
            if (eddMs == Long.MIN_VALUE) {
                eddMs = lmpMs + (long) PREGNANCY_DAYS * DAY_MS;
            }
            d.days = (int) days;
            d.lmpMs = lmpMs;
            d.toEdd = Math.round((eddMs - todayMs) / (double) DAY_MS);
            d.edd = (edd != null && !edd.isEmpty()) ? edd.trim() : formatUtcDate(eddMs);
            d.pct = (int) Math.max(0, Math.min(100,
                    Math.round(days * 100.0 / PREGNANCY_DAYS)));
            d.stage = stageName(d.days);
        } catch (Exception ignored) {
            /* 保持空态 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 下次产检：与页面 nextPlanItem() 同口径 */
    private static void readNextExam(SQLiteDatabase db, WidgetData d) {
        Set<String> done = new HashSet<String>();
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT type FROM exams", null);
            while (c != null && c.moveToNext()) {
                String t = c.getString(0);
                if (t != null) {
                    done.add(t);
                }
            }
        } catch (Exception ignored) {
            /* 当作没有任何已完成项 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
        for (int i = 0; i < PLAN.length; i++) {
            String key = PLAN[i][0];
            int from = Integer.parseInt(PLAN[i][1]);
            int to = Integer.parseInt(PLAN[i][2]);
            if (done.contains(key)) {
                continue;
            }
            if (d.days > to) {
                continue;
            }
            String label = TYPE_LABEL.get(key);
            d.nextExam = label == null ? "产检" : label;
            if (d.days >= from) {
                d.nextExamWhen = "现在可做";
            } else {
                int wait = (int) Math.ceil((from - d.days) / 7.0);
                d.nextExamWhen = "约 " + wait + " 周后";
            }
            /* 建议日期区间：LMP + from 天 ~ LMP + to 天，页面口径同样按天数区间 */
            if (d.lmpMs != Long.MIN_VALUE) {
                d.examWindow = formatMonthDay(d.lmpMs + (long) from * DAY_MS)
                        + " ~ " + formatMonthDay(d.lmpMs + (long) to * DAY_MS);
            }
            return;
        }
    }

    /**
     * 待产包进度：misc.deliveryBag = {checked:{id:true}, custom:[{id,name,cat}]}。
     * 总项数 = 预设项数 + 自定义项数；预设固定 27 项（与 src/38-views-birth.js 的 BAG_CATS 一致），
     * 若后续调整预设条数，需同步这里的常量。
     */
    private static void readDeliveryBag(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT v FROM misc WHERE k='deliveryBag'", null);
            int custom = 0;
            int done = 0;
            if (c != null && c.moveToFirst()) {
                JSONObject o = new JSONObject(c.getString(0));
                JSONObject checked = o.optJSONObject("checked");
                if (checked != null) {
                    done = checked.length();
                }
                JSONArray arr = o.optJSONArray("custom");
                if (arr != null) {
                    custom = arr.length();
                }
            }
            d.bagTotal = PRESET_BAG_TOTAL + custom;
            d.bagDone = Math.min(done, d.bagTotal);
        } catch (Exception ignored) {
            /* 无待产包数据：保持 0 / 预设总数 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 最新体重与较孕前增重 */
    private static void readWeights(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        String preWeight = "";
        try {
            c = db.rawQuery("SELECT preWeight FROM profile WHERE id=1", null);
            if (c != null && c.moveToFirst()) {
                preWeight = c.getString(0) == null ? "" : c.getString(0).trim();
            }
            c.close();
            c = null;
            c = db.rawQuery("SELECT kg FROM weights WHERE kg IS NOT NULL AND kg<>'' "
                    + "ORDER BY date DESC, created DESC LIMIT 1", null);
            if (c != null && c.moveToFirst()) {
                String kg = c.getString(0);
                double latest = Double.parseDouble(kg);
                d.weight = trimNum(latest);
                double pre = 0;
                boolean hasPre = false;
                try {
                    pre = Double.parseDouble(preWeight);
                    hasPre = pre > 0;
                } catch (Exception ignored) {
                    hasPre = false;
                }
                if (hasPre) {
                    double gain = latest - pre;
                    d.weightGain = (gain >= 0 ? "+" : "") + trimNum(gain);
                }
            }
        } catch (Exception ignored) {
            /* 无体重数据或解析失败：保持空 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 今日补剂打卡进度：misc.supplements = {items:[{id,name}], days:{'YYYY-MM-DD':[id]}} */
    private static void readSupplements(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT v FROM misc WHERE k='supplements'", null);
            if (c == null || !c.moveToFirst()) {
                return;
            }
            JSONObject o = new JSONObject(c.getString(0));
            JSONArray items = o.optJSONArray("items");
            if (items == null) {
                return;
            }
            Set<String> ids = new HashSet<String>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && it.optString("id").length() > 0) {
                    ids.add(it.optString("id"));
                }
            }
            d.suppTotal = ids.size();
            JSONObject days = o.optJSONObject("days");
            if (days == null) {
                return;
            }
            JSONArray today = days.optJSONArray(todayStr());
            if (today == null) {
                return;
            }
            int hit = 0;
            for (int i = 0; i < today.length(); i++) {
                if (ids.contains(today.optString(i))) {
                    hit++;
                }
            }
            d.suppDone = hit;
        } catch (Exception ignored) {
            /* JSON 结构异常：当作没有补剂清单 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /**
     * 桌面是否已添加任意尺寸的本应用组件。
     * 三种尺寸分别查询，任一存在即视为「已添加」。
     *
     * @param context 应用上下文
     * @return true 表示桌面上至少有一个本应用组件
     */
    static boolean isAnyPinned(Context context) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            Class<?>[] all = {HaoyunWidgetProvider.class,
                    HaoyunCompactWidgetProvider.class, HaoyunTodayWidgetProvider.class};
            for (int i = 0; i < all.length; i++) {
                int[] ids = manager.getAppWidgetIds(new ComponentName(context, all[i]));
                if (ids != null && ids.length > 0) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 刷新全部尺寸的桌面组件。
     * App 内每次写库成功后由 MainActivity 调用，实现「改了就变」。
     *
     * @param context 任意应用上下文
     */
    static void refreshAll(Context context) {
        if (context == null) {
            return;
        }
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            WidgetData data = load(context);
            update(manager, context, HaoyunWidgetProvider.class, data);
            update(manager, context, HaoyunCompactWidgetProvider.class, data);
            update(manager, context, HaoyunTodayWidgetProvider.class, data);
        } catch (Exception ignored) {
            /* 组件刷新失败不影响主流程 */
        }
    }

    private static void update(AppWidgetManager manager, Context context,
                               Class<?> provider, WidgetData data) {
        try {
            ComponentName cn = new ComponentName(context, provider);
            int[] ids = manager.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) {
                return;
            }
            if (provider == HaoyunWidgetProvider.class) {
                /* 4×2 的轮播页状态按实例保存，必须逐个构建 */
                for (int i = 0; i < ids.length; i++) {
                    manager.updateAppWidget(ids[i],
                            HaoyunWidgetProvider.build(context, data, ids[i]));
                }
                return;
            }
            android.widget.RemoteViews rv;
            if (provider == HaoyunCompactWidgetProvider.class) {
                rv = HaoyunCompactWidgetProvider.build(context, data);
            } else {
                rv = HaoyunTodayWidgetProvider.build(context, data);
            }
            manager.updateAppWidget(ids, rv);
        } catch (Exception ignored) {
            /* 单个组件刷新失败不影响其它 */
        }
    }

    /**
     * 构造点击组件打开 App 的 PendingIntent。
     *
     * @param context 应用上下文
     * @param tab     目标 Tab（home / metrics / exams / timeline），空则停在概览
     * @param reqCode 不同点击区域用不同 requestCode，避免 PendingIntent 互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchIntent(Context context, String tab, int reqCode) {
        return launchIntent(context, tab, null, reqCode);
    }

    /**
     * 构造点击组件打开 App 的 PendingIntent（可带页面内快捷动作）。
     *
     * @param context 应用上下文
     * @param tab     目标 Tab，空则停在概览
     * @param action  页面内快捷动作：add-weight（体重录入）/ supp（补剂打卡）/ null
     * @param reqCode 不同点击区域用不同 requestCode，避免 PendingIntent 互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchIntent(Context context, String tab, String action, int reqCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (tab != null && tab.length() > 0) {
            intent.putExtra(MainActivity.EXTRA_TAB, tab);
        }
        if (action != null && action.length() > 0) {
            intent.putExtra(MainActivity.EXTRA_ACTION, action);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }

    /** 孕期阶段名称，阈值与页面 stageOf() 一致 */
    private static String stageName(int days) {
        if (days < 98) {
            return "孕早期";
        }
        if (days < 196) {
            return "孕中期";
        }
        return "孕晚期";
    }

    /** 'YYYY-MM-DD' → 该日 UTC 午夜的毫秒数；非法返回 Long.MIN_VALUE */
    private static long parseUtcMidnight(String s) {
        try {
            if (s == null) {
                return Long.MIN_VALUE;
            }
            String[] p = s.trim().split("-");
            if (p.length != 3) {
                return Long.MIN_VALUE;
            }
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.clear();
            cal.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]));
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return Long.MIN_VALUE;
        }
    }

    /** 今天（本地时区）的日历日期 → 对应 UTC 午夜毫秒，等价页面 d2n(todayStr()) */
    private static long todayLocalDateUtcMidnight() {
        Calendar now = Calendar.getInstance();
        int y = now.get(Calendar.YEAR);
        int m = now.get(Calendar.MONTH);
        int day = now.get(Calendar.DAY_OF_MONTH);
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.clear();
        cal.set(y, m, day);
        return cal.getTimeInMillis();
    }

    /** 今天的 'YYYY-MM-DD'（本地时区），与页面 todayStr() 一致 */
    static String todayStr() {
        Calendar now = Calendar.getInstance();
        return now.get(Calendar.YEAR) + "-" + pad(now.get(Calendar.MONTH) + 1)
                + "-" + pad(now.get(Calendar.DAY_OF_MONTH));
    }

    /** 今天的中文日期，如 '12月15日'，与页面 fmtCN(todayStr()) 一致 */
    static String todayCn() {
        Calendar now = Calendar.getInstance();
        return (now.get(Calendar.MONTH) + 1) + "月" + now.get(Calendar.DAY_OF_MONTH) + "日";
    }

    /** UTC 毫秒 → 'MM-dd'，用于产检建议日期区间 */
    private static String formatMonthDay(long ms) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        return pad(cal.get(Calendar.MONTH) + 1) + "-" + pad(cal.get(Calendar.DAY_OF_MONTH));
    }

    /** UTC 毫秒 → 'YYYY-MM-DD' */
    private static String formatUtcDate(long ms) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        return cal.get(Calendar.YEAR) + "-" + pad(cal.get(Calendar.MONTH) + 1)
                + "-" + pad(cal.get(Calendar.DAY_OF_MONTH));
    }

    /** 数字保留一位小数并去掉多余的 .0，用于体重与增重 */
    private static String trimNum(double v) {
        String s = String.format(java.util.Locale.US, "%.1f", v);
        if (s.endsWith(".0")) {
            s = s.substring(0, s.length() - 2);
        }
        return s;
    }

    private static String pad(int n) {
        return n < 10 ? "0" + n : String.valueOf(n);
    }

    private WidgetData() {
    }
}
