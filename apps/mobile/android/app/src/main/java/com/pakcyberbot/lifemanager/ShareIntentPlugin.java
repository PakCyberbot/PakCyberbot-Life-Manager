package com.pakcyberbot.lifemanager;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.core.content.IntentCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * What other apps send here through Android's Share sheet: text and links, a PDF, or a picture.
 * Everything arrives in JS as a "shared" event, kept until the app is ready to listen, so a share
 * that starts the app and one that reaches it while running look the same.
 *
 * A shared file is only readable for a moment, so it's copied into the app's own storage first.
 */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {
    private static final long MAX_BYTES = 200L * 1024 * 1024;

    @Override
    public void load() {
        receive(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        receive(intent);
    }

    private void receive(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        // Reopened from the list of recent apps: Android repeats the share that first started it.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;

        Uri uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        String type = intent.getType();
        if (uri == null || type == null || type.startsWith("text/")) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null) return;
            JSObject shared = new JSObject();
            shared.put("text", text);
            notifyListeners("shared", shared, true);
            return;
        }
        new Thread(() -> notifyListeners("shared", copy(uri, type), true)).start();
    }

    private JSObject copy(Uri uri, String declaredType) {
        JSObject shared = new JSObject();
        ContentResolver resolver = getContext().getContentResolver();
        // Another app must not be able to have this app's own files read back to it.
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || (getContext().getPackageName() + ".fileprovider").equals(uri.getAuthority())) {
            shared.put("error", "That file can't be read.");
            return shared;
        }
        String type = resolver.getType(uri);
        if (type == null) type = declaredType;
        boolean pdf = "application/pdf".equals(type);
        File target = new File(getContext().getFilesDir(), (pdf ? "book-" : "shared-") + System.currentTimeMillis() + (pdf ? ".pdf" : ".img"));
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IOException("empty");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            int read;
            while ((read = in.read(buffer)) > 0) {
                total += read;
                if (total > MAX_BYTES) throw new IOException("too big");
                out.write(buffer, 0, read);
            }
            shared.put("fileName", target.getName());
            shared.put("path", target.getAbsolutePath());
            shared.put("name", displayName(resolver, uri));
            shared.put("mimeType", type);
        } catch (IOException | SecurityException e) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            shared.put("error", "too big".equals(e.getMessage()) ? "That file is over 200 MB." : "That file can't be read.");
        }
        return shared;
    }

    private String displayName(ContentResolver resolver, Uri uri) {
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException ignored) {
            // Some apps don't answer this; the name is only a suggestion.
        }
        return "";
    }
}
