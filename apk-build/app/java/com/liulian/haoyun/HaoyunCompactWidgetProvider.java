package com.liulian.haoyun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 精简条（4×1）：只显示孕周、距预产期与孕期进度。
 * 适合想要「一眼看孕周」又不想占两行的场景，点击整条进概览页。
 */
public class HaoyunCompactWidgetProvider extends AppWidgetProvider {

    private static final int REQ_ROOT = 10;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetData.refreshAll(context);
    }

    /**
     * 构建 4×1 精简条视图。
     *
     * @param context 应用上下文
     * @param d       已算好的数据快照
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d) {
        RemoteViews rv = new RemoteViews(context.getPackageName(),
                R.layout.widget_haoyun_compact);
        if (!d.hasProfile()) {
            rv.setTextViewText(R.id.wcWeekNum, "");
            rv.setTextViewText(R.id.wcDayNum, "");
            rv.setTextViewText(R.id.wcMeta, "打开 App 填写孕期档案");
            rv.setTextViewText(R.id.wcPct, "");
            rv.setProgressBar(R.id.wcProgress, 100, 0, false);
        } else {
            rv.setTextViewText(R.id.wcWeekNum, String.valueOf(d.weekNum()));
            rv.setTextViewText(R.id.wcDayNum, String.valueOf(d.dayNum()));
            String leftTxt;
            if (d.toEdd > 0) {
                leftTxt = "距预产期还有 " + d.toEdd + " 天";
            } else if (d.toEdd == 0) {
                leftTxt = "今天就是预产期";
            } else {
                leftTxt = "已超过预产期 " + (-d.toEdd) + " 天";
            }
            rv.setTextViewText(R.id.wcMeta, leftTxt + " · " + d.stage);
            rv.setTextViewText(R.id.wcPct, d.pct + "%");
            rv.setProgressBar(R.id.wcProgress, 100, d.pct, false);
        }
        rv.setOnClickPendingIntent(R.id.wcRoot,
                WidgetData.launchIntent(context, null, REQ_ROOT));
        return rv;
    }
}
