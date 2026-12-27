package tw.edu.ntut.cdcamp;

import android.content.Context;
import android.os.PowerManager;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Map;

/**
 * Receives high-priority data-only FCM messages even when the app is swiped away
 * or the phone screen is locked.
 *
 * Acquires a brief PARTIAL_WAKE_LOCK while processing so Doze mode cannot suspend
 * the CPU before AlarmManager wake-ups are registered.
 */
public class CampFcmService extends FirebaseMessagingService {

    private static final String DEFAULT_TIMER_TOPIC = "camp_timer_broadcast";
    private static final long FCM_WAKELOCK_TIMEOUT_MS = 10_000L;

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        CampAlarmEngine.saveFcmToken(this, token);
        if (CampAlarmEngine.isTopicSubscribedPref(this)) {
            try {
                FirebaseMessaging.getInstance().subscribeToTopic(DEFAULT_TIMER_TOPIC);
            } catch (RuntimeException ignored) {}
        }
        SystemChromePlugin.emitFcmTokenRefreshed(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        super.onMessageReceived(message);
        Map<String, String> data = message.getData();
        if (data == null || data.isEmpty()) return;

        String action = data.get("action");
        if (action == null) return;

        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cdcamp:fcmWake");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(FCM_WAKELOCK_TIMEOUT_MS);
            }
            handleAction(action, data);
        } catch (RuntimeException ignored) {
            // Best effort delivery handling
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (RuntimeException ignored) {}
            }
        }
    }

    private void handleAction(String action, Map<String, String> data) {
        if ("test".equals(action)) {
            String title = data.get("title");
            String body = data.get("body");
            CampAlarmEngine.getInstance().wakeScreenBriefly(this, 4_000L);
            CampNotificationHelper.showTestPushNotification(this, title, body);
            if (CampAlarmEngine.getSoundEnabledPref(this)) {
                CampAlarmEngine.getInstance().play(this, "reminder", 2, 0L, false, true);
            }
            return;
        }

        if ("stop".equals(action) || "reset".equals(action)) {
            CampAlarmReceiver.cancelAllAlarms(this);
            CampAlarmService.stop(this);
            CampNotificationHelper.cancelOngoingNotification(this);
            CampAlarmEngine.setLastRunningRoundKey(this, -1L);
            return;
        }

        if (!"start".equals(action) && !"extend".equals(action)) return;

        long roundKey = parseLong(data.get("roundKey"), 0L);
        long targetEndTime = parseLong(data.get("targetEndTime"), 0L);
        long sentAtMs = parseLong(data.get("sentAtMs"), 0L);
        int durationSeconds = (int) Math.max(0L, parseLong(data.get("durationSeconds"), 0L));
        int alarmDurationSeconds = CampAlarmEngine.clampDurationSeconds(
                (int) parseLong(data.get("alarmDurationSeconds"), 5L)
        );
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(
                (int) parseLong(data.get("trackIndex"), 0L)
        );

        long nowLocal = System.currentTimeMillis();
        long localEndMs = targetEndTime;
        if (sentAtMs > 0L && targetEndTime > 0L) {
            long offsetMs = sentAtMs - nowLocal;
            localEndMs = targetEndTime - offsetMs;
        }
        if (localEndMs <= nowLocal + 500L) {
            return;
        }

        if (roundKey <= 0L) {
            roundKey = targetEndTime;
        }

        boolean isExtend = "extend".equals(action);
        long prevRound = CampAlarmEngine.getLastRunningRoundKey(this);
        boolean alertOnce = isExtend || (roundKey > 0L && roundKey == prevRound);
        if (roundKey > 0L) {
            CampAlarmEngine.setLastRunningRoundKey(this, roundKey);
        }

        String endClock = new SimpleDateFormat("HH:mm:ss", Locale.TAIWAN).format(new Date(localEndMs));
        String durationText = formatShortDuration(durationSeconds);
        String title = isExtend ? "已延長計時" : "已開始計時";
        String body = "將於 " + endClock + " 結束（" + durationText + "）";

        CampNotificationHelper.showRunningCountdown(this, localEndMs, title, body, alertOnce);

        // Schedule native AlarmManager wake-ups so lock-screen full-screen alarm fires even if app stays closed
        CampAlarmReceiver.cancelAllAlarms(this);
        boolean playSound = CampAlarmEngine.getSoundEnabledPref(this);

        long reminderAtMs = localEndMs - 180_000L;
        if (durationSeconds > 180 && reminderAtMs > nowLocal + 500L) {
            CampAlarmReceiver.scheduleAlarm(
                    this,
                    CampAlarmReceiver.REQ_REMINDER,
                    reminderAtMs,
                    roundKey,
                    "reminder",
                    alarmDurationSeconds,
                    playSound,
                    "剩餘 3 分鐘！",
                    "請各關卡準備換關"
            );
        }

        CampAlarmReceiver.scheduleAlarm(
                this,
                CampAlarmReceiver.REQ_TIMEUP,
                localEndMs,
                roundKey,
                "timeup",
                alarmDurationSeconds,
                trackIndex,
                playSound,
                "換關時間到！",
                "請各小隊進行換關"
        );
    }

    private static long parseLong(String value, long fallback) {
        if (value == null || value.isEmpty()) return fallback;
        try {
            return Long.parseLong(value.trim());
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static String formatShortDuration(int totalSeconds) {
        int safe = Math.max(0, totalSeconds);
        int h = safe / 3600;
        int m = (safe % 3600) / 60;
        int s = safe % 60;
        if (h > 0) {
            return m > 0 ? h + " 小時 " + m + " 分鐘" : h + " 小時";
        }
        if (m > 0 && s == 0) {
            return m + " 分鐘";
        }
        if (m > 0) {
            return m + " 分 " + s + " 秒";
        }
        return s + " 秒";
    }
}
