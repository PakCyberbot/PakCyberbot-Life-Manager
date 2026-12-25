package com.pakcyberbot.lifemanager;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * API keys and the Google sign-in: one file each, in a folder only this app can read and Android
 * never backs up. Encrypted with a key held by Android's key store. On some phones that key store is
 * broken (seen on a Realme RMX3933), so if it fails the value is stored in that folder as it is.
 */
@CapacitorPlugin(name = "SecretStore")
public class SecretStorePlugin extends Plugin {
  private static final String KEY_NAME = "life-manager-secrets";
  private static final byte ENCRYPTED = 'K';
  private static final byte PLAIN = 'P';

  private AtomicFile file(String key) {
    File dir = new File(getContext().getNoBackupFilesDir(), "secrets");
    dir.mkdirs();
    return new AtomicFile(new File(dir, key.replaceAll("[^A-Za-z0-9]", "_")));
  }

  @PluginMethod
  public void get(PluginCall call) {
    JSObject result = new JSObject();
    result.put("value", JSObject.NULL);
    AtomicFile file = file(call.getString("key", ""));
    if (file.getBaseFile().exists()) {
      try {
        byte[] stored = file.readFully();
        byte[] rest = Arrays.copyOfRange(stored, 1, stored.length);
        result.put("value", new String(stored[0] == ENCRYPTED ? decrypt(rest) : rest, StandardCharsets.UTF_8));
      } catch (Throwable e) {
        Log.w("SecretStore", "A saved key can't be read any more; it has to be entered again.", e);
      }
    }
    call.resolve(result);
  }

  @PluginMethod
  public void set(PluginCall call) {
    byte[] value = call.getString("value", "").getBytes(StandardCharsets.UTF_8);
    byte kind = PLAIN;
    byte[] data = value;
    if (value.length > 0) {
      try {
        byte[] encrypted = encrypt(value);
        // Read back now, while the real value is still at hand.
        if (Arrays.equals(decrypt(encrypted), value)) {
          kind = ENCRYPTED;
          data = encrypted;
        }
      } catch (Throwable e) {
        Log.w("SecretStore", "This phone's key store doesn't work; using the app's private folder only.", e);
      }
    }
    AtomicFile file = file(call.getString("key", ""));
    FileOutputStream out = null;
    try {
      out = file.startWrite();
      out.write(kind);
      out.write(data);
      file.finishWrite(out);
      call.resolve();
    } catch (Exception e) {
      if (out != null) file.failWrite(out);
      call.reject("Could not save this on your phone: " + e.getMessage());
    }
  }

  private static SecretKey key() throws Exception {
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    if (store.getKey(KEY_NAME, null) instanceof SecretKey) return (SecretKey) store.getKey(KEY_NAME, null);
    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
    generator.init(
      new KeyGenParameterSpec.Builder(KEY_NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    );
    return generator.generateKey();
  }

  private static byte[] encrypt(byte[] value) throws Exception {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, key());
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    out.write(cipher.getIV()); // always 12 bytes here
    out.write(cipher.doFinal(value));
    return out.toByteArray();
  }

  private static byte[] decrypt(byte[] data) throws Exception {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, 12));
    return cipher.doFinal(data, 12, data.length - 12);
  }
}
