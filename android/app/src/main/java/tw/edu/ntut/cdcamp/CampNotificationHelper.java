package tw.edu.ntut.cdcamp;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/**
 * Manages native Android notification channels and posts high-priority timer alerts
 * (including lock-screen full-screen intent and "關閉鬧鐘" stop action).
 *
 * Channel sounds are intentionally disabled (null) because {@link CampAlarmEngine}
 * plays the unified camp WAV files directly on {@code AudioAttributes.USAGE_ALARM}.
 */
public final class CampNotificationHelper {

    public static final String CHANNEL_URGENT = "camp_timer_urgent";
    public static final String CHANNEL_REMINDER = "camp_timer_reminder";
    public static final String CHANNEL_SILENT = "camp_timer_silent";

    public static final int ID_TIMEUP = 4101;
    public static final int ID_REMINDER = 4102;
    public static final int ID_PREWAKE_3MIN = 4103;
    public static final int ID_PREWAKE_END = 4104;

    private static final int REQ_OPEN_URGENT = 4201;
    private static final int REQ_OPEN_REMINDER = 4202;
    private static final int REQ_OPEN_SILENT = 4203;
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

        final String channelId;
        final int notificationId;
        final int openReqCode;
        if (silent) {
            channelId = CHANNEL_SILENT;
            notificationId = "pre-wake-end".equals(tag) ? ID_PREWAKE_END : ID_PREWAKE_3MIN;
            openReqCode = REQ_OPEN_SILENT;
        } else if (urgent) {
            channelId = CHANNEL_URGENT;
            notificationId = ID_TIMEUP;
            openReqCode = REQ_OPEN_URGENT;
        } else {
            channelId = CHANNEL_REMINDER;
            notificationId = ID_REMINDER;
            openReqCode = REQ_OPEN_REMINDER;
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent openIntent = new Intent(appContext, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (urgent) {
            openIntent.putExtra(MainActivity.EXTRA_FROM_ALARM, true);
        }
        PendingIntent openPendingIntent = PendingIntent.getActivity(appContext, openReqCode, openIntent, piFlags);

        Intent stopIntent = new Intent(appContext, CampAlarmReceiver.class);
        stopIntent.setAction(CampAlarmReceiver.ACTION_STOP_ALARM);
        PendingIntent stopPendingIntent = PendingIntent.getBroadcast(appContext, REQ_STOP_ACTION, stopIntent, piFlags);

        Intent deleteIntent = new Intent(appContext, CampAlarmReceiver.class);
        deleteIntent.setAction(CampAlarmReceiver.ACTION_STOP_ALARM);
        PendingIntent deletePendingIntent = PendingIntent.getBroadcast(appContext, REQ_DELETE_ALARM, deleteIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appContext, channelId)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title != null ? title : "CD CAMP")
                .setContentText(body != null ? body : "")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setContentIntent(openPendingIntent)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        if (silent) {
            builder.setPriority(NotificationCompat.PRIORITY_LOW)
                    .setSilent(true)
                    .setOnlyAlertOnce(true);
        } else if (urgent) {
            builder.setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setOngoing(false)
                    .setFullScreenIntent(openPendingIntent, true)
                    .setDeleteIntent(deletePendingIntent)
                    .addAction(0, "關閉鬧鐘", stopPendingIntent);
        } else {
            builder.setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setDeleteIntent(deletePendingIntent)
                    .addAction(0, "停止提示音", stopPendingIntent);
        }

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
