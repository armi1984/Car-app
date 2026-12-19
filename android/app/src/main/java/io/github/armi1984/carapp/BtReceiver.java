package io.github.armi1984.carapp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.bluetooth.BluetoothDevice;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;

/** Магнитола подключилась — начинаем запись поездки; отключилась — заканчиваем (через 2 минуты). */
public class BtReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        String saved = TripService.prefs(ctx).getString("btMac", null);
        if (saved == null) return;
        BluetoothDevice dev = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
        if (dev == null) return;
        String mac;
        try { mac = dev.getAddress(); } catch (SecurityException e) { return; }
        if (mac == null || !mac.equalsIgnoreCase(saved)) return;
        if (BluetoothDevice.ACTION_ACL_CONNECTED.equals(action)) {
            Intent s = new Intent(ctx, TripService.class).setAction(TripService.ACTION_BT_BACK).putExtra(TripService.EXTRA_SOURCE, "bt");
            try { ctx.startForegroundService(s); } catch (Exception e) { askToStart(ctx); }
        } else if (BluetoothDevice.ACTION_ACL_DISCONNECTED.equals(action) && TripService.running) {
            try { ctx.startService(new Intent(ctx, TripService.class).setAction(TripService.ACTION_BT_LOST)); } catch (Exception e) { /* служба уже остановлена */ }
        }
    }

    /** Android не разрешил начать запись в фоне: уведомление, нажатие на которое начинает поездку. */
    static void askToStart(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(TripService.CHANNEL_DONE, "Поездка записана", NotificationManager.IMPORTANCE_DEFAULT));
        Intent i = new Intent(ctx, MainActivity.class).setAction(MainActivity.ACTION_TRIP).putExtra(TripService.EXTRA_SOURCE, "bt")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 2, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(ctx, TripService.CHANNEL_DONE)
            .setSmallIcon(R.drawable.ic_tracking)
            .setColor(0xFF2563EB)
            .setContentTitle("Начать запись поездки?")
            .setContentText("Android не дал начать запись сам. Нажмите, чтобы начать.")
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build();
        try { nm.notify(TripService.NOTIF_DONE_ID, n); } catch (Exception e) { /* нет разрешения на уведомления */ }
    }
}
