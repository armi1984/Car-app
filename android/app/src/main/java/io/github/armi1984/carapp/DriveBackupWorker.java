package io.github.armi1984.carapp;

import android.accounts.Account;
import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Раз в день: копия данных в Google Диск без открытия программы.
 * Программа после каждого изменения кладёт свежую копию в files/backup.json, а этот
 * фоновый обработчик отправляет её в папку «Учёт автомобиля» (так же, как кнопка в программе).
 */
public class DriveBackupWorker extends Worker {

    static final String WORK = "carapp-drive-daily";
    private static final String API = "https://www.googleapis.com/drive/v3";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3";
    private static final String FOLDER = "Учёт автомобиля";
    private static final String MAIN = "avto-kopiya.json";
    private String token;

    public DriveBackupWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = TripService.prefs(c);
        File f = new File(c.getFilesDir(), "backup.json");
        if (!f.exists()) return Result.success();
        // Нечего отправлять: копия не менялась с прошлой отправки
        if (f.lastModified() <= p.getLong("driveSentMtime", 0)) return Result.success();
        try {
            AuthorizationRequest.Builder b = AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope("https://www.googleapis.com/auth/drive.file")));
            String email = p.getString("driveAccount", null);
            if (email != null) b.setAccount(new Account(email, "com.google"));
            AuthorizationResult r = Tasks.await(Identity.getAuthorizationClient(c).authorize(b.build()), 60, TimeUnit.SECONDS);
            if (r.hasResolution() || r.getAccessToken() == null) {
                p.edit().putString("driveError", "нужно войти в Google в программе").apply();
                return Result.success();
            }
            token = r.getAccessToken();
            byte[] data = read(f);
            String parent = folderId();
            String main = find(MAIN, parent);
            if (main != null) request("PATCH", UPLOAD + "/files/" + main + "?uploadType=media", "application/json", data);
            else create(MAIN, parent, data);
            String month = new SimpleDateFormat("yyyy-MM", Locale.US).format(new Date());
            String monthly = "avto-kopiya-" + month + ".json";
            if (find(monthly, parent) == null) create(monthly, parent, data);
            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            p.edit().putLong("driveSentMtime", f.lastModified()).putString("driveLast", iso.format(new Date())).remove("driveError").apply();
            return Result.success();
        } catch (Exception e) {
            p.edit().putString("driveError", String.valueOf(e.getMessage())).apply();
            return getRunAttemptCount() < 3 ? Result.retry() : Result.success();
        }
    }

    private static byte[] read(File f) throws Exception {
        try (InputStream in = new FileInputStream(f)) {
            return readAll(in);
        }
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private String request(String method, String url, String type, byte[] body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        if ("PATCH".equals(method)) {
            c.setRequestMethod("POST");
            c.setRequestProperty("X-HTTP-Method-Override", "PATCH");
        } else c.setRequestMethod(method);
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setRequestProperty("Authorization", "Bearer " + token);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", type);
            try (OutputStream o = c.getOutputStream()) { o.write(body); }
        }
        int code = c.getResponseCode();
        if (code < 200 || code >= 300) throw new Exception("Google Диск ответил ошибкой " + code);
        try (InputStream in = c.getInputStream()) {
            return new String(readAll(in), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }

    private String find(String name, String parent) throws Exception {
        StringBuilder q = new StringBuilder("name='").append(name.replace("'", "\\'")).append("' and trashed=false");
        if (parent != null) q.append(" and '").append(parent).append("' in parents");
        else q.append(" and mimeType='application/vnd.google-apps.folder'");
        String res = request("GET", API + "/files?q=" + URLEncoder.encode(q.toString(), "UTF-8") + "&fields=files(id)&orderBy=modifiedTime%20desc&spaces=drive", null, null);
        JSONArray files = new JSONObject(res).optJSONArray("files");
        return files != null && files.length() > 0 ? files.getJSONObject(0).getString("id") : null;
    }

    private String folderId() throws Exception {
        String id = find(FOLDER, null);
        if (id != null) return id;
        JSONObject meta = new JSONObject().put("name", FOLDER).put("mimeType", "application/vnd.google-apps.folder");
        return new JSONObject(request("POST", API + "/files?fields=id", "application/json; charset=UTF-8", meta.toString().getBytes(StandardCharsets.UTF_8))).getString("id");
    }

    private void create(String name, String parent, byte[] data) throws Exception {
        String boundary = "b" + System.currentTimeMillis();
        JSONObject meta = new JSONObject().put("name", name).put("parents", new JSONArray().put(parent)).put("mimeType", "application/json");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta + "\r\n--" + boundary + "\r\nContent-Type: application/json\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(data);
        body.write(("\r\n--" + boundary + "--").getBytes(StandardCharsets.UTF_8));
        request("POST", UPLOAD + "/files?uploadType=multipart&fields=id", "multipart/related; boundary=" + boundary, body.toByteArray());
    }
}
