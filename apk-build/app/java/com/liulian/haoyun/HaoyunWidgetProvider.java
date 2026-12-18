package com.liulian.haoyun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 桌面组件 · 孕周主卡（4×2）：照概览页头部卡面的排版节奏。
 *
 * 卡面用 ViewFlipper 分三页轮播，点右上角日期胶囊切换下一页：
 * 第 1 页 孕周与孕期进度（不放「生成孕周卡片」按钮），第 2 页 下次产检，第 3 页 待产包进度。
 * 点页面主体分别进入 App 的概览 / 产检 / 待产页面。
 * 轮播页状态按 appWidgetId 存在 SharedPreferences 里，只当纯 UI 状态用。
 */
public class HaoyunWidgetProvider extends AppWidgetProvider {

    /** 切换下一页的广播动作（组件内部使用） */
    private static final String ACTION_CYCLE = "com.liulian.haoyun.widget.CYCLE";
    private static final String PREFS = "haoyun_widget_state";
    private static final int PAGE_COUNT = 3;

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
        SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        SharedPreferences.Editor e = sp.edit();
        for (int i = 0; appWidgetIds != null && i < appWidgetIds.length; i++) {
            e.remove("page_" + appWidgetIds[i]);
        }
        e.apply();
        super.onDeleted(context, appWidgetIds);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager,
                                         int appWidgetId, Bundle newOptions) {
        /* 尺寸变化时重画一次，保证各页排版跟随实际高度 */
        WidgetData.refreshAll(context);
    }

    /** 桌面是否已存在本尺寸的组件实例（以系统查询为准，不依赖本地偏好） */
    public static boolean isPinned(Context context) {
        try {
            int[] ids = AppWidgetManager.getInstance(context)
                    .getAppWidgetIds(new ComponentName(context, HaoyunWidgetProvider.class));
            return ids != null && ids.length > 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** 读取某个实例当前停在第几页（0 起） */
    private static int pageOf(Context context, int appWidgetId) {
        SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int p = sp.getInt("page_" + appWidgetId, 0);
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
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            manager.updateAppWidget(appWidgetId,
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
        Intent intent = new Intent(context, HaoyunWidgetProvider.class);
        intent.setAction(ACTION_CYCLE);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, appWidgetId, intent, flags);
    }

    /**
     * 构建 4×2 主卡视图。
     *
     * @param context     应用上下文
     * @param d           已算好的数据快照
     * @param appWidgetId 组件实例 id（决定当前显示第几页）
     * @return 可直接 updateAppWidget 的 RemoteViews
     */
    static RemoteViews build(Context context, WidgetData d, int appWidgetId) {
        RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_haoyun);
        int page = pageOf(context, appWidgetId);

        rv.setTextViewText(R.id.wkDateChip, WidgetData.todayCn() + " · " + (page + 1) + "/" + PAGE_COUNT);
        rv.setInt(R.id.wkFlip, "setDisplayedChild", page);
        rv.setOnClickPendingIntent(R.id.wkDateChip, cycleIntent(context, appWidgetId));
        rv.setOnClickPendingIntent(R.id.wkRoot,
                WidgetData.launchIntent(context, null, appWidgetId * 10));
        rv.setOnClickPendingIntent(R.id.wkPage1,
                WidgetData.launchIntent(context, null, appWidgetId * 10 + 1));
        rv.setOnClickPendingIntent(R.id.wkPage2,
                WidgetData.launchIntent(context, "exams", appWidgetId * 10 + 2));
        rv.setOnClickPendingIntent(R.id.wkPage3,
                WidgetData.launchIntent(context, "birth", "bag", appWidgetId * 10 + 3));

        if (!d.hasProfile()) {
            rv.setTextViewText(R.id.wkPill, "好孕日记");
            rv.setViewVisibility(R.id.wkWeekRow, View.GONE);
            rv.setTextViewText(R.id.wkMeta, "打开 App 填写孕期档案");
            rv.setTextViewText(R.id.wkDays, "");
            rv.setTextViewText(R.id.wkPct, "");
            rv.setProgressBar(R.id.wkProgress, 100, 0, false);
            rv.setTextViewText(R.id.wkExamName, "填写档案后自动推算");
            rv.setTextViewText(R.id.wkExamWindow, "");
            rv.setTextViewText(R.id.wkExamWhen, "");
            rv.setTextViewText(R.id.wkBagNum, "0/" + d.bagTotal);
            rv.setTextViewText(R.id.wkBagLabel, "待产包");
            rv.setTextViewText(R.id.wkBagHint, "打开 App 查看清单");
            rv.setTextViewText(R.id.wkBagPct, "");
            rv.setProgressBar(R.id.wkBagProgress, 100, 0, false);
            return rv;
        }

        /* 第 1 页：孕周 */
        rv.setTextViewText(R.id.wkPill, d.stage);
        rv.setViewVisibility(R.id.wkWeekRow, View.VISIBLE);
        rv.setTextViewText(R.id.wkWeekNum, String.valueOf(d.weekNum()));
        rv.setTextViewText(R.id.wkDayNum, String.valueOf(d.dayNum()));
        String leftTxt;
        if (d.toEdd > 0) {
            leftTxt = "距预产期还有 " + d.toEdd + " 天";
        } else if (d.toEdd == 0) {
            leftTxt = "今天就是预产期";
        } else {
            leftTxt = "已超过预产期 " + (-d.toEdd) + " 天";
        }
        rv.setTextViewText(R.id.wkMeta,
                d.edd.isEmpty() ? leftTxt : (leftTxt + " · 预产期 " + d.edd));
        rv.setProgressBar(R.id.wkProgress, 100, d.pct, false);
        rv.setTextViewText(R.id.wkDays, "已孕 " + d.days + " 天");
        rv.setTextViewText(R.id.wkPct, d.pct + "%");

        /* 第 2 页：下次产检——名称放大，窗口与「约 N 周后」分两行，底部留跳转提示 */
        if (d.nextExam.isEmpty()) {
            rv.setTextViewText(R.id.wkExamName, "产检计划已全部完成");
            rv.setTextViewText(R.id.wkExamWindow, "");
            rv.setTextViewText(R.id.wkExamWhen, "");
        } else {
            rv.setTextViewText(R.id.wkExamName, d.nextExam);
            rv.setTextViewText(R.id.wkExamWindow, d.examWindow);
            rv.setTextViewText(R.id.wkExamWhen, d.nextExamWhen);
        }

        /* 第 3 页：待产包——已备 / 总数放大，附还差多少与进度条 */
        if (d.bagTotal > 0) {
            rv.setTextViewText(R.id.wkBagNum, d.bagDone + "/" + d.bagTotal);
            rv.setTextViewText(R.id.wkBagLabel, "已备项目");
            int pct = (int) Math.round(d.bagDone * 100.0 / d.bagTotal);
            rv.setTextViewText(R.id.wkBagHint,
                    d.bagDone >= d.bagTotal ? "已经全部备好" : ("还差 " + (d.bagTotal - d.bagDone) + " 项"));
            rv.setTextViewText(R.id.wkBagPct, pct + "%");
            rv.setProgressBar(R.id.wkBagProgress, 100, pct, false);
        } else {
            rv.setTextViewText(R.id.wkBagNum, "—");
            rv.setTextViewText(R.id.wkBagLabel, "暂无清单");
            rv.setTextViewText(R.id.wkBagHint, "打开 App 添加待产物品");
            rv.setTextViewText(R.id.wkBagPct, "");
            rv.setProgressBar(R.id.wkBagProgress, 100, 0, false);
        }
        return rv;
    }
}
