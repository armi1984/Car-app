package io.github.armi1984.carapp;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Locale;

// Виджет «Поездка» на рабочем столе: одно нажатие — запись началась, программа не открывается.
// Во время поездки показывает километры, время и кнопку «Закончить».
public class TripWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        RemoteViews v = build(c);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    // Обновить все виджеты (вызывает TripService при старте, во время записи и в конце)
    static void refresh(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m.getAppWidgetIds(new ComponentName(c, TripWidget.class));
            if (ids.length == 0) return;
            RemoteViews v = build(c);
            for (int id : ids) m.updateAppWidget(id, v);
        } catch (Exception e) { /* виджетов нет */ }
    }

    private static RemoteViews build(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.trip_widget);
        boolean on = TripService.running;
        if (on) {
            v.setTextViewText(R.id.w_title, "bt".equals(TripService.source) ? "Идёт поездка (Bluetooth)" : "Идёт поездка");
            v.setTextViewText(R.id.w_km, String.format(Locale.forLanguageTag("ru"), "%.1f км · ", TripService.distKm));
            v.setViewVisibility(R.id.w_km, View.VISIBLE);
            v.setViewVisibility(R.id.w_time, View.VISIBLE);
            v.setViewVisibility(R.id.w_hint, View.GONE);
            v.setChronometer(R.id.w_time, SystemClock.elapsedRealtime() - (System.currentTimeMillis() - TripService.startedAt), null, true);
            v.setTextViewText(R.id.w_btn, "⏹  Закончить");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_stop);
            v.setImageViewResource(R.id.w_dot, R.drawable.widget_dot_on);
            Intent stop = new Intent(c, TripService.class).setAction(TripService.ACTION_STOP);
            v.setOnClickPendingIntent(R.id.w_btn, PendingIntent.getService(c, 21, stop, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            v.setOnClickPendingIntent(R.id.w_body, PendingIntent.getActivity(c, 22, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } else {
            v.setTextViewText(R.id.w_title, "Поездка");
            v.setViewVisibility(R.id.w_km, View.GONE);
            v.setViewVisibility(R.id.w_time, View.GONE);
            v.setViewVisibility(R.id.w_hint, View.VISIBLE);
            v.setChronometer(R.id.w_time, SystemClock.elapsedRealtime(), null, false);
            v.setTextViewText(R.id.w_btn, "▶  Начать");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_start);
            v.setImageViewResource(R.id.w_dot, R.drawable.widget_dot_off);
            Intent start = new Intent(c, TripService.class).setAction(TripService.ACTION_START).putExtra(TripService.EXTRA_SOURCE, "widget");
            PendingIntent ps = PendingIntent.getForegroundService(c, 20, start, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.w_btn, ps);
            v.setOnClickPendingIntent(R.id.w_body, ps);
        }
        return v;
    }
}
