package io.github.armi1984.carapp;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.File;
import java.io.FileWriter;
import java.util.Locale;

/**
 * Запись поездки без открытой программы: включается, когда телефон подключился к магнитоле
 * по Bluetooth (или ярлыком «Поездка»), и заканчивается, когда связь пропала больше чем на 2 минуты.
 * Точки пишутся в файл files/trips/&lt;время начала&gt;.jsonl; законченная поездка получает
 * расширение .done, и программа при открытии сама превращает её в запись «Поездка».
 */
public class TripService extends Service implements LocationListener {

    static final String ACTION_START = "io.github.armi1984.carapp.TRIP_START";
    static final String ACTION_STOP = "io.github.armi1984.carapp.TRIP_STOP";
    static final String ACTION_BT_LOST = "io.github.armi1984.carapp.TRIP_BT_LOST";
    static final String ACTION_BT_BACK = "io.github.armi1984.carapp.TRIP_BT_BACK";
    static final String EXTRA_SOURCE = "source";
    static final String CHANNEL = "carapp_trip";
    static final String CHANNEL_DONE = "carapp_trip_done";
    static final int NOTIF_ID = 4101, NOTIF_DONE_ID = 4102;
    static final long BT_GRACE_MS = 2 * 60 * 1000;

    static volatile boolean running = false;
    static volatile long startedAt = 0;
    static volatile double distKm = 0;
    static volatile String source = "";

    private Location last;
    private File file;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable stopLater = this::finish;
    private long lastNotif = 0;

    static File tripsDir(Context c) {
        File d = new File(c.getFilesDir(), "trips");
        d.mkdirs();
        return d;
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("carapp", Context.MODE_PRIVATE);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) action = ACTION_START; // перезапуск системой после нехватки памяти
        switch (action) {
            case ACTION_STOP:
                finish();
                break;
            case ACTION_BT_LOST:
                if (running) {
                    handler.removeCallbacks(stopLater);
                    handler.postDelayed(stopLater, BT_GRACE_MS);
                    updateNotification(true);
                } else stopSelf();
                break;
            case ACTION_BT_BACK:
                handler.removeCallbacks(stopLater);
                if (!running) begin(intent != null ? intent.getStringExtra(EXTRA_SOURCE) : "bt");
                else updateNotification(false);
                break;
            default:
                handler.removeCallbacks(stopLater);
                if (!running) begin(intent != null ? intent.getStringExtra(EXTRA_SOURCE) : null);
        }
        return START_STICKY;
    }

    private void begin(String src) {
        SharedPreferences p = prefs(this);
        String cur = p.getString("curTrip", null);
        if (cur != null && new File(cur).exists()) {
            // Продолжаем поездку, которую прервала система
            file = new File(cur);
            startedAt = p.getLong("curStarted", System.currentTimeMillis());
            distKm = Double.longBitsToDouble(p.getLong("curDist", 0));
            source = p.getString("curSource", "bt");
        } else {
            startedAt = System.currentTimeMillis();
            distKm = 0;
            source = src != null ? src : "bt";
            file = new File(tripsDir(this), startedAt + ".jsonl");
            append(String.format(Locale.US, "{\"meta\":true,\"source\":\"%s\",\"startedAt\":%d}", source, startedAt));
            p.edit().putString("curTrip", file.getAbsolutePath()).putLong("curStarted", startedAt)
                .putLong("curDist", Double.doubleToLongBits(0)).putString("curSource", source).apply();
        }
        createChannels();
        Notification n = buildNotification(false);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIF_ID, n);
        } catch (Exception e) {
            // Android не дал начать запись в фоне: просим нажать на уведомление
            BtReceiver.askToStart(this);
            stopSelf();
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            notifyDone("Нет доступа к геолокации", "Откройте программу и разрешите геолокацию «Всегда».");
            clearCurrent(true);
            stopSelf();
            return;
        }
        running = true;
        last = null;
        TripWidget.refresh(this);
        LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        try {
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 5, this, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) {
            notifyDone("GPS недоступен", "Проверьте, что геолокация включена.");
        }
    }

    @Override
    public void onLocationChanged(Location loc) {
        if (!running) return;
        float acc = loc.hasAccuracy() ? loc.getAccuracy() : 10;
        if (acc > 50) return;
        long t = loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis();
        append(String.format(Locale.US, "{\"lat\":%.6f,\"lon\":%.6f,\"acc\":%.1f,\"speed\":%s,\"t\":%d}",
            loc.getLatitude(), loc.getLongitude(), acc, loc.hasSpeed() ? String.format(Locale.US, "%.2f", loc.getSpeed()) : "null", t));
        if (last != null) {
            float d = last.distanceTo(loc);
            double dt = (t - last.getTime()) / 1000.0;
            if (dt > 0 && d / dt < 70 && d >= Math.max(5, acc * 0.5)) {
                distKm += d / 1000.0;
                last = loc;
                prefs(this).edit().putLong("curDist", Double.doubleToLongBits(distKm)).apply();
            }
        } else last = loc;
        if (System.currentTimeMillis() - lastNotif > 15000) updateNotification(false);
    }

    @Override public void onStatusChanged(String p, int s, Bundle b) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}

    private void append(String line) {
        if (file == null) return;
        try (FileWriter w = new FileWriter(file, true)) {
            w.write(line);
            w.write('\n');
        } catch (Exception e) { /* место кончилось — пропускаем точку */ }
    }

    private void finish() {
        handler.removeCallbacks(stopLater);
        if (running) {
            try { ((LocationManager) getSystemService(LOCATION_SERVICE)).removeUpdates(this); } catch (Exception e) { /* ничего */ }
        }
        boolean had = running;
        running = false;
        if (had) {
            if (distKm >= 0.1) {
                clearCurrent(false);
                notifyDone(String.format(Locale.forLanguageTag("ru"), "Поездка записана: %.1f км", distKm), "Откройте программу, чтобы она сохранилась в журнале.");
            } else clearCurrent(true);
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        TripWidget.refresh(this);
    }

    // Закончить файл поездки: .done (сохранить) или удалить (слишком короткая)
    private void clearCurrent(boolean delete) {
        if (file != null) {
            if (delete) file.delete();
            else file.renameTo(new File(file.getParentFile(), startedAt + ".done"));
        }
        file = null;
        prefs(this).edit().remove("curTrip").remove("curStarted").remove("curDist").remove("curSource").apply();
    }

    private void createChannels() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Запись поездки", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel(CHANNEL_DONE, "Поездка записана", NotificationManager.IMPORTANCE_DEFAULT));
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification buildNotification(boolean waiting) {
        Intent stop = new Intent(this, TripService.class).setAction(ACTION_STOP);
        PendingIntent ps = PendingIntent.getService(this, 1, stop, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String title = "bt".equals(source) ? "Идёт поездка (Bluetooth)" : "Идёт поездка";
        String text = String.format(Locale.forLanguageTag("ru"), "%.1f км", distKm) + (waiting ? " · магнитола отключилась, закончу через 2 мин" : "");
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tracking)
            .setColor(0xFF2563EB)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp())
            .addAction(0, "Закончить", ps)
            .build();
    }

    private void updateNotification(boolean waiting) {
        lastNotif = System.currentTimeMillis();
        try { getSystemService(NotificationManager.class).notify(NOTIF_ID, buildNotification(waiting)); } catch (Exception e) { /* нет разрешения */ }
        TripWidget.refresh(this);
    }

    private void notifyDone(String title, String text) {
        createChannels();
        Notification n = new NotificationCompat.Builder(this, CHANNEL_DONE)
            .setSmallIcon(R.drawable.ic_tracking)
            .setColor(0xFF2563EB)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(openApp())
            .build();
        try { getSystemService(NotificationManager.class).notify(NOTIF_DONE_ID, n); } catch (Exception e) { /* нет разрешения */ }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(stopLater);
        if (running) {
            try { ((LocationManager) getSystemService(LOCATION_SERVICE)).removeUpdates(this); } catch (Exception e) { /* ничего */ }
        }
        running = false;
        TripWidget.refresh(this);
        super.onDestroy();
    }
}
