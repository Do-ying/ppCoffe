package com.ppcoffe.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.util.AtomicFile;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "LocalStore")
public class LocalStorePlugin extends Plugin {
    private static final String[] TABLES = {"beans", "brews", "roasts", "equipment", "uploads", "restEvents", "recipes", "flavorCategories"};
    private static final int MAX_IMAGE_EDGE = 1280;

    @PluginMethod
    public void load(PluginCall call) {
        try (SQLiteDatabase db = openDatabase()) {
            JSONObject snapshot = new JSONObject();
            for (String table : TABLES) {
                JSONArray rows = new JSONArray();
                try (Cursor cursor = db.query(table, new String[]{"payload"}, null, null, null, null, "position, id")) {
                    while (cursor.moveToNext()) rows.put(new JSONObject(cursor.getString(0)));
                }
                snapshot.put(table, rows);
            }
            call.resolve(new JSObject()
                .put("snapshot", snapshot.toString())
                .put("imageDirectory", imageDirectory().getAbsolutePath() + "/"));
        } catch (Exception error) {
            call.reject("无法读取本地记录", "LOCAL_STORAGE", error);
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        try (SQLiteDatabase db = openDatabase()) {
            JSONObject snapshot = new JSONObject(call.getString("snapshot", ""));
            db.beginTransaction();
            try {
                for (String table : TABLES) {
                    if ((table.equals("recipes") || table.equals("flavorCategories")) && !snapshot.has(table)) continue;
                    JSONArray rows = snapshot.getJSONArray(table);
                    db.delete(table, null, null);
                    for (int position = 0; position < rows.length(); position++) {
                        JSONObject row = rows.getJSONObject(position);
                        String id = row.getString("id");
                        if (id.isEmpty()) throw new IOException("本地记录缺少编号");
                        db.execSQL("INSERT INTO " + table + " (id, position, payload) VALUES (?, ?, ?)",
                            new Object[]{id, position, row.toString()});
                    }
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("无法保存本地记录", "LOCAL_STORAGE", error);
        }
    }

    @PluginMethod
    public void pickPhotos(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        picker.setType("image/*");
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, photoLimit(call) > 1);
        try {
            startActivityForResult(call, picker, "photosPicked");
        } catch (ActivityNotFoundException error) {
            call.reject("无法打开相册", error);
        }
    }

    @ActivityCallback
    private void photosPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.resolve(new JSObject().put("images", new JSONArray()));
            return;
        }
        getBridge().execute(() -> {
            JSONArray images = new JSONArray();
            ClipData photos = data.getClipData();
            int count = photos == null ? 1 : Math.min(photos.getItemCount(), photoLimit(call));
            for (int i = 0; i < count; i++) {
                Uri uri = photos == null ? data.getData() : photos.getItemAt(i).getUri();
                if (uri == null) continue;
                try {
                    byte[] image = readPhoto(uri);
                    images.put(new JSObject()
                        .put("path", "data:image/jpeg;base64," + Base64.encodeToString(image, Base64.NO_WRAP))
                        .put("size", image.length));
                } catch (IOException | RuntimeException ignored) {
                    // 即使其中一张损坏，也保留成功读取的照片。
                }
            }
            if (images.length() == 0) call.reject("读取相册图片失败");
            else call.resolve(new JSObject().put("images", images));
        });
    }

    @PluginMethod
    public void writeImage(PluginCall call) {
        try {
            File path = imageFile(call);
            String dataUri = call.getString("dataUri", "");
            int delimiter = dataUri.indexOf(',');
            if (delimiter < 0 || !dataUri.substring(0, delimiter).matches("data:image/(jpeg|png|webp|gif);base64")) {
                throw new IOException("无效的图片格式");
            }
            byte[] data = Base64.decode(dataUri.substring(delimiter + 1), Base64.DEFAULT);
            if (data.length == 0) throw new IOException("图片为空");
            AtomicFile file = new AtomicFile(path);
            FileOutputStream stream = file.startWrite();
            try {
                stream.write(data);
                file.finishWrite(stream);
            } catch (IOException error) {
                file.failWrite(stream);
                throw error;
            }
            call.resolve(new JSObject().put("sizeBytes", data.length));
        } catch (IOException | IllegalArgumentException error) {
            call.reject("无法保存图片", "LOCAL_STORAGE", error);
        }
    }

    @PluginMethod
    public void readImage(PluginCall call) {
        try {
            byte[] bytes = new AtomicFile(imageFile(call)).readFully();
            if (bytes.length == 0) throw new IOException("照片为空");
            call.resolve(new JSObject().put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP)));
        } catch (IOException error) {
            call.reject("无法读取备份照片", error);
        }
    }

    private File backupFile() {
        return new File(getContext().getCacheDir(), "ppcoffe-export.json");
    }

    @PluginMethod
    public void exportBackup(PluginCall call) {
        File file = backupFile();
        try {
            try (FileOutputStream stream = new FileOutputStream(file, !call.getBoolean("first", false))) {
                stream.write(call.getString("chunk", "").getBytes(StandardCharsets.UTF_8));
            }
            if (!call.getBoolean("last", false)) {
                call.resolve();
                return;
            }
            String date = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new Date());
            Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                .putExtra(Intent.EXTRA_TITLE, "ppCoffe-" + date + ".json");
            startActivityForResult(call, picker, "backupDestination");
        } catch (IOException | ActivityNotFoundException error) {
            file.delete();
            call.reject("无法导出备份", error);
        }
    }

    @ActivityCallback
    private void backupDestination(PluginCall call, ActivityResult result) {
        File file = backupFile();
        Intent data = result.getData();
        if (call == null || result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            file.delete();
            if (call != null) call.reject("已取消导出");
            return;
        }
        getBridge().execute(() -> {
            try (InputStream input = new FileInputStream(file);
                 OutputStream output = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (output == null) throw new IOException("文件不可写");
                byte[] buffer = new byte[65536];
                int length;
                while ((length = input.read(buffer)) != -1) output.write(buffer, 0, length);
            } catch (IOException | SecurityException error) {
                call.reject("写入备份失败", error);
                return;
            } finally {
                file.delete();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void deleteImage(PluginCall call) {
        try {
            new AtomicFile(imageFile(call)).delete();
            call.resolve();
        } catch (IOException error) {
            call.reject("无法删除图片", "LOCAL_STORAGE", error);
        }
    }

    private SQLiteDatabase openDatabase() {
        SQLiteDatabase db = getContext().openOrCreateDatabase("ppcoffe.sqlite3", 0, null);
        try {
            for (String table : TABLES) {
                db.execSQL("CREATE TABLE IF NOT EXISTS " + table + " (id TEXT PRIMARY KEY, position INTEGER NOT NULL, payload TEXT NOT NULL)");
            }
        } catch (RuntimeException error) {
            db.close();
            throw error;
        }
        return db;
    }

    private File imageDirectory() {
        return new File(getContext().getFilesDir(), "ppcoffe-images");
    }

    private File imageFile(PluginCall call) throws IOException {
        String key = call.getString("key", "");
        if (!key.matches("(bean|brew|equipment)/[A-Za-z0-9][A-Za-z0-9._-]*")) {
            throw new IOException("无效的图片文件名");
        }
        return new File(imageDirectory(), key);
    }

    private int photoLimit(PluginCall call) {
        return Math.max(1, Math.min(9, call.getInt("limit", 1)));
    }

    private byte[] readPhoto(Uri uri) throws IOException {
        Bitmap image;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            image = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContext().getContentResolver(), uri),
                (decoder, info, source) -> {
                    int width = info.getSize().getWidth();
                    int height = info.getSize().getHeight();
                    double scale = Math.min(1.0, (double) MAX_IMAGE_EDGE / Math.max(width, height));
                    decoder.setTargetSize(Math.max(1, (int) (width * scale)), Math.max(1, (int) (height * scale)));
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
        } else {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            try (InputStream stream = getContext().getContentResolver().openInputStream(uri)) {
                BitmapFactory.decodeStream(stream, null, options);
            }
            options.inJustDecodeBounds = false;
            options.inSampleSize = 1;
            while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > MAX_IMAGE_EDGE) {
                options.inSampleSize *= 2;
            }
            try (InputStream stream = getContext().getContentResolver().openInputStream(uri)) {
                image = BitmapFactory.decodeStream(stream, null, options);
            }
        }
        if (image == null) throw new IOException("无法解码图片");
        try (ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            if (!image.compress(Bitmap.CompressFormat.JPEG, 82, bytes)) throw new IOException("无法压缩图片");
            return bytes.toByteArray();
        } finally {
            image.recycle();
        }
    }
}
