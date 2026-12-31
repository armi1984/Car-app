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
            boolean bt = "bt".equals(TripService.source), paused = TripService.paused;
            v.setTextViewText(R.id.w_title, paused ? "Пауза" : bt ? "Идёт поездка (Bluetooth)" : "Идёт поездка");
            v.setTextViewText(R.id.w_km, String.format(Locale.forLanguageTag("ru"), "%.1f км · ", TripService.distKm));
            v.setViewVisibility(R.id.w_km, View.VISIBLE);
            v.setViewVisibility(R.id.w_time, View.VISIBLE);
            v.setViewVisibility(R.id.w_hint, View.GONE);
            // Время в пути без пауз; на паузе часы стоят
            v.setChronometer(R.id.w_time, SystemClock.elapsedRealtime() - TripService.driveMs(), null, !paused);
            v.setTextViewText(R.id.w_btn, bt ? "⏹  Закончить" : "⏹ Закончить");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_stop);
            v.setImageViewResource(R.id.w_dot, paused ? R.drawable.widget_dot_pause : R.drawable.widget_dot_on);
            // Ручная поездка: кнопка «Пауза» / «Продолжить», значок прячем, чтобы всё влезло
            v.setViewVisibility(R.id.w_btn2, bt ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.w_dot, bt ? View.VISIBLE : View.GONE);
            if (!bt) {
                v.setTextViewText(R.id.w_btn2, paused ? "▶ Продолжить" : "⏸ Пауза");
                v.setInt(R.id.w_btn2, "setBackgroundResource", paused ? R.drawable.widget_btn_start : R.drawable.widget_btn_pause);
                Intent pr = new Intent(c, TripService.class).setAction(paused ? TripService.ACTION_RESUME : TripService.ACTION_PAUSE);
                v.setOnClickPendingIntent(R.id.w_btn2, PendingIntent.getService(c, 23, pr, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            }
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
            v.setViewVisibility(R.id.w_dot, View.VISIBLE);
            v.setViewVisibility(R.id.w_btn2, View.GONE);
            Intent start = new Intent(c, TripService.class).setAction(TripService.ACTION_START).putExtra(TripService.EXTRA_SOURCE, "widget");
            PendingIntent ps = PendingIntent.getForegroundService(c, 20, start, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.w_btn, ps);
            v.setOnClickPendingIntent(R.id.w_body, ps);
        }
        return v;
    }
}
