package com.appletreetech.sounddraw;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;

/** Exports only PNG images through the system document picker. No storage permission. */
@CapacitorPlugin(name = "SaveImage")
public class SaveImagePlugin extends Plugin {
    private boolean saving;

    @PluginMethod
    public synchronized void save(PluginCall call) {
        if (saving) { call.reject("An export is already open", "BUSY"); return; }
        String data = call.getString("dataUrl", "");
        if (!data.startsWith("data:image/png;base64,") || data.length() > 24 * 1024 * 1024) {
            call.reject("Invalid or oversized PNG", "INVALID_IMAGE"); return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(data.substring(22), Base64.DEFAULT);
            if (bytes.length < 8 || bytes[0] != (byte)137 || bytes[1] != 80 || bytes[2] != 78 || bytes[3] != 71 || bytes[4] != 13 || bytes[5] != 10 || bytes[6] != 26 || bytes[7] != 10) {
                call.reject("Not a PNG", "INVALID_IMAGE"); return;
            }
        } catch (IllegalArgumentException error) { call.reject("Invalid PNG encoding", "INVALID_IMAGE"); return; }
        String name = call.getString("filename", "sound-draw.png");
        if (!name.matches("sound-draw-[a-zA-Z0-9-]+\\.png")) name = "sound-draw.png";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/png");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        File staged;
        try {
            staged = File.createTempFile("sound-draw-", ".png", getContext().getCacheDir());
            try (OutputStream output = new FileOutputStream(staged)) { output.write(bytes); }
            call.getData().remove("dataUrl");
            call.getData().put("stagedFile", staged.getAbsolutePath());
        } catch (Exception error) { call.reject("Cannot stage image", "EXPORT_FAILED", error); return; }
        saving = true;
        try { startActivityForResult(call, intent, "saved"); }
        catch (Exception error) { saving = false; staged.delete(); call.reject("Unable to open document picker", "EXPORT_FAILED", error); }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        saving = false;
        if (call == null) return;
        File staged = new File(call.getString("stagedFile", ""));
        try {
            if (!staged.getCanonicalFile().getParentFile().equals(getContext().getCacheDir().getCanonicalFile())
                || !staged.getName().startsWith("sound-draw-")) {
                call.reject("Image unavailable", "EXPORT_FAILED"); return;
            }
        } catch (Exception error) { call.reject("Image unavailable", "EXPORT_FAILED", error); return; }
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            staged.delete();
            call.reject("Export cancelled", "CANCELLED"); return;
        }
        bridge.execute(() -> {
            try (FileInputStream input = new FileInputStream(staged);
                 OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
                if (output == null) throw new IllegalStateException("No output stream");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            } catch (Exception error) { call.reject("Could not save image", "EXPORT_FAILED", error); return; }
            finally { staged.delete(); }
            JSObject value = new JSObject();
            value.put("saved", true);
            call.resolve(value);
        });
    }
}
