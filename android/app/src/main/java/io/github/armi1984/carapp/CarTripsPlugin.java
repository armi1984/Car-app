package io.github.armi1984.carapp;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Поездки по Bluetooth, ярлык «Поездка» и ежедневная копия в Google Диск — связь с программой. */
@CapacitorPlugin(
    name = "CarTrips",
    permissions = {
        @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bt"),
        @Permission(strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, alias = "location"),
        @Permission(strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }, alias = "bgLocation"),
    }
)
public class CarTripsPlugin extends Plugin {

    private SharedPreferences prefs() {
        return TripService.prefs(getContext());
    }

    private boolean granted(String perm) {
        return ContextCompat.checkSelfPermission(getContext(), perm) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean btGranted() {
        return Build.VERSION.SDK_INT < 31 || granted(Manifest.permission.BLUETOOTH_CONNECT);
    }

    // Что уже настроено: выбранная магнитола и разрешения
    @PluginMethod
    public void setup(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject o = new JSObject();
        o.put("mac", prefs().getString("btMac", null));
        o.put("name", prefs().getString("btName", null));
        o.put("bt", btGranted());
        o.put("location", granted(Manifest.permission.ACCESS_FINE_LOCATION));
        o.put("bgLocation", granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        o.put("battery", pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        o.put("notifications", Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS));
        o.put("autoBackup", prefs().getBoolean("autoBackup", false));
        o.put("driveLast", prefs().getString("driveLast", null));
        o.put("driveError", prefs().getString("driveError", null));
        call.resolve(o);
    }

    // Список сопряжённых Bluetooth-устройств, чтобы выбрать магнитолу
    @PluginMethod
    public void devices(PluginCall call) {
        if (!btGranted()) {
            requestPermissionForAlias("bt", call, "devicesAfterPermission");
            return;
        }
        listDevices(call);
    }

    @PermissionCallback
    private void devicesAfterPermission(PluginCall call) {
        if (getPermissionState("bt") != PermissionState.GRANTED) {
            call.reject("Нет разрешения на Bluetooth", "NO_PERMISSION");
            return;
        }
        listDevices(call);
    }

    @SuppressLint("MissingPermission")
    private void listDevices(PluginCall call) {
        BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter a = bm != null ? bm.getAdapter() : null;
        if (a == null) {
            call.reject("В телефоне нет Bluetooth", "NO_BT");
            return;
        }
        JSArray list = new JSArray();
        try {
            for (BluetoothDevice d : a.getBondedDevices()) {
                JSObject o = new JSObject();
                o.put("mac", d.getAddress());
                o.put("name", d.getName() != null ? d.getName() : d.getAddress());
                list.put(o);
            }
        } catch (SecurityException e) {
            call.reject("Нет разрешения на Bluetooth", "NO_PERMISSION");
            return;
        }
        JSObject r = new JSObject();
        r.put("devices", list);
        r.put("enabled", a.isEnabled());
        call.resolve(r);
    }

    @PluginMethod
    public void setDevice(PluginCall call) {
        String mac = call.getString("mac");
        SharedPreferences.Editor e = prefs().edit();
        if (mac == null || mac.isEmpty()) e.remove("btMac").remove("btName");
        else e.putString("btMac", mac).putString("btName", call.getString("name", mac));
        e.apply();
        call.resolve();
    }

    @PluginMethod
    public void requestLocation(PluginCall call) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            requestPermissionForAlias("location", call, "afterLocation");
            return;
        }
        afterLocation(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            call.reject("Нет доступа к геолокации", "NO_PERMISSION");
            return;
        }
        if (!granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            // Android откроет страницу, где нужно выбрать «Разрешить в любом режиме»
            requestPermissionForAlias("bgLocation", call, "afterBgLocation");
            return;
        }
        afterBgLocation(call);
    }

    @PermissionCallback
    private void afterBgLocation(PluginCall call) {
        JSObject o = new JSObject();
        o.put("bgLocation", granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        call.resolve(o);
    }

    // Снять ограничение батареи: без него Android может не дать начать запись в фоне
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestBattery(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(i);
        } catch (Exception e) {
            openAppSettings(call);
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(i);
        call.resolve();
    }

    // Идёт ли сейчас запись (по Bluetooth или ярлыку)
    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = new JSObject();
        o.put("active", TripService.running);
        o.put("startedAt", TripService.startedAt);
        o.put("distKm", TripService.distKm);
        o.put("source", TripService.source);
        o.put("paused", TripService.paused);
        o.put("driveMs", TripService.driveMs());
        call.resolve(o);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Intent i = new Intent(getContext(), TripService.class).setAction(TripService.ACTION_START).putExtra(TripService.EXTRA_SOURCE, call.getString("source", "manual"));
        ContextCompat.startForegroundService(getContext(), i);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        if (TripService.running) getContext().startService(new Intent(getContext(), TripService.class).setAction(TripService.ACTION_PAUSE));
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        if (TripService.running) getContext().startService(new Intent(getContext(), TripService.class).setAction(TripService.ACTION_RESUME));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (TripService.running) getContext().startService(new Intent(getContext(), TripService.class).setAction(TripService.ACTION_STOP));
        call.resolve();
    }

    // Законченные поездки, которые ещё не попали в журнал
    @PluginMethod
    public void pending(PluginCall call) {
        File[] files = TripService.tripsDir(getContext()).listFiles((d, n) -> n.endsWith(".done"));
        JSArray out = new JSArray();
        if (files != null) {
            Arrays.sort(files);
            for (File f : files) {
                try {
                    JSObject t = new JSObject();
                    t.put("id", f.getName().replace(".done", ""));
                    JSONArray pts = new JSONArray();
                    try (BufferedReader r = new BufferedReader(new FileReader(f))) {
                        String line;
                        while ((line = r.readLine()) != null) {
                            line = line.trim();
                            if (line.isEmpty()) continue;
                            JSONObject o;
                            try { o = new JSONObject(line); } catch (Exception e) { continue; }
                            if (o.optBoolean("meta")) { t.put("source", o.optString("source", "bt")); t.put("startedAt", o.optLong("startedAt")); if (o.has("pausedMs")) t.put("pausedMs", o.optLong("pausedMs")); }
                            else pts.put(o);
                        }
                    }
                    t.put("points", pts);
                    out.put(t);
                } catch (Exception e) { /* испорченный файл пропускаем */ }
            }
        }
        JSObject r = new JSObject();
        r.put("trips", out);
        call.resolve(r);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        String id = call.getString("id", "");
        if (id.matches("\\d+")) new File(TripService.tripsDir(getContext()), id + ".done").delete();
        call.resolve();
    }

    // Свежая копия данных для ежедневной отправки в Google Диск
    @PluginMethod
    public void saveBackup(PluginCall call) {
        String json = call.getString("json");
        if (json == null) { call.reject("нет данных"); return; }
        try {
            File tmp = new File(getContext().getFilesDir(), "backup.json.tmp");
            try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
            tmp.renameTo(new File(getContext().getFilesDir(), "backup.json"));
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void setAutoBackup(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        String email = call.getString("account");
        SharedPreferences.Editor e = prefs().edit().putBoolean("autoBackup", on);
        if (email != null && !email.isEmpty()) e.putString("driveAccount", email);
        e.apply();
        WorkManager wm = WorkManager.getInstance(getContext());
        if (on) {
            Constraints c = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
            PeriodicWorkRequest w = new PeriodicWorkRequest.Builder(DriveBackupWorker.class, 1, TimeUnit.DAYS).setConstraints(c).build();
            wm.enqueueUniquePeriodicWork(DriveBackupWorker.WORK, ExistingPeriodicWorkPolicy.UPDATE, w);
        } else wm.cancelUniqueWork(DriveBackupWorker.WORK);
        call.resolve();
    }

    // Отправить копию прямо сейчас (для проверки из настроек)
    @PluginMethod
    public void backupNow(PluginCall call) {
        Constraints c = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager.getInstance(getContext()).enqueue(new OneTimeWorkRequest.Builder(DriveBackupWorker.class).setConstraints(c).build());
        call.resolve();
    }
}
