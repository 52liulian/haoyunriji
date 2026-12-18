package com.liulian.haoyun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 宝宝喂养（4×2）：两页轮播，点右上角日期胶囊切换。
 *
 * 第 1 页 今日喂养：次数、母乳时长与奶量、上次喂养与距今多久、出生第几天与今日睡眠 / 大小便；
 * 第 2 页 下次疫苗：疫苗名 + 剂次、建议接种日期、还有几天，点正文进疫苗页。
 * 点第 1 页的数字区直接打开喂养录入，点整卡进宝宝页「今天」。
 */
public class BabyWidgetProvider extends AppWidgetProvider {

    private static final String ACTION_CYCLE = "com.liulian.haoyun.babywidget.CYCLE";
    private static final String PREFS = "haoyun_baby_widget";
    private static final int PAGE_COUNT = 2;

    private static final int REQ_ROOT = 40;
    private static final int REQ_FEED = 41;
    private static final int REQ_VAC = 42;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetData.refreshAll(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_CYCLE.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,
                    AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
                cyclePage(context, id);
            }
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        SharedPreferences.Editor e =
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        for (int i = 0; appWidgetIds != null && i < appWidgetIds.length; i++) {
            e.remove("page_" + appWidgetIds[i]);
        }
        e.apply();
        super.onDeleted(context, appWidgetIds);
    }

    /** 读取某个实例当前停在第几页（0 起） */
    private static int pageOf(Context context, int appWidgetId) {
        int p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getInt("page_" + appWidgetId, 0);
        return (p % PAGE_COUNT + PAGE_COUNT) % PAGE_COUNT;
    }

    /**
     * 切到下一页并只重画这一个实例。
     *
     * @param context     应用上下文
     * @param appWidgetId 组件实例 id
     */
    private static void cyclePage(Context context, int appWidgetId) {
        try {
            int next = (pageOf(context, appWidgetId) + 1) % PAGE_COUNT;
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putInt("page_" + appWidgetId, next).apply();
            AppWidgetManager.getInstance(context).updateAppWidget(appWidgetId,
                    build(context, WidgetData.load(context), appWidgetId));
        } catch (Exception ignored) {
            /* 切换失败保持原样，不影响桌面其它组件 */
        }
    }

    /**
     * 构造「切到下一页」的点击 PendingIntent。
     *
     * @param context     应用上下文
     * @param appWidgetId 组件实例 id，用于让每个实例的 PendingIntent 互不覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    private static PendingIntent cycleIntent(Context context, int appWidgetId) {
        Intent intent = new Intent(context, BabyWidgetProvider.class);
        intent.setAction(ACTION_CYCLE);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, appWidgetId, intent, flags);
    }

    /**
     * 构建 4×2 宝宝喂养视图。
     *
     * @param context     应用上下文
     * @param d           已算好的数据快照
     * @param appWidgetId 组件实例 id（决定当前显示第几页）
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d, int appWidgetId) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_baby);
        int page = pageOf(context, appWidgetId);

        rv.setTextViewText(R.id.wfDateChip,
                WidgetData.todayCn() + " · " + (page + 1) + "/" + PAGE_COUNT);
        rv.setInt(R.id.wfFlip, "setDisplayedChild", page);
        rv.setOnClickPendingIntent(R.id.wfDateChip, cycleIntent(context, appWidgetId));
        rv.setOnClickPendingIntent(R.id.wfRoot,
                WidgetData.launchBabyIntent(context, null, REQ_ROOT));
        rv.setOnClickPendingIntent(R.id.wfFeedBlock,
                WidgetData.launchBabyIntent(context, "add-feed", REQ_FEED));
        rv.setOnClickPendingIntent(R.id.wfPage2,
                WidgetData.launchBabyTab(context, "vaccine", REQ_VAC));

        if (!d.hasBaby) {
            /* 没填出生日期：两页都给引导态，点击进孕期页设置里补档案 */
            rv.setTextViewText(R.id.wfPill, "宝宝");
            rv.setTextViewText(R.id.wfDays, "");
            rv.setTextViewText(R.id.wfFeedNum, "—");
            rv.setTextViewText(R.id.wfFeedUnit, "");
            rv.setTextViewText(R.id.wfFeedLabel, "今日喂养");
            rv.setTextViewText(R.id.wfFeedAgo, "");
            rv.setTextViewText(R.id.wfFeedDetail, "先填写宝宝出生日期");
            rv.setTextViewText(R.id.wfLast, "");
            rv.setViewVisibility(R.id.wfLast, View.GONE);
            rv.setTextViewText(R.id.wfMeta, "打开 App 记录宝宝喂养");
            rv.setTextViewText(R.id.wfVacName, "先填写出生日期");
            rv.setTextViewText(R.id.wfVacDose, "");
            rv.setTextViewText(R.id.wfVacDate, "");
            rv.setTextViewText(R.id.wfVacWhen, "");
            return rv;
        }

        /* 顶部昵称与出生天数 */
        rv.setTextViewText(R.id.wfPill, d.babyName.isEmpty() ? "宝宝" : d.babyName);
        rv.setTextViewText(R.id.wfDays, "第 " + d.babyDays + " 天");

        /* 第 1 页：今日喂养 */
        rv.setTextViewText(R.id.wfFeedNum, String.valueOf(d.feedCount));
        rv.setTextViewText(R.id.wfFeedUnit, "次");
        rv.setTextViewText(R.id.wfFeedLabel, "今日喂养");
        rv.setTextViewText(R.id.wfFeedAgo, d.lastFeedAgo);
        rv.setViewVisibility(R.id.wfFeedAgo, d.lastFeedAgo.isEmpty() ? View.GONE : View.VISIBLE);

        StringBuilder detail = new StringBuilder();
        if (d.feedBreastMin > 0) {
            detail.append("母乳 ").append(d.feedBreastMin).append(" 分钟");
        }
        if (d.feedBottleMl > 0) {
            if (detail.length() > 0) {
                detail.append(" · ");
            }
            detail.append("瓶喂 / 配方 ").append(d.feedBottleMl).append(" ml");
        }
        rv.setTextViewText(R.id.wfFeedDetail,
                detail.length() > 0 ? detail.toString() : "今天还没记喂养");

        rv.setTextViewText(R.id.wfLast,
                d.lastFeedWhen.isEmpty() ? "还没有喂养记录"
                        : ("上次 " + d.lastFeedWhen + (d.lastFeedDesc.isEmpty() ? "" : " · " + d.lastFeedDesc)));
        rv.setViewVisibility(R.id.wfLast, View.VISIBLE);

        StringBuilder meta = new StringBuilder("出生第 ").append(d.babyDays).append(" 天");
        String sleep = WidgetData.fmtMinutes(d.sleepMin);
        if (!sleep.isEmpty()) {
            meta.append(" · 睡眠 ").append(sleep);
        }
        if (d.diaperCount > 0) {
            meta.append(" · 大小便 ").append(d.diaperCount).append(" 次");
        }
        rv.setTextViewText(R.id.wfMeta, meta.toString());

        /* 第 2 页：下次疫苗 */
        rv.setTextViewText(R.id.wfVacName, d.nextVaccineName);
        rv.setTextViewText(R.id.wfVacDose, d.nextVaccineDose);
        rv.setTextViewText(R.id.wfVacDate, d.nextVaccineDate);
        rv.setTextViewText(R.id.wfVacWhen, d.nextVaccineWhen);
        return rv;
    }
}
