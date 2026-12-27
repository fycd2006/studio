package tw.edu.ntut.cdcamp;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/**
 * Manages native Android notification channels and posts high-priority timer alerts
 * (including lock-screen full-screen intent to {@link CampAlarmActivity}, ongoing
 * Chronometer countdown when timer starts, and "關閉鬧鐘" stop action).
 *
 * Channel sounds are intentionally disabled (null) because {@link CampAlarmEngine}
 * plays the unified camp WAV files directly on {@code AudioAttributes.USAGE_ALARM}.
 */
public final class CampNotificationHelper {

    public static final String CHANNEL_URGENT = "camp_timer_urgent";
    public static final String CHANNEL_REMINDER = "camp_timer_reminder";
    public static final String CHANNEL_RUNNING = "camp_timer_running_v2";
    private static final String LEGACY_CHANNEL_RUNNING = "camp_timer_running";
    public static final String CHANNEL_SILENT = "camp_timer_silent";

    public static final int ID_TIMEUP = 4101;
    public static final int ID_REMINDER = 4102;
    public static final int ID_PREWAKE_3MIN = 4103;
    public static final int ID_PREWAKE_END = 4104;
    public static final int ID_RUNNING = 4105;
    public static final int ID_TEST_PUSH = 4106;

    private static final int REQ_OPEN_URGENT = 4201;
    private static final int REQ_OPEN_REMINDER = 4202;
    private static final int REQ_OPEN_SILENT = 4203;
    private static final int REQ_OPEN_RUNNING = 4204;
    private static final int REQ_FULLSCREEN_ALARM = 4205;
    private static final int REQ_STOP_ACTION = 4210;
    private static final int REQ_DELETE_ALARM = 4211;

    private CampNotificationHelper() {}

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel urgent = new NotificationChannel(
                CHANNEL_URGENT,
                "倒數時間到鬧鐘",
                NotificationManager.IMPORTANCE_HIGH
        );
        urgent.setDescription("闖關倒數結束時的全螢幕與高優先通知");
        urgent.setSound(null, null);
        urgent.enableVibration(true);
        urgent.setVibrationPattern(new long[]{0, 500, 200, 500, 200, 500});
        urgent.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        urgent.setBypassDnd(true);
        nm.createNotificationChannel(urgent);

        NotificationChannel reminder = new NotificationChannel(
                CHANNEL_REMINDER,
                "剩餘三分鐘提醒",
                NotificationManager.IMPORTANCE_HIGH
        );
        reminder.setDescription("闖關倒數剩餘三分鐘的提醒通知");
        reminder.setSound(null, null);
        reminder.enableVibration(true);
        reminder.setVibrationPattern(new long[]{0, 200, 120, 200});
        reminder.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(reminder);

        // Delete legacy silent running channel so upgraded devices get the heads-up v2 channel.
        nm.deleteNotificationChannel(LEGACY_CHANNEL_RUNNING);

        NotificationChannel running = new NotificationChannel(
                CHANNEL_RUNNING,
                "計時開始與即時倒數",
                NotificationManager.IMPORTANCE_HIGH
        );
        running.setDescription("偵測到開始計時時的頂部橫幅提醒與常駐倒數計時列");
        AudioAttributes notifyAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        running.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), notifyAttrs);
        running.enableVibration(true);
        running.setVibrationPattern(new long[]{0, 140, 80, 140});
        running.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(running);

        NotificationChannel silent = new NotificationChannel(
                CHANNEL_SILENT,
                "背景喚醒預備",
                NotificationManager.IMPORTANCE_LOW
        );
        silent.setDescription("倒數結束前的靜音喚醒預備通知");
        silent.setSound(null, null);
        silent.enableVibration(false);
        silent.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(silent);
    }

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    public static boolean canUseFullScreenIntent(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm != null && nm.canUseFullScreenIntent();
        }
        return true;
    }

    public static boolean isIgnoringBatteryOptimizations(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        }
        return true;
    }

    public static Notification buildAlarmNotification(
            Context context,
            String title,
            String body,
            boolean urgent,
            boolean launchFullScreen
    ) {
        Context appContext = context.getApplicationContext();
        ensureChannels(appContext);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent stopIntent = new Intent(appContext, CampAlarmReceiver.class);
        stopIntent.setAction(CampAlarmReceiver.ACTION_STOP_ALARM);
        PendingIntent stopPendingIntent = PendingIntent.getBroadcast(appContext, REQ_STOP_ACTION, stopIntent, piFlags);

        Intent deleteIntent = new Intent(appContext, CampAlarmReceiver.class);
        deleteIntent.setAction(CampAlarmReceiver.ACTION_STOP_ALARM);
        PendingIntent deletePendingIntent = PendingIntent.getBroadcast(appContext, REQ_DELETE_ALARM, deleteIntent, piFlags);

        PendingIntent contentIntent;
        PendingIntent fullScreenIntent = null;
        if (urgent && launchFullScreen) {
            Intent alarmIntent = new Intent(appContext, CampAlarmActivity.class);
            alarmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            alarmIntent.putExtra(CampAlarmActivity.EXTRA_TITLE, title != null ? title : "換關時間到！");
            alarmIntent.putExtra(CampAlarmActivity.EXTRA_BODY, body != null ? body : "請各小隊進行換關");
            fullScreenIntent = PendingIntent.getActivity(appContext, REQ_FULLSCREEN_ALARM, alarmIntent, piFlags);
            contentIntent = fullScreenIntent;
        } else {
            Intent openIntent = new Intent(appContext, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (urgent) {
                openIntent.putExtra(MainActivity.EXTRA_FROM_ALARM, true);
            }
            contentIntent = PendingIntent.getActivity(
                    appContext,
                    urgent ? REQ_OPEN_URGENT : REQ_OPEN_REMINDER,
                    openIntent,
                    piFlags
            );
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
                appContext,
                urgent ? CHANNEL_URGENT : CHANNEL_REMINDER
        )
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title != null ? title : "CD CAMP")
                .setContentText(body != null ? body : "")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setContentIntent(contentIntent)
                .setDeleteIntent(deletePendingIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        if (urgent) {
            builder.setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setOngoing(true)
                    .setAutoCancel(false)
                    .addAction(0, "關閉鬧鐘", stopPendingIntent);
            if (fullScreenIntent != null) {
                builder.setFullScreenIntent(fullScreenIntent, true);
            }
        } else {
            builder.setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setAutoCancel(true)
                    .addAction(0, "停止提示音", stopPendingIntent);
        }

        return builder.build();
    }

    public static boolean showRunningCountdown(
            Context context,
            long localEndTimeMs,
            String title,
            String body,
            boolean alertOnce
    ) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        ensureChannels(appContext);

        if (!hasNotificationPermission(appContext)) {
            return false;
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent openIntent = new Intent(appContext, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPendingIntent = PendingIntent.getActivity(appContext, REQ_OPEN_RUNNING, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appContext, CHANNEL_RUNNING)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title != null ? title : "計時已開始")
                .setContentText(body != null ? body : "")
                .setContentIntent(openPendingIntent)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(alertOnce)
                .setShowWhen(true)
                .setWhen(localEndTimeMs)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            builder.setUsesChronometer(true)
                    .setChronometerCountDown(true);
        }

        try {
            NotificationManagerCompat.from(appContext).notify(ID_RUNNING, builder.build());
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    public static void cancelOngoingNotification(Context context) {
        if (context == null) return;
        NotificationManagerCompat.from(context.getApplicationContext()).cancel(ID_RUNNING);
    }

    public static boolean showTestPushNotification(
            Context context,
            String title,
            String body
    ) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        ensureChannels(appContext);

        if (!hasNotificationPermission(appContext)) {
            return false;
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent openIntent = new Intent(appContext, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPendingIntent = PendingIntent.getActivity(appContext, REQ_OPEN_RUNNING, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appContext, CHANNEL_RUNNING)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title != null && !title.isEmpty() ? title : "背景推播測試成功！")
                .setContentText(body != null ? body : "即使關掉 App 一段時間，手機也能準時喚醒通知與鬧鐘。")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setContentIntent(openPendingIntent)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        try {
            NotificationManagerCompat.from(appContext).notify(ID_TEST_PUSH, builder.build());
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    public static boolean show(
            Context context,
            String title,
            String body,
            boolean silent,
            boolean urgent,
            String tag
    ) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        ensureChannels(appContext);

        if (!hasNotificationPermission(appContext)) {
            return false;
        }

        if (!silent) {
            int notificationId = urgent ? ID_TIMEUP : ID_REMINDER;
            Notification notification = buildAlarmNotification(appContext, title, body, urgent, urgent);
            try {
                NotificationManagerCompat.from(appContext).notify(notificationId, notification);
                return true;
            } catch (SecurityException ignored) {
                return false;
            }
        }

        int notificationId = "pre-wake-end".equals(tag) ? ID_PREWAKE_END : ID_PREWAKE_3MIN;
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent openIntent = new Intent(appContext, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPendingIntent = PendingIntent.getActivity(appContext, REQ_OPEN_SILENT, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appContext, CHANNEL_SILENT)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title != null ? title : "CD CAMP")
                .setContentText(body != null ? body : "")
                .setContentIntent(openPendingIntent)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        try {
            NotificationManagerCompat.from(appContext).notify(notificationId, builder.build());
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    public static void cancelAlarmNotifications(Context context) {
        if (context == null) return;
        NotificationManagerCompat nm = NotificationManagerCompat.from(context.getApplicationContext());
        nm.cancel(ID_TIMEUP);
        nm.cancel(ID_REMINDER);
        nm.cancel(ID_PREWAKE_3MIN);
        nm.cancel(ID_PREWAKE_END);
    }
}
