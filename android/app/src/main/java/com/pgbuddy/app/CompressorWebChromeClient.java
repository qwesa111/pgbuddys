package com.pgbuddy.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;
import java.util.UUID;

/** Adds only compressor video capture; all other WebChromeClient features are inherited. */
public final class CompressorWebChromeClient extends BridgeWebChromeClient {
    private static final String COMPRESSOR_HOST = "image-compresser.vkishnu141.workers.dev";

    private final AppCompatActivity activity;
    private final Uri appOrigin;
    private final ActivityResultLauncher<String> cameraLauncher;
    private PermissionRequest pendingCameraRequest;
    private boolean permissionInFlight;
    private boolean disposed;

    public CompressorWebChromeClient(Bridge bridge) {
        super(bridge);
        activity = bridge.getActivity();
        appOrigin = Uri.parse(bridge.getLocalUrl());
        // A request belongs to this WebView instance, not to a recreated activity.
        // A unique registry key prevents a restored result from authorizing a new request.
        cameraLauncher = activity.getActivityResultRegistry().register(
            "pgbuddy.compressor.camera." + UUID.randomUUID(),
            activity,
            new ActivityResultContracts.RequestPermission(),
            granted -> completeCameraRequest(Boolean.TRUE.equals(granted))
        );
    }

    private static int effectivePort(Uri origin) {
        if (origin.getPort() != -1) return origin.getPort();
        return "https".equals(origin.getScheme()) ? 443 : "http".equals(origin.getScheme()) ? 80 : -1;
    }

    private static boolean isCompressorOrigin(Uri origin) {
        return origin != null
            && origin.getUserInfo() == null
            && "https".equals(origin.getScheme())
            && COMPRESSOR_HOST.equals(origin.getHost())
            && effectivePort(origin) == 443;
    }

    private boolean isAppOrigin(Uri origin) {
        return origin != null
            && origin.getUserInfo() == null
            && appOrigin.getScheme().equals(origin.getScheme())
            && appOrigin.getHost().equals(origin.getHost())
            && effectivePort(appOrigin) == effectivePort(origin);
    }

    private static boolean requestsVideo(PermissionRequest request) {
        return Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
    }

    private boolean hasCameraPermission() {
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isActive() {
        return !disposed && !activity.isFinishing() && !activity.isDestroyed();
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        // WebChromeClient permission callbacks and Activity Result callbacks run on the UI thread.
        if (!isActive()) {
            request.deny();
            return;
        }
        if (isAppOrigin(request.getOrigin())) {
            super.onPermissionRequest(request);
            return;
        }
        if (!isCompressorOrigin(request.getOrigin()) || !requestsVideo(request)) {
            request.deny();
            return;
        }
        // Do not replace a request while its runtime dialog/result is outstanding,
        // including when the original iframe closed and cancelled that request.
        if (permissionInFlight) {
            if (request != pendingCameraRequest) request.deny();
            return;
        }
        if (hasCameraPermission()) {
            request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
            return;
        }
        pendingCameraRequest = request;
        permissionInFlight = true;
        try {
            // Android retains denial / don't-ask-again decisions. No automatic retry.
            cameraLauncher.launch(Manifest.permission.CAMERA);
        } catch (IllegalStateException | SecurityException error) {
            completeCameraRequest(false);
        }
    }

    private void completeCameraRequest(boolean granted) {
        PermissionRequest request = pendingCameraRequest;
        pendingCameraRequest = null;
        permissionInFlight = false;
        if (request == null) return; // Cancelled, disposed, or an obsolete activity result.
        if (granted && isActive() && hasCameraPermission()
            && isCompressorOrigin(request.getOrigin()) && requestsVideo(request)) {
            // Never grant request.getResources(): it may also contain microphone access.
            request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        } else {
            request.deny();
        }
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        if (request == pendingCameraRequest) {
            pendingCameraRequest = null;
            // Keep the dialog slot occupied until its callback arrives.
        }
        super.onPermissionRequestCanceled(request);
    }

    /** Called before Capacitor destroys the WebView. Never retain requests across recreation. */
    public void dispose() {
        disposed = true;
        completeCameraRequest(false);
        cameraLauncher.unregister();
    }
}
