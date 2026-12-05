package com.vikatech.smarthome;

import android.content.Intent;
import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;

import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String MEETING_CHANNEL_ID = "vikatech_meeting_calls";
    private static final int NOTIFICATION_PERMISSION_REQUEST = 8412;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().addJavascriptInterface(new VikaTechNativeBridge(), "VikaTechNative");
        }
        createMeetingNotificationChannel();
        enterImmersiveMode();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != NOTIFICATION_PERMISSION_REQUEST) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        dispatchNotificationPermission(granted);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveMode();
    }

    private void enterImmersiveMode() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                getWindow(),
                getWindow().getDecorView()
        );
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        );
    }

    private void createMeetingNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(MEETING_CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                MEETING_CHANNEL_ID,
                "VikaTech meeting calls",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Incoming VikaTech meeting calls and meeting starts");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 260, 140, 260 });
        manager.createNotificationChannel(channel);
    }

    private boolean hasNotificationPermission() {
        return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private void dispatchNotificationPermission(boolean granted) {
        if (bridge == null || bridge.getWebView() == null) return;
        String permission = granted ? "granted" : "denied";
        bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('vikatech-native-notification-permission',{detail:{permission:'" + permission + "'}}));",
                null
        ));
    }

    private final class VikaTechNativeBridge {
        @JavascriptInterface
        public boolean hasNotificationPermission() {
            return MainActivity.this.hasNotificationPermission();
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 33 || hasNotificationPermission()) {
                    dispatchNotificationPermission(hasNotificationPermission());
                    return;
                }
                requestPermissions(
                        new String[] { Manifest.permission.POST_NOTIFICATIONS },
                        NOTIFICATION_PERMISSION_REQUEST
                );
            });
        }

        @JavascriptInterface
        public void showMeetingNotification(String title, String body, String url, String tag) {
            runOnUiThread(() -> {
                if (!hasNotificationPermission() || bridge == null || bridge.getWebView() == null) return;
                Uri current = Uri.parse(bridge.getWebView().getUrl() == null ? "" : bridge.getWebView().getUrl());
                if (!"https".equals(current.getScheme()) || !"home-automation-mauve-one.vercel.app".equals(current.getHost())) return;

                Uri target = Uri.parse(url == null ? "" : url);
                String meetingPath = target.getPath() == null ? "" : target.getPath();
                if (!"https".equals(target.getScheme()) || !current.getHost().equals(target.getHost())
                        || !meetingPath.matches("/meeting/[A-Za-z0-9_-]{8,80}")) return;
                String meetingId = meetingPath.substring("/meeting/".length());
                Intent openMeeting = new Intent(MainActivity.this, MainActivity.class);
                openMeeting.setAction(Intent.ACTION_VIEW);
                openMeeting.setData(Uri.parse("com.vikatech.smarthome://meeting/" + meetingId));
                openMeeting.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                int requestCode = (tag == null ? meetingId : tag).hashCode();
                PendingIntent pendingIntent = PendingIntent.getActivity(
                        MainActivity.this,
                        requestCode,
                        openMeeting,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? new Notification.Builder(MainActivity.this, MEETING_CHANNEL_ID)
                        : new Notification.Builder(MainActivity.this).setPriority(Notification.PRIORITY_HIGH);
                builder.setSmallIcon(android.R.drawable.stat_notify_chat)
                        .setContentTitle(title == null ? "VikaTech meeting" : title)
                        .setContentText(body == null ? "A meeting needs your attention." : body)
                        .setCategory(Notification.CATEGORY_CALL)
                        .setVisibility(Notification.VISIBILITY_PUBLIC)
                        .setAutoCancel(true)
                        .setContentIntent(pendingIntent)
                        .setVibrate(new long[] { 0, 260, 140, 260 });
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) manager.notify(requestCode, builder.build());
            });
        }
    }
}
