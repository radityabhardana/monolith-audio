package com.monolith.audio;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "DeviceAudio",
    permissions = {
        @Permission(alias = "audioMedia", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "audioLegacy", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class DeviceAudioPlugin extends Plugin {
    private static final String ALIAS_MEDIA = "audioMedia";
    private static final String ALIAS_LEGACY = "audioLegacy";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private String getRequiredAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? ALIAS_MEDIA : ALIAS_LEGACY;
    }

    @PluginMethod
    public void scanMusic(PluginCall call) {
        String alias = getRequiredAlias();
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            boolean requestPermission = Boolean.TRUE.equals(call.getBoolean("requestPermission", false));
            if (requestPermission) {
                requestPermissionForAlias(alias, call, "scanPermissionCallback");
            } else {
                JSObject out = new JSObject();
                out.put("granted", false);
                out.put("items", new JSArray());
                call.resolve(out);
            }
            return;
        }
        runScan(call);
    }

    @PermissionCallback
    private void scanPermissionCallback(PluginCall call) {
        if (getPermissionState(getRequiredAlias()) == PermissionState.GRANTED) {
            runScan(call);
        } else {
            JSObject out = new JSObject();
            out.put("granted", false);
            out.put("items", new JSArray());
            call.resolve(out);
        }
    }

    private boolean isExcludedAudioPath(String path, String fileName) {
        String lowerPath = path.toLowerCase().replace('\\', '/');
        String lowerName = fileName.toLowerCase();
        String[] blockedPathSegments = {
            "whatsapp", "com.whatsapp", "com.whatsapp.w4b", "whatsapp business",
            "voice notes", "voicenotes", "telegram", "discord", "viber", "wechat", "signal", "/line/",
            "ringtones", "notifications", "alarms", "recordings", "miui/sound_recorder", "/record/",
            "callrecord", "callrecordings", "call_rec", "/call/", "sound_recorder", "voice_recorder",
            "voicerecorder", "audiorecorder", "screenrecorder", "snaptube/.cache",
            "/android/media/", "/android/data/", "/android/obb/", "/system/", "/cache/"
        };
        for (String seg : blockedPathSegments) {
            if (lowerPath.contains(seg)) return true;
        }
        if (lowerName.endsWith(".amr") || lowerName.endsWith(".3gp") ||
            lowerName.endsWith(".awb") || lowerName.endsWith(".m4r")) {
            return true;
        }
        if (lowerName.matches("^(ptt|aud)-\\d{8}-wa\\d+.*")) {
            return true;
        }
        if ((lowerName.startsWith("ptt-") || lowerName.startsWith("aud-")) &&
            (lowerPath.contains("media") || lowerPath.contains("voice"))) {
            return true;
        }
        return false;
    }

    private void runScan(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        executor.execute(() -> {
            JSArray items = new JSArray();
            ContentResolver resolver = ctx.getContentResolver();
            Map<Long, String> albumArtCache = new HashMap<>();

            String[] projection = {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.ALBUM_ID,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.DATA,
                MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.IS_MUSIC
            };

            String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND "
                + MediaStore.Audio.Media.DURATION + " >= 30000";
            String sortOrder = MediaStore.Audio.Media.DATE_ADDED + " DESC";

            try (Cursor cursor = resolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                    int titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
                    int artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
                    int albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
                    int albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID);
                    int durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
                    int dataCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE);
                    int isMusicCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.IS_MUSIC);

                    while (cursor.moveToNext()) {
                        String path = cursor.getString(dataCol);
                        if (path == null || path.isEmpty()) continue;
                        File f = new File(path);
                        if (!f.exists() || !f.canRead()) continue;
                        if (isExcludedAudioPath(path, f.getName())) continue;

                        long durationMs = cursor.getLong(durCol);
                        int isMusic = cursor.getInt(isMusicCol);
                        if (isMusic == 0 || durationMs < 30000) continue;

                        long id = cursor.getLong(idCol);
                        String title = cursor.getString(titleCol);
                        String artist = cursor.getString(artistCol);
                        String album = cursor.getString(albumCol);
                        long albumId = cursor.getLong(albumIdCol);
                        long fileSize = cursor.getLong(sizeCol);

                        if (artist == null || "<unknown>".equals(artist)) artist = "Unknown Artist";
                        if (album == null || "<unknown>".equals(album)) album = "Device Audio";
                        if (title == null || title.isEmpty()) {
                            title = f.getName().replaceFirst("\\.[^.]+$", "");
                        }

                        File parent = f.getParentFile();
                        String folderName = parent != null ? parent.getName() : "Music";

                        String bitrateLabel = "LOCAL";
                        if (durationMs > 0 && fileSize > 0) {
                            long kbps = Math.round((fileSize * 8.0) / durationMs);
                            if (kbps >= 64 && kbps <= 3200) {
                                bitrateLabel = kbps + " kbps";
                            }
                        }

                        String coverDataUrl = albumArtCache.get(albumId);
                        if (coverDataUrl == null && !albumArtCache.containsKey(albumId)) {
                            coverDataUrl = loadAlbumArtBase64(ctx, resolver, albumId, path);
                            albumArtCache.put(albumId, coverDataUrl);
                        }

                        JSObject obj = new JSObject();
                        obj.put("id", String.valueOf(id));
                        obj.put("title", title);
                        obj.put("artist", artist);
                        obj.put("album", album);
                        obj.put("durationSec", durationMs / 1000.0);
                        obj.put("path", path);
                        obj.put("folderName", folderName);
                        obj.put("bitrateLabel", bitrateLabel);
                        if (coverDataUrl != null) {
                            obj.put("coverDataUrl", coverDataUrl);
                        }
                        items.put(obj);
                    }
                }
            } catch (Exception ignored) {
            }

            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("items", items);
            call.resolve(out);
        });
    }

    private String loadAlbumArtBase64(Context ctx, ContentResolver resolver, long albumId, String filePath) {
        Bitmap bmp = null;
        if (albumId > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                Uri artUri = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId);
                bmp = resolver.loadThumbnail(artUri, new Size(240, 240), null);
            } catch (Exception ignored) {
            }
        }
        if (bmp == null) {
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                retriever.setDataSource(filePath);
                byte[] art = retriever.getEmbeddedPicture();
                if (art != null && art.length > 0) {
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = 2;
                    bmp = BitmapFactory.decodeByteArray(art, 0, art.length, opts);
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    retriever.release();
                } catch (Exception ignored) {
                }
            }
        }
        if (bmp == null) return null;

        try {
            int maxDim = 240;
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (w > maxDim || h > maxDim) {
                float scale = Math.min((float) maxDim / w, (float) maxDim / h);
                bmp = Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 76, baos);
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception ignored) {
            return null;
        }
    }

    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        String title = call.getString("title", "Monolith Audio");
        String artist = call.getString("artist", "Playing local audio");
        Context ctx = getContext().getApplicationContext();
        try {
            Intent intent = new Intent(ctx, PlaybackKeepAliveService.class);
            if (playing) {
                intent.putExtra(PlaybackKeepAliveService.EXTRA_TITLE, title);
                intent.putExtra(PlaybackKeepAliveService.EXTRA_ARTIST, artist);
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.stopService(intent);
            }
        } catch (Exception ignored) {
        }
        call.resolve();
    }
}
