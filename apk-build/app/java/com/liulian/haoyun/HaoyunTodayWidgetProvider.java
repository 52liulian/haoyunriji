package com.liulian.haoyun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 今日（2×2）：今日补剂打卡进度与体重 / 较孕前增重。
 * 点击上半区进指标页（补剂打卡入口），点击底部孕周行进概览页。
 */
public class HaoyunTodayWidgetProvider extends AppWidgetProvider {

    private static final int REQ_METRICS = 20;
    private static final int REQ_HOME = 21;
    private static final int REQ_SUPP = 22;
    private static final int REQ_WEIGHT = 23;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetData.refreshAll(context);
    }

    /**
     * 构建 2×2 今日视图。
     *
     * @param context 应用上下文
     * @param d       已算好的数据快照
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_haoyun_today);
        rv.setTextViewText(R.id.wdDate, WidgetData.todayCn());

        /* 补剂打卡 */
        if (d.suppTotal <= 0) {
            rv.setTextViewText(R.id.wdSuppNum, "—");
            rv.setTextViewText(R.id.wdSuppLabel, "未设置补剂清单");
        } else if (d.suppDone >= d.suppTotal) {
            rv.setTextViewText(R.id.wdSuppNum, d.suppDone + "/" + d.suppTotal);
            rv.setTextViewText(R.id.wdSuppLabel, "补剂已全部打卡");
        } else {
            rv.setTextViewText(R.id.wdSuppNum, d.suppDone + "/" + d.suppTotal);
            rv.setTextViewText(R.id.wdSuppLabel, "补剂打卡");
        }

        /* 体重与增重 */
        if (d.weight.isEmpty()) {
            rv.setTextViewText(R.id.wdWeight, "还没有体重记录");
            rv.setTextViewText(R.id.wdWeightGain, "");
            rv.setViewVisibility(R.id.wdWeightGain, View.GONE);
        } else {
            rv.setTextViewText(R.id.wdWeight, "体重 " + d.weight + " kg");
            rv.setViewVisibility(R.id.wdWeightGain, View.VISIBLE);
            rv.setTextViewText(R.id.wdWeightGain,
                    d.weightGain.isEmpty() ? "未填写孕前体重" : ("较孕前 " + d.weightGain + " kg"));
        }

        /* 底部孕周提示 */
        if (d.hasProfile()) {
            rv.setTextViewText(R.id.wdMeta, "孕 " + d.weekNum() + " 周 " + d.dayNum() + " 天");
            rv.setViewVisibility(R.id.wdMeta, View.VISIBLE);
        } else {
            rv.setTextViewText(R.id.wdMeta, "打开 App 填写孕期档案");
            rv.setViewVisibility(R.id.wdMeta, View.VISIBLE);
        }

        rv.setOnClickPendingIntent(R.id.wdRoot,
                WidgetData.launchIntent(context, "metrics", REQ_METRICS));
        rv.setOnClickPendingIntent(R.id.wdMeta,
                WidgetData.launchIntent(context, null, REQ_HOME));
        /* 分区直达：点补剂区直接弹打卡，点体重区直接开体重录入 */
        rv.setOnClickPendingIntent(R.id.wdSuppBlock,
                WidgetData.launchIntent(context, "metrics", "supp", REQ_SUPP));
        rv.setOnClickPendingIntent(R.id.wdWeight,
                WidgetData.launchIntent(context, "metrics", "add-weight", REQ_WEIGHT));
        rv.setOnClickPendingIntent(R.id.wdWeightGain,
                WidgetData.launchIntent(context, "metrics", "add-weight", REQ_WEIGHT));
        return rv;
    }
}
