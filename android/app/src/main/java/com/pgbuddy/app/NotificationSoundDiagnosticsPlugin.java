package com.pgbuddy.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Resources;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;

@CapacitorPlugin(name = "NotificationSoundDiagnostics")
public class NotificationSoundDiagnosticsPlugin extends Plugin {
    private static final String NOTICE_CHANNEL_ID = "pgbuddy_notices_v3";
    private MediaPlayer activePlayer;

    @PluginMethod
    public void inspect(PluginCall call) {
        if (!requireDebugBuild(call)) return;

        JSObject result = new JSObject();
        Context context = getContext();
        Uri soundUri = noticeSoundUri();
        int resourceId = context.getResources().getIdentifier("pgbuddy_notice", "raw", context.getPackageName());
        result.put("rawResourceFound", resourceId != 0);
        result.put("rawResourceUri", soundUri.toString());

        int resourceBytes = 0;
        String resourceOpenError = null;
        try (InputStream input = context.getContentResolver().openInputStream(soundUri)) {
            if (input == null) {
                resourceOpenError = "ContentResolver returned no stream.";
            } else {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1) resourceBytes += count;
            }
        } catch (IOException | SecurityException error) {
            resourceOpenError = error.getClass().getSimpleName() + ": " + error.getMessage();
        }
        result.put("resourceUriOpened", resourceOpenError == null && resourceBytes > 0);
        result.put("resourceBytesRead", resourceBytes);
        result.put("resourceOpenError", resourceOpenError);

        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        String decodedDuration = null;
        String decodedMimeType = null;
        String decodeError = null;
        try {
            retriever.setDataSource(context, soundUri);
            decodedDuration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            decodedMimeType = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE);
        } catch (IllegalArgumentException | IllegalStateException | SecurityException error) {
            decodeError = error.getClass().getSimpleName() + ": " + error.getMessage();
        } finally {
            try {
                retriever.release();
            } catch (IOException error) {
                android.util.Log.w(
                    "NotificationSoundDiagnostics",
                    "Failed to release media metadata retriever",
                    error
                );
            }
        }
        result.put("nativeDecoderDurationMillis", decodedDuration);
        result.put("nativeDecoderMimeType", decodedMimeType);
        result.put("nativeDecoderError", decodeError);

        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        result.put("appNotificationsEnabled", notifications != null
            && (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || notifications.areNotificationsEnabled()));
        result.put("postNotificationsPermission", notificationPermissionStatus(context));
        result.put("defaultFcmChannelId", context.getString(R.string.default_notification_channel_id));

        if (notifications != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = notifications.getNotificationChannel(NOTICE_CHANNEL_ID);
            result.put("noticeChannelExists", channel != null);
            if (channel != null) {
                result.put("noticeChannelSoundUri", channel.getSound() == null ? null : channel.getSound().toString());
                result.put("noticeChannelImportance", channel.getImportance());
                result.put("noticeChannelImportanceName", importanceName(channel.getImportance()));
                result.put("noticeChannelVibrationEnabled", channel.shouldVibrate());
                AudioAttributes attributes = channel.getAudioAttributes();
                result.put("noticeChannelAudioUsage", attributes == null ? null : attributes.getUsage());
                result.put("noticeChannelAudioContentType", attributes == null ? null : attributes.getContentType());
            }
        } else {
            result.put("noticeChannelExists", false);
        }

        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) {
            result.put("notificationVolume", audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION));
            result.put("notificationVolumeMaximum", audio.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION));
            result.put("ringerMode", ringerModeName(audio.getRingerMode()));
        }

        if (notifications != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            result.put("notificationPolicyAccessGranted", notifications.isNotificationPolicyAccessGranted());
            result.put("doNotDisturbFilter", interruptionFilterName(notifications.getCurrentInterruptionFilter()));
        }
        call.resolve(result);
    }

    @PluginMethod
    public void playBundledSound(PluginCall call) {
        if (!requireDebugBuild(call)) return;

        releaseActivePlayer();
        MediaPlayer player = new MediaPlayer();
        try (android.content.res.AssetFileDescriptor afd =
                 getContext().getResources().openRawResourceFd(R.raw.pgbuddy_notice)) {
            if (afd == null) throw new IOException("The bundled notice sound resource could not be opened.");
            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            player.setDataSource(
                afd.getFileDescriptor(),
                afd.getStartOffset(),
                afd.getLength()
            );
            activePlayer = player;
            player.setOnCompletionListener(this::releasePlayer);
            player.setOnErrorListener((failedPlayer, what, extra) -> {
                releasePlayer(failedPlayer);
                call.reject("Android MediaPlayer failed (what=" + what + ", extra=" + extra + ").");
                return true;
            });
            player.prepare();
            player.start();
            JSObject result = new JSObject();
            result.put("started", player.isPlaying());
            result.put("durationMillis", player.getDuration());
            call.resolve(result);
        } catch (IOException | IllegalArgumentException | IllegalStateException
                 | Resources.NotFoundException | SecurityException error) {
            releasePlayer(player);
            call.reject("The bundled notice sound could not be prepared or started: " + error.getMessage(), error);
        }
    }

    private boolean requireDebugBuild(PluginCall call) {
        if ((getContext().getApplicationInfo().flags
            & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) return true;
        call.reject("Notification sound diagnostics are available only in debug builds.");
        return false;
    }

    private Uri noticeSoundUri() {
        return Uri.parse("android.resource://" + getContext().getPackageName() + "/raw/pgbuddy_notice");
    }

    private String notificationPermissionStatus(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "not-required";
        return context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            ? "granted"
            : "denied";
    }

    private String importanceName(int importance) {
        if (importance == NotificationManager.IMPORTANCE_NONE) return "none";
        if (importance == NotificationManager.IMPORTANCE_MIN) return "min";
        if (importance == NotificationManager.IMPORTANCE_LOW) return "low";
        if (importance == NotificationManager.IMPORTANCE_DEFAULT) return "default";
        if (importance == NotificationManager.IMPORTANCE_HIGH) return "high";
        if (importance == NotificationManager.IMPORTANCE_MAX) return "max";
        return "unknown";
    }

    private String ringerModeName(int mode) {
        if (mode == AudioManager.RINGER_MODE_NORMAL) return "normal";
        if (mode == AudioManager.RINGER_MODE_VIBRATE) return "vibrate";
        if (mode == AudioManager.RINGER_MODE_SILENT) return "silent";
        return "unknown";
    }

    private String interruptionFilterName(int filter) {
        if (filter == NotificationManager.INTERRUPTION_FILTER_ALL) return "all";
        if (filter == NotificationManager.INTERRUPTION_FILTER_PRIORITY) return "priority";
        if (filter == NotificationManager.INTERRUPTION_FILTER_NONE) return "none";
        if (filter == NotificationManager.INTERRUPTION_FILTER_ALARMS) return "alarms";
        return "unknown";
    }

    private void releaseActivePlayer() {
        if (activePlayer != null) releasePlayer(activePlayer);
    }

    private void releasePlayer(MediaPlayer player) {
        if (activePlayer == player) activePlayer = null;
        player.release();
    }

    @Override
    protected void handleOnDestroy() {
        releaseActivePlayer();
        super.handleOnDestroy();
    }
}
