package com.liulian.haoyun;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 桌面组件的时间相关刷新：跨天、改系统时间、切换时区时立即重算孕周与日期。
 *
 * 背景：组件本身只有 30 分钟系统定时 + App 内写库后的主动刷新，
 * 过了零点或手动改时间后，孕周、日期、距预产期可能仍是昨天的值。
 * 这三个都是受保护的系统广播，只需要静态注册接收器，不需要任何权限。
 */
public class WidgetTickReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }
        String action = intent.getAction();
        if (Intent.ACTION_DATE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            WidgetData.refreshAll(context);
        }
    }
}
