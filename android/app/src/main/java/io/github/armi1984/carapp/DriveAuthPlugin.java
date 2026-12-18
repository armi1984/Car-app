package io.github.armi1984.carapp;

import android.accounts.Account;
import android.app.Activity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;
import java.util.List;

// Вход Google средствами Android: даёт токен доступа к файлам приложения в Google Диске (drive.file)
@CapacitorPlugin(name = "DriveAuth")
public class DriveAuthPlugin extends Plugin {

    private static final List<Scope> SCOPES = Collections.singletonList(new Scope("https://www.googleapis.com/auth/drive.file"));
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        launcher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> {
            PluginCall call = pending;
            pending = null;
            if (call == null) return;
            if (res.getResultCode() != Activity.RESULT_OK) {
                call.reject("окно входа закрыто", "CANCELED");
                return;
            }
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(res.getData());
                done(call, r);
            } catch (ApiException e) {
                call.reject(e.getMessage(), String.valueOf(e.getStatusCode()));
            }
        });
    }

    private void done(PluginCall call, AuthorizationResult r) {
        if (r.getAccessToken() == null) {
            call.reject("Google не выдал доступ", "NO_TOKEN");
            return;
        }
        JSObject o = new JSObject();
        o.put("accessToken", r.getAccessToken());
        call.resolve(o);
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        AuthorizationRequest req = AuthorizationRequest.builder().setRequestedScopes(SCOPES).build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(req)
            .addOnSuccessListener(r -> {
                if (r.hasResolution() && r.getPendingIntent() != null) {
                    pending = call;
                    try {
                        launcher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
                    } catch (Exception e) {
                        pending = null;
                        call.reject(e.getMessage(), "LAUNCH");
                    }
                } else {
                    done(call, r);
                }
            })
            .addOnFailureListener(e -> {
                String code = e instanceof ApiException ? String.valueOf(((ApiException) e).getStatusCode()) : "ERROR";
                call.reject(e.getMessage(), code);
            });
    }

    // Выйти: забыть токен и отозвать доступ, чтобы при следующем входе выбрать другой аккаунт
    @PluginMethod
    public void signOut(PluginCall call) {
        String token = call.getString("token");
        String email = call.getString("email");
        if (token != null) {
            Identity.getAuthorizationClient(getActivity()).clearToken(ClearTokenRequest.builder().setToken(token).build());
        }
        if (email != null) {
            RevokeAccessRequest req = RevokeAccessRequest.builder().setAccount(new Account(email, "com.google")).setScopes(SCOPES).build();
            Identity.getAuthorizationClient(getActivity()).revokeAccess(req)
                .addOnSuccessListener(v -> call.resolve())
                .addOnFailureListener(e -> call.resolve());
        } else {
            call.resolve();
        }
    }
}
