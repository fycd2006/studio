package tw.edu.ntut.cdcamp;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Foreground service keeping the process alive while the camp alarm plays its
 * full configured duration (3–60s) and presents the lock-screen full-screen
 * {@link CampAlarmActivity}.
 */
public class CampAlarmService extends Service {

    public static final String ACTION_START_ALARM = "tw.edu.ntut.cdcamp.ACTION_START_SERVICE_ALARM";
    public static final String ACTION_STOP_ALARM = "tw.edu.ntut.cdcamp.ACTION_STOP_SERVICE_ALARM";

    private static final String EXTRA_ROUND_KEY = "roundKey";
    private static final String EXTRA_PATTERN = "pattern";
    private static final String EXTRA_DURATION_SECONDS = "durationSeconds";
    private static final String EXTRA_TRACK_INDEX = "trackIndex";
    private static final String EXTRA_PLAY_SOUND = "playSound";
    private static final String EXTRA_LAUNCH_FULL_SCREEN = "launchFullScreen";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_BODY = "body";
    private static final String EXTRA_VIBRATE = "vibrate";

    private static final long SILENT_DISPLAY_TIMEOUT_MS = 6_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable pendingAutoStop;

    public static void startAlarm(
            Context context,
            long roundKey,
            String pattern,
            int durationSeconds,
            boolean playSound,
            boolean launchFullScreen,
            boolean vibrate,
            String title,
            String body
    ) {
        startAlarm(context, roundKey, pattern, durationSeconds, 0, playSound, launchFullScreen, vibrate, title, body);
    }

    public static void startAlarm(
            Context context,
            long roundKey,
            String pattern,
            int durationSeconds,
            int trackIndex,
            boolean playSound,
            boolean launchFullScreen,
            boolean vibrate,
            String title,
            String body
    ) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        Intent intent = new Intent(appContext, CampAlarmService.class);
        intent.setAction(ACTION_START_ALARM);
        intent.putExtra(EXTRA_ROUND_KEY, roundKey);
        intent.putExtra(EXTRA_PATTERN, pattern != null ? pattern : "timeup");
        intent.putExtra(EXTRA_DURATION_SECONDS, CampAlarmEngine.clampDurationSeconds(durationSeconds));
        intent.putExtra(EXTRA_TRACK_INDEX, CampAlarmEngine.normalizeTrackIndex(trackIndex));
        intent.putExtra(EXTRA_PLAY_SOUND, playSound);
        intent.putExtra(EXTRA_LAUNCH_FULL_SCREEN, launchFullScreen);
        intent.putExtra(EXTRA_VIBRATE, vibrate);
        intent.putExtra(EXTRA_TITLE, title != null ? title : "");
        intent.putExtra(EXTRA_BODY, body != null ? body : "");
        ContextCompat.startForegroundService(appContext, intent);
    }

    public static void stop(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        CampAlarmEngine.getInstance().stop(appContext);
        CampAlarmActivity.dismissIfActive();
        CampNotificationHelper.cancelAlarmNotifications(appContext);
        appContext.stopService(new Intent(appContext, CampAlarmService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP_ALARM.equals(action)) {
            stopSelfAndAlarm();
            return START_NOT_STICKY;
        }

        if (!ACTION_START_ALARM.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        cancelPendingAutoStop();

        long roundKey = intent.getLongExtra(EXTRA_ROUND_KEY, 0L);
        String pattern = intent.getStringExtra(EXTRA_PATTERN);
        if (pattern == null) pattern = "timeup";
        boolean isTimeup = "timeup".equals(pattern);
        int durationSeconds = CampAlarmEngine.clampDurationSeconds(
                intent.getIntExtra(EXTRA_DURATION_SECONDS, 5)
        );
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(intent.getIntExtra(EXTRA_TRACK_INDEX, 0));
        boolean playSound = intent.getBooleanExtra(EXTRA_PLAY_SOUND, true);
        boolean launchFullScreen = intent.getBooleanExtra(EXTRA_LAUNCH_FULL_SCREEN, false) && isTimeup;
        boolean vibrate = intent.getBooleanExtra(EXTRA_VIBRATE, true);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);

        String resolvedTitle = (title != null && !title.isEmpty())
                ? title
                : (isTimeup ? "換關時間到！" : "剩餘 3 分鐘！");
        String resolvedBody = body != null ? body : (isTimeup ? "請各小隊進行換關" : "請各關卡準備換關");

        CampNotificationHelper.ensureChannels(this);
        if (isTimeup) {
            CampNotificationHelper.cancelOngoingNotification(this);
        }

        int notificationId = isTimeup ? CampNotificationHelper.ID_TIMEUP : CampNotificationHelper.ID_REMINDER;
        Notification notification = CampNotificationHelper.buildAlarmNotification(
                this,
                resolvedTitle,
                resolvedBody,
                isTimeup,
                launchFullScreen
        );

        int fgsType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                : 0;
        try {
            ServiceCompat.startForeground(this, notificationId, notification, fgsType);
        } catch (RuntimeException ignored) {
            // Fall through and still play best-effort on older/OEM-restricted shells
        }

        if (launchFullScreen) {
            CampAlarmEngine.getInstance().wakeScreenBriefly(this, 8_000L);
        }

        if (playSound) {
            CampAlarmEngine.getInstance().play(
                    this,
                    pattern,
                    durationSeconds,
                    roundKey,
                    trackIndex,
                    launchFullScreen,
                    vibrate,
                    this::finishPlayback
            );
        } else {
            long holdMs = launchFullScreen ? SILENT_DISPLAY_TIMEOUT_MS : 1_500L;
            pendingAutoStop = this::finishPlayback;
            handler.postDelayed(pendingAutoStop, holdMs);
        }

        return START_NOT_STICKY;
    }

    private void finishPlayback() {
        cancelPendingAutoStop();
        CampAlarmActivity.dismissIfActive();
        CampNotificationHelper.cancelAlarmNotifications(this);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void stopSelfAndAlarm() {
        cancelPendingAutoStop();
        CampAlarmEngine.getInstance().stop(this);
        CampAlarmActivity.dismissIfActive();
        CampNotificationHelper.cancelAlarmNotifications(this);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void cancelPendingAutoStop() {
        if (pendingAutoStop != null) {
            handler.removeCallbacks(pendingAutoStop);
            pendingAutoStop = null;
        }
    }

    @Override
    public void onDestroy() {
        cancelPendingAutoStop();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
