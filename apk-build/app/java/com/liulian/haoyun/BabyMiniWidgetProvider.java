package com.liulian.haoyun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 宝宝喂养（2×2）：今日喂养次数、上次喂养内容与距上次多久。
 * 虽然只占一格，但保留「今天第几次 + 上次吃了什么」两个最常用信息；
 * 点数字区直接打开喂养录入，点整卡进宝宝页「今天」，没填出生日期时显示引导态。
 */
public class BabyMiniWidgetProvider extends AppWidgetProvider {

    private static final int REQ_ROOT = 50;
    private static final int REQ_FEED = 51;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetData.refreshAll(context);
    }

    /**
     * 构建 2×2 宝宝喂养视图。
     *
     * @param context 应用上下文
     * @param d       已算好的数据快照
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_baby_mini);

        if (!d.hasBaby) {
            /* 没填出生日期：引导态，点击进孕期页设置里补档案 */
            rv.setTextViewText(R.id.wmPill, "宝宝");
            rv.setTextViewText(R.id.wmFeedNum, "—");
            rv.setTextViewText(R.id.wmFeedUnit, "");
            rv.setTextViewText(R.id.wmFeedLabel, "今日喂养");
            rv.setTextViewText(R.id.wmDays, "");
            rv.setTextViewText(R.id.wmLast, "先填写宝宝出生日期");
            rv.setTextViewText(R.id.wmMeta, "打开 App 记录宝宝喂养");
            rv.setOnClickPendingIntent(R.id.wmRoot,
                    WidgetData.launchIntent(context, null, REQ_ROOT));
            rv.setOnClickPendingIntent(R.id.wmFeedBlock,
                    WidgetData.launchIntent(context, null, REQ_FEED));
            return rv;
        }

        rv.setTextViewText(R.id.wmPill, d.babyName.isEmpty() ? "宝宝" : d.babyName);
        rv.setTextViewText(R.id.wmFeedNum, String.valueOf(d.feedCount));
        rv.setTextViewText(R.id.wmFeedUnit, "次");
        rv.setTextViewText(R.id.wmFeedLabel, "今日喂养");
        rv.setTextViewText(R.id.wmDays, "第 " + d.babyDays + " 天");
        rv.setTextViewText(R.id.wmLast,
                d.lastFeedWhen.isEmpty() ? "还没有喂养记录" : ("上次 " + d.lastFeedDesc));

        /* 一行只放「距上次多久」，出生第几天已挪到上方右侧，避免窄卡片把文字截断 */
        rv.setTextViewText(R.id.wmMeta,
                d.lastFeedAgo.isEmpty() ? "今天还没记喂养" : d.lastFeedAgo);

        rv.setOnClickPendingIntent(R.id.wmRoot,
                WidgetData.launchBabyIntent(context, null, REQ_ROOT));
        rv.setOnClickPendingIntent(R.id.wmFeedBlock,
                WidgetData.launchBabyIntent(context, "add-feed", REQ_FEED));
        return rv;
    }
}
