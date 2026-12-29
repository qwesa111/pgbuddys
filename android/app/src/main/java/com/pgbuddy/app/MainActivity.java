package com.pgbuddy.app;

import android.os.Bundle;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private void createNoticeChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notifications = getSystemService(NotificationManager.class);
        if (notifications == null) return;
        NotificationChannel channel = new NotificationChannel(
            "pgbuddy_notices_v1",
            "PG Notices",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Important notices from your PG");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 200, 100, 200 });
        Uri sound = Uri.parse("android.resource://" + getPackageName() + "/raw/pgbuddy_notice");
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(sound, attributes);
        notifications.createNotificationChannel(channel);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureViewerPlugin.class);
        super.onCreate(savedInstanceState);
        createNoticeChannel();
        EdgeToEdge.enable(this);
    }
}
