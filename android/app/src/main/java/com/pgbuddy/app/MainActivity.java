package com.pgbuddy.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private CompressorWebChromeClient compressorWebChromeClient;

    @Override
    protected void load() {
        super.load();
        // Capacitor 9.2.0 creates its bridge here during onCreate, before STARTED.
        // Register the subclass's activity-result launchers in that same lifecycle phase.
        compressorWebChromeClient = new CompressorWebChromeClient(getBridge());
        getBridge().getWebView().setWebChromeClient(compressorWebChromeClient);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureViewerPlugin.class);
        registerPlugin(NotificationSoundDiagnosticsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public void onDestroy() {
        if (compressorWebChromeClient != null) compressorWebChromeClient.dispose();
        super.onDestroy();
    }
}
