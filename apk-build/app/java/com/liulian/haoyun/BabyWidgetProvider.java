package com.liulian.haoyun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 宝宝喂养（4×2）：今日喂养次数、今日母乳时长与瓶喂奶量、上次喂养与距今多久。
 * 点整卡进入宝宝页「今天」；点喂养数字区直接打开喂养录入表单；未填出生日期时显示空态。
 */
public class BabyWidgetProvider extends AppWidgetProvider {

    private static final int REQ_ROOT = 40;
    private static final int REQ_FEED = 41;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetData.refreshAll(context);
    }

    /**
     * 构建 4×2 宝宝喂养视图。
     *
     * @param context 应用上下文
     * @param d       已算好的数据快照
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_baby);
        rv.setTextViewText(R.id.wfDate, WidgetData.todayCn());

        if (!d.hasBaby) {
            /* 没填出生日期：整卡引导态，点击进孕期页设置里补档案 */
            rv.setTextViewText(R.id.wfPill, "宝宝");
            rv.setTextViewText(R.id.wfFeedNum, "—");
            rv.setTextViewText(R.id.wfFeedUnit, "");
            rv.setTextViewText(R.id.wfFeedLabel, "今日喂养");
            rv.setTextViewText(R.id.wfFeedAgo, "");
            rv.setTextViewText(R.id.wfFeedDetail, "先填写宝宝出生日期");
            rv.setTextViewText(R.id.wfLast, "");
            rv.setViewVisibility(R.id.wfLast, View.GONE);
            rv.setTextViewText(R.id.wfMeta, "打开 App 记录宝宝喂养");
            rv.setOnClickPendingIntent(R.id.wfRoot,
                    WidgetData.launchIntent(context, null, REQ_ROOT));
            rv.setOnClickPendingIntent(R.id.wfFeedBlock,
                    WidgetData.launchIntent(context, null, REQ_FEED));
            return rv;
        }

        rv.setTextViewText(R.id.wfPill, d.babyName.isEmpty() ? "宝宝" : d.babyName);
        rv.setTextViewText(R.id.wfFeedNum, String.valueOf(d.feedCount));
        rv.setTextViewText(R.id.wfFeedUnit, "次");
        rv.setTextViewText(R.id.wfFeedLabel, "今日喂养");
        rv.setTextViewText(R.id.wfFeedAgo, d.lastFeedAgo);
        rv.setViewVisibility(R.id.wfFeedAgo, d.lastFeedAgo.isEmpty() ? View.GONE : View.VISIBLE);

        /* 今日母乳时长与瓶喂 / 配方奶量：只写数值，不下判断 */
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

        if (d.lastFeedWhen.isEmpty()) {
            rv.setTextViewText(R.id.wfLast, "还没有喂养记录");
        } else {
            rv.setTextViewText(R.id.wfLast,
                    "上次 " + d.lastFeedWhen + (d.lastFeedDesc.isEmpty() ? "" : " · " + d.lastFeedDesc));
        }
        rv.setViewVisibility(R.id.wfLast, View.VISIBLE);

        /* 底部：出生第几天 + 今日睡眠 + 大小便次数 */
        StringBuilder meta = new StringBuilder("出生第 ").append(d.babyDays).append(" 天");
        String sleep = WidgetData.fmtMinutes(d.sleepMin);
        if (!sleep.isEmpty()) {
            meta.append(" · 睡眠 ").append(sleep);
        }
        if (d.diaperCount > 0) {
            meta.append(" · 大小便 ").append(d.diaperCount).append(" 次");
        }
        rv.setTextViewText(R.id.wfMeta, meta.toString());

        rv.setOnClickPendingIntent(R.id.wfRoot,
                WidgetData.launchBabyIntent(context, null, REQ_ROOT));
        rv.setOnClickPendingIntent(R.id.wfFeedBlock,
                WidgetData.launchBabyIntent(context, "add-feed", REQ_FEED));
        return rv;
    }
}
