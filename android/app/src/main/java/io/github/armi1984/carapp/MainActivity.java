package io.github.armi1984.carapp;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // Ярлык «Поездка» на рабочем столе и уведомление «Начать запись поездки?»
    static final String ACTION_TRIP = "io.github.armi1984.carapp.TRIP";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DriveAuthPlugin.class);
        // Модуль скачивания APK есть только в версии с сайта (в версии для Google Play его нет)
        try {
            registerPlugin(Class.forName("io.github.armi1984.carapp.ApkUpdatePlugin").asSubclass(com.getcapacitor.Plugin.class));
        } catch (ClassNotFoundException e) { /* версия для Google Play */ }
        registerPlugin(CarTripsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Кнопка «Назад» телефона: сначала закрывает окна внутри программы (история страницы), потом сворачивает
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // Спрашиваем программу: открыто ли окно (тогда она его закроет). Историю WebView не используем:
                // Android может пропускать её записи, и тогда программа сворачивалась.
                WebView w = getBridge() != null ? getBridge().getWebView() : null;
                if (w == null) { systemBack(); return; }
                w.evaluateJavascript("(function(){try{return !!(window.carBack&&window.carBack());}catch(e){return false;}})()",
                    v -> { if (!"true".equals(v)) systemBack(); });
            }
            private void systemBack() {
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
        // Android 13+: без разрешения на уведомления не видно «Идёт запись поездки»
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1001);
        }
        handleTrip(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleTrip(intent);
    }

    private void handleTrip(Intent intent) {
        if (intent == null || !ACTION_TRIP.equals(intent.getAction())) return;
        intent.setAction(Intent.ACTION_MAIN); // чтобы при повороте экрана не начать вторую поездку
        if (TripService.running) return;
        String src = intent.getStringExtra(TripService.EXTRA_SOURCE);
        Intent s = new Intent(this, TripService.class).setAction(TripService.ACTION_START).putExtra(TripService.EXTRA_SOURCE, src != null ? src : "shortcut");
        try { ContextCompat.startForegroundService(this, s); } catch (Exception e) { /* не вышло — кнопка GPS в программе */ }
    }
}
