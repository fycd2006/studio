package tw.edu.ntut.cdcamp;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * Receives exact {@link AlarmManager} wake-ups for timer milestones even when the
 * phone screen is locked or Android is in Doze mode, and handles the notification
 * "關閉鬧鐘" / "停止提示音" action.
 */
public class CampAlarmReceiver extends BroadcastReceiver {

    public static final String ACTION_FIRE_ALARM = "tw.edu.ntut.cdcamp.ACTION_FIRE_ALARM";
    public static final String ACTION_STOP_ALARM = "tw.edu.ntut.cdcamp.ACTION_STOP_ALARM";

    public static final int REQ_REMINDER = 5101;
    public static final int REQ_TIMEUP = 5102;

    private static final String EXTRA_ROUND_KEY = "roundKey";
    private static final String EXTRA_PATTERN = "pattern";
    private static final String EXTRA_DURATION_SECONDS = "durationSeconds";
    private static final String EXTRA_TRACK_INDEX = "trackIndex";
    private static final String EXTRA_PLAY_SOUND = "playSound";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_BODY = "body";

    public static boolean canScheduleExactAlarms(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return am.canScheduleExactAlarms();
        }
        return true;
    }

    public static boolean scheduleAlarm(
            Context context,
            int requestCode,
            long triggerAtMs,
            long roundKey,
            String pattern,
            int durationSeconds,
            boolean playSound,
            String title,
            String body
    ) {
        return scheduleAlarm(context, requestCode, triggerAtMs, roundKey, pattern, durationSeconds, 0, playSound, title, body);
    }

    public static boolean scheduleAlarm(
            Context context,
            int requestCode,
            long triggerAtMs,
            long roundKey,
            String pattern,
            int durationSeconds,
            int trackIndex,
            boolean playSound,
            String title,
            String body
    ) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;

        Intent fireIntent = new Intent(appContext, CampAlarmReceiver.class);
        fireIntent.setAction(ACTION_FIRE_ALARM);
        fireIntent.putExtra(EXTRA_ROUND_KEY, roundKey);
        fireIntent.putExtra(EXTRA_PATTERN, pattern);
        fireIntent.putExtra(EXTRA_DURATION_SECONDS, CampAlarmEngine.clampDurationSeconds(durationSeconds));
        fireIntent.putExtra(EXTRA_TRACK_INDEX, CampAlarmEngine.normalizeTrackIndex(trackIndex));
        fireIntent.putExtra(EXTRA_PLAY_SOUND, playSound);
        fireIntent.putExtra(EXTRA_TITLE, title != null ? title : "");
        fireIntent.putExtra(EXTRA_BODY, body != null ? body : "");

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent firePendingIntent = PendingIntent.getBroadcast(appContext, requestCode, fireIntent, flags);

        Intent showIntent = new Intent(appContext, MainActivity.class);
        showIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        showIntent.putExtra(MainActivity.EXTRA_FROM_ALARM, true);
        PendingIntent showPendingIntent = PendingIntent.getActivity(appContext, requestCode, showIntent, flags);

        if (canScheduleExactAlarms(appContext)) {
            try {
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtMs, showPendingIntent);
                am.setAlarmClock(info, firePendingIntent);
                return true;
            } catch (SecurityException ignored) {
                // Fall through to Doze-aware non-exact wakeup
            }
        }

        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, firePendingIntent);
        return false;
    }

    public static void cancelAlarm(Context context, int requestCode) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(appContext, CampAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_ALARM);
        int flags = PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent existing = PendingIntent.getBroadcast(appContext, requestCode, intent, flags);
        if (existing != null) {
            am.cancel(existing);
            existing.cancel();
        }
    }

    public static void cancelAllAlarms(Context context) {
        cancelAlarm(context, REQ_REMINDER);
        cancelAlarm(context, REQ_TIMEUP);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        CampAlarmEngine engine = CampAlarmEngine.getInstance();

        if (ACTION_STOP_ALARM.equals(action)) {
            CampAlarmService.stop(context);
            return;
        }

        if (!ACTION_FIRE_ALARM.equals(action)) return;

        long roundKey = intent.getLongExtra(EXTRA_ROUND_KEY, 0L);
        String pattern = intent.getStringExtra(EXTRA_PATTERN);
        if (pattern == null) pattern = "timeup";
        boolean isTimeup = "timeup".equals(pattern);
        int durationSeconds = CampAlarmEngine.clampDurationSeconds(
                intent.getIntExtra(EXTRA_DURATION_SECONDS, 5)
        );
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(intent.getIntExtra(EXTRA_TRACK_INDEX, 0));
        boolean playSound = intent.getBooleanExtra(EXTRA_PLAY_SOUND, true);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);

        if (isTimeup) {
            CampNotificationHelper.cancelOngoingNotification(context);
        }

        boolean shouldNotify = !engine.hasNotified(context, roundKey, pattern);
        boolean shouldPlay = playSound && !engine.hasSoundFired(context, roundKey, pattern);
        if (!shouldNotify && !shouldPlay) {
            return;
        }

        if (shouldNotify) {
            engine.markNotified(context, roundKey, pattern);
        }

        String resolvedTitle = (title != null && !title.isEmpty())
                ? title
                : (isTimeup ? "換關時間到！" : "剩餘 3 分鐘！");
        String resolvedBody = body != null ? body : "";

        try {
            CampAlarmService.startAlarm(
                    context,
                    roundKey,
                    pattern,
                    durationSeconds,
                    trackIndex,
                    shouldPlay,
                    isTimeup,
                    true,
                    resolvedTitle,
                    resolvedBody
            );
        } catch (RuntimeException ignored) {
            // Fallback for OEMs that throw ForegroundServiceStartNotAllowedException
            if (shouldNotify) {
                CampNotificationHelper.show(
                        context,
                        resolvedTitle,
                        resolvedBody,
                        false,
                        isTimeup,
                        isTimeup ? "timer-end" : "timer-warning"
                );
            }
            if (shouldPlay) {
                engine.play(context, pattern, durationSeconds, roundKey, trackIndex, isTimeup, true, null);
            } else if (isTimeup) {
                engine.wakeScreenBriefly(context, 4_000L);
            }
        }
    }
}
