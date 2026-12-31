package com.pgbuddy.app;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import java.io.IOException;
import java.io.InputStream;

public class PGBuddyApplication extends Application {
    private static final String TAG = "PGBuddyNoticeSound";
    private static final String NOTICE_CHANNEL_ID = "pgbuddy_notices_v3";

    @Override
    public void onCreate() {
        super.onCreate();
        createNoticeChannel();
    }

    private void createNoticeChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notifications = getSystemService(NotificationManager.class);
        if (notifications == null) return;

        NotificationChannel channel = new NotificationChannel(
            NOTICE_CHANNEL_ID,
            "PG Notices",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Important notices from your PG");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 200, 100, 200 });
        Uri sound = Uri.parse("android.resource://" + getPackageName() + "/raw/pgbuddy_notice");
        if (getResources().getIdentifier("pgbuddy_notice", "raw", getPackageName()) == 0) {
            Log.e(TAG, "The PG notice sound resource is missing; the notice channel was not created.");
            return;
        }
        try (InputStream ignored = getContentResolver().openInputStream(sound)) {
            if (ignored == null) {
                Log.e(TAG, "The PG notice sound URI could not be resolved; the notice channel was not created.");
                return;
            }
        } catch (IOException | SecurityException error) {
            Log.e(TAG, "The PG notice sound URI could not be opened; the notice channel was not created.", error);
            return;
        }
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(sound, attributes);
        notifications.createNotificationChannel(channel);
    }
}
