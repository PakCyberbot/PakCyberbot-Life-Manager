package com.pakcyberbot.lifemanager;

import static androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK;
import static androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL;

import android.os.Build;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Fingerprint or face, or else the phone's own screen lock. Uses no keystore key: this only
 *  answers "is it the owner?". */
@CapacitorPlugin(name = "DeviceLock")
public class DeviceLockPlugin extends Plugin {
    private static final int ALLOWED = BIOMETRIC_WEAK | DEVICE_CREDENTIAL;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", BiometricManager.from(getContext()).canAuthenticate(ALLOWED) == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(ret);
    }

    @PluginMethod
    public void ask(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    answer(call, true);
                }

                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence message) {
                    answer(call, false);
                }
            });
            try {
                prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle("Unlock Life Manager").setAllowedAuthenticators(ALLOWED).build());
            } catch (RuntimeException e) {
                answer(call, false);
            }
        });
    }

    private static void answer(PluginCall call, boolean ok) {
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    /** Blanks the picture in the list of recent apps while the lock is in use. */
    @PluginMethod
    public void hideFromRecents(PluginCall call) {
        boolean hide = Boolean.TRUE.equals(call.getBoolean("hide", false));
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) getActivity().setRecentsScreenshotEnabled(!hide);
            else if (hide) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }
}
