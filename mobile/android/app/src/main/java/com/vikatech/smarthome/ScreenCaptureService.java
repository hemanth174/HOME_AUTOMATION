package com.vikatech.smarthome;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenCaptureService extends Service {
    static final String ACTION_STOP = "com.vikatech.smarthome.STOP_SCREEN_CAPTURE";
    static final String CHANNEL_ID = "vikatech_screen_sharing";
    private static final int NOTIFICATION_ID = 8413;
    private static final int MAX_CAPTURE_DIMENSION = 640;
    private static final long FRAME_INTERVAL_MS = 166;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private long lastFrameAt;
    private boolean stopped;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopCapture(true);
            return START_NOT_STICKY;
        }
        if (mediaProjection != null) return START_NOT_STICKY;

        startInForeground();
        int resultCode = intent == null
                ? 0
                : intent.getIntExtra(MainActivity.SCREEN_CAPTURE_RESULT_CODE, 0);
        Intent resultData = null;
        if (intent != null) {
            if (Build.VERSION.SDK_INT >= 33) {
                resultData = intent.getParcelableExtra(MainActivity.SCREEN_CAPTURE_RESULT_DATA, Intent.class);
            } else {
                resultData = intent.getParcelableExtra(MainActivity.SCREEN_CAPTURE_RESULT_DATA);
            }
        }
        if (resultData == null) {
            failCapture("Android did not return screen-capture permission.");
            return START_NOT_STICKY;
        }

        try {
            MediaProjectionManager manager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            mediaProjection = manager == null ? null : manager.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                failCapture("Android could not start screen capture.");
                return START_NOT_STICKY;
            }
            startCapture();
        } catch (Exception failure) {
            failCapture(failure.getMessage() == null ? "Android could not start screen capture." : failure.getMessage());
        }
        return START_NOT_STICKY;
    }

    private void startInForeground() {
        Intent openApp = new Intent(this, MainActivity.class);
        openApp.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                NOTIFICATION_ID,
                openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        Notification notification = builder
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentTitle("VikaTech is sharing your screen")
                .setContentText("Your meeting participants can see your screen.")
                .setCategory(Notification.CATEGORY_SERVICE)
                .setOngoing(true)
                .setContentIntent(contentIntent)
                .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Meeting screen sharing",
                NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shown while VikaTech shares your screen in a meeting.");
        manager.createNotificationChannel(channel);
    }

    private void startCapture() {
        DisplayMetrics displayMetrics = new DisplayMetrics();
        WindowManager windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (windowManager == null) throw new IllegalStateException("Android display is unavailable.");
        windowManager.getDefaultDisplay().getRealMetrics(displayMetrics);

        float scale = Math.min(1f, (float) MAX_CAPTURE_DIMENSION / Math.max(displayMetrics.widthPixels, displayMetrics.heightPixels));
        int width = Math.max(2, ((int) (displayMetrics.widthPixels * scale)) & ~1);
        int height = Math.max(2, ((int) (displayMetrics.heightPixels * scale)) & ~1);
        int densityDpi = displayMetrics.densityDpi;

        captureThread = new HandlerThread("VikaTechScreenCapture");
        captureThread.start();
        captureHandler = new Handler(captureThread.getLooper());
        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(this::sendLatestFrame, captureHandler);
        mediaProjection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopCapture(true);
            }
        }, captureHandler);
        virtualDisplay = mediaProjection.createVirtualDisplay(
                "VikaTech meeting screen",
                width,
                height,
                densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
        );
    }

    private void sendLatestFrame(ImageReader reader) {
        Image image = null;
        Bitmap paddedBitmap = null;
        Bitmap croppedBitmap = null;
        try {
            long now = SystemClock.elapsedRealtime();
            if (now - lastFrameAt < FRAME_INTERVAL_MS) {
                image = reader.acquireLatestImage();
                return;
            }
            lastFrameAt = now;
            image = reader.acquireLatestImage();
            if (image == null || image.getPlanes().length == 0) return;

            int width = image.getWidth();
            int height = image.getHeight();
            Image.Plane plane = image.getPlanes()[0];
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int paddedWidth = Math.max(width, rowStride / Math.max(1, pixelStride));
            ByteBuffer pixels = plane.getBuffer();
            pixels.rewind();
            paddedBitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888);
            paddedBitmap.copyPixelsFromBuffer(pixels);
            croppedBitmap = Bitmap.createBitmap(paddedBitmap, 0, 0, width, height);

            ByteArrayOutputStream output = new ByteArrayOutputStream(48 * 1024);
            croppedBitmap.compress(Bitmap.CompressFormat.JPEG, 58, output);
            String dataUrl = "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
            MainActivity.dispatchScreenCaptureFrame(dataUrl);
        } catch (Exception ignored) {
            // A frame can be dropped while Android is rotating or closing the projection.
        } finally {
            if (image != null) image.close();
            if (croppedBitmap != null && croppedBitmap != paddedBitmap) croppedBitmap.recycle();
            if (paddedBitmap != null) paddedBitmap.recycle();
        }
    }

    private void failCapture(String message) {
        MainActivity.dispatchScreenCaptureError(message);
        stopCapture(false);
    }

    private void stopCapture(boolean notifyWebView) {
        if (stopped) return;
        stopped = true;
        if (virtualDisplay != null) {
            virtualDisplay.release();
            virtualDisplay = null;
        }
        if (imageReader != null) {
            imageReader.setOnImageAvailableListener(null, null);
            imageReader.close();
            imageReader = null;
        }
        if (mediaProjection != null) {
            MediaProjection projection = mediaProjection;
            mediaProjection = null;
            try { projection.stop(); } catch (Exception ignored) {}
        }
        if (captureThread != null) {
            captureThread.quitSafely();
            captureThread = null;
            captureHandler = null;
        }
        if (notifyWebView) MainActivity.dispatchScreenCaptureEnded();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (!stopped) stopCapture(true);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
