package tw.edu.ntut.cdcamp;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Synchronizes both Android status bar (including display cutout / punch-hole area)
 * and system navigation/gesture bar colors + icon contrast in real time with the
 * web app's theme-color coordinator, and bridges native timer notifications,
 * exact AlarmManager wake-ups, and unified USAGE_ALARM audio playback.
 */
@CapacitorPlugin(
        name = "SystemChrome",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS }
                )
        }
)
public class SystemChromePlugin extends Plugin {

    private static volatile Integer lastTopColor = null;
    private static volatile boolean lastTopDarkIcons = true;
    private static volatile Integer lastBottomColor = null;
    private static volatile boolean lastBottomDarkIcons = true;

    private static final int DEFAULT_ALARM_DURATION_SECONDS = 5;

    private static final class SplitBarDrawable extends Drawable {
        private final Paint paint = new Paint();
        private final int topColor;
        private final int bottomColor;

        SplitBarDrawable(int topColor, int bottomColor) {
            this.topColor = topColor;
            this.bottomColor = bottomColor;
        }

        @Override
        public void draw(@NonNull Canvas canvas) {
            Rect bounds = getBounds();
            int midY = bounds.top + (bounds.height() / 2);
            paint.setColor(topColor);
            canvas.drawRect(bounds.left, bounds.top, bounds.right, midY, paint);
            paint.setColor(bottomColor);
            canvas.drawRect(bounds.left, midY, bounds.right, bounds.bottom, paint);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(@Nullable ColorFilter colorFilter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }

    @PluginMethod
    public void setBars(PluginCall call) {
        String colorHex = call.getString("color", "#0B1012");
        boolean darkIcons = Boolean.TRUE.equals(call.getBoolean("darkIcons", false));
        String bottomColorHex = call.getString("bottomColor", colorHex);
        boolean bottomDarkIcons = Boolean.TRUE.equals(call.getBoolean("bottomDarkIcons", darkIcons));

        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }

        final int parsedTop;
        final int parsedBottom;
        try {
            parsedTop = Color.parseColor(colorHex);
            parsedBottom = Color.parseColor(bottomColorHex);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid color hex: " + colorHex + " / " + bottomColorHex);
            return;
        }

        activity.runOnUiThread(() -> {
            applyBarColors(activity, parsedTop, darkIcons, parsedBottom, bottomDarkIcons);
            call.resolve();
        });
    }

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            if (window != null) {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void playAlarm(PluginCall call) {
        String pattern = call.getString("pattern", "timeup");
        int rawDuration = call.getInt("durationSeconds", DEFAULT_ALARM_DURATION_SECONDS);
        long roundKey = getLongArg(call, "roundKey", 0L);

        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("played", false);
            call.resolve(res);
            return;
        }

        boolean isReminder = "reminder".equals(pattern);
        CampAlarmReceiver.cancelAlarm(context, isReminder ? CampAlarmReceiver.REQ_REMINDER : CampAlarmReceiver.REQ_TIMEUP);

        CampAlarmEngine engine = CampAlarmEngine.getInstance();
        if (roundKey > 0 && engine.hasSoundFired(context, roundKey, pattern)) {
            JSObject res = new JSObject();
            res.put("played", false);
            res.put("alreadyFired", true);
            call.resolve(res);
            return;
        }

        boolean played = engine.play(context, pattern, rawDuration, roundKey, false, false);
        JSObject res = new JSObject();
        res.put("played", played);
        call.resolve(res);
    }

    @PluginMethod
    public void stopAlarm(PluginCall call) {
        CampAlarmEngine.getInstance().stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getNotificationPermissionStatus(PluginCall call) {
        Context context = getContext();
        call.resolve(buildPermissionStatus(context));
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve(buildPermissionStatus(null));
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && !CampNotificationHelper.hasNotificationPermission(context)) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
            return;
        }
        call.resolve(buildPermissionStatus(context));
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        call.resolve(buildPermissionStatus(getContext()));
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("shown", false);
            call.resolve(res);
            return;
        }

        String title = call.getString("title", "CD CAMP");
        String body = call.getString("body", "");
        boolean silent = Boolean.TRUE.equals(call.getBoolean("silent", false));
        boolean urgent = Boolean.TRUE.equals(call.getBoolean("urgent", false));
        String tag = call.getString("tag", urgent ? "timer-end" : "timer-warning");
        long roundKey = getLongArg(call, "roundKey", 0L);
        String pattern = call.getString("pattern", null);

        CampAlarmEngine engine = CampAlarmEngine.getInstance();
        if (roundKey > 0 && pattern != null) {
            if (engine.hasNotified(context, roundKey, pattern)) {
                JSObject res = new JSObject();
                res.put("shown", false);
                call.resolve(res);
                return;
            }
            engine.markNotified(context, roundKey, pattern);
        }

        boolean shown = CampNotificationHelper.show(context, title, body, silent, urgent, tag);
        JSObject res = new JSObject();
        res.put("shown", shown);
        call.resolve(res);
    }

    @PluginMethod
    public void scheduleTimerAlarms(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("scheduled", false);
            res.put("exact", false);
            call.resolve(res);
            return;
        }

        long roundKey = getLongArg(call, "roundKey", 0L);
        long reminderAtMs = getLongArg(call, "reminderAtMs", 0L);
        long timeupAtMs = getLongArg(call, "timeupAtMs", 0L);
        int alarmDurationSeconds = call.getInt("alarmDurationSeconds", DEFAULT_ALARM_DURATION_SECONDS);
        boolean playSound = Boolean.TRUE.equals(call.getBoolean("playSound", false));
        String reminderTitle = call.getString("reminderTitle", "剩餘 3 分鐘");
        String reminderBody = call.getString("reminderBody", "");
        String timeupTitle = call.getString("timeupTitle", "換關時間到！");
        String timeupBody = call.getString("timeupBody", "");

        CampAlarmReceiver.cancelAllAlarms(context);

        long now = System.currentTimeMillis();
        boolean scheduled = false;
        boolean exact = CampAlarmReceiver.canScheduleExactAlarms(context);

        if (reminderAtMs > now + 500L) {
            exact = CampAlarmReceiver.scheduleAlarm(
                    context,
                    CampAlarmReceiver.REQ_REMINDER,
                    reminderAtMs,
                    roundKey,
                    "reminder",
                    alarmDurationSeconds,
                    playSound,
                    reminderTitle,
                    reminderBody
            ) && exact;
            scheduled = true;
        }

        if (timeupAtMs > now + 500L) {
            exact = CampAlarmReceiver.scheduleAlarm(
                    context,
                    CampAlarmReceiver.REQ_TIMEUP,
                    timeupAtMs,
                    roundKey,
                    "timeup",
                    alarmDurationSeconds,
                    playSound,
                    timeupTitle,
                    timeupBody
            ) && exact;
            scheduled = true;
        }

        JSObject res = new JSObject();
        res.put("scheduled", scheduled);
        res.put("exact", exact);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelTimerAlarms(PluginCall call) {
        CampAlarmReceiver.cancelAllAlarms(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openAlarmSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        String target = call.getString("target", "notifications");
        activity.runOnUiThread(() -> {
            Intent intent;
            if ("exact".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
            }
            try {
                activity.startActivity(intent);
            } catch (RuntimeException ignored) {
                // Fallback to app details page
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    fallback.setData(Uri.parse("package:" + activity.getPackageName()));
                    activity.startActivity(fallback);
                } catch (RuntimeException ignoredAgain) {}
            }
            call.resolve();
        });
    }

    private static JSObject buildPermissionStatus(@Nullable Context context) {
        JSObject res = new JSObject();
        if (context == null) {
            res.put("granted", false);
            res.put("exactAlarmGranted", false);
            res.put("fullScreenGranted", false);
            return res;
        }
        res.put("granted", CampNotificationHelper.hasNotificationPermission(context));
        res.put("exactAlarmGranted", CampAlarmReceiver.canScheduleExactAlarms(context));
        res.put("fullScreenGranted", CampNotificationHelper.canUseFullScreenIntent(context));
        return res;
    }

    private static long getLongArg(PluginCall call, String key, long fallback) {
        Object value = call.getData().opt(key);
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        if (value instanceof String) {
            try {
                return Long.parseLong((String) value);
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    public static void reapplyLastBarColors(Activity activity) {
        Integer top = lastTopColor;
        Integer bottom = lastBottomColor;
        if (top != null && activity != null) {
            applyBarColors(activity, top, lastTopDarkIcons, bottom != null ? bottom : top, lastBottomDarkIcons);
        }
    }

    public static void applyBarColors(Activity activity, int color, boolean darkIcons) {
        applyBarColors(activity, color, darkIcons, color, darkIcons);
    }

    @SuppressWarnings("deprecation")
    public static void applyBarColors(
            Activity activity,
            int topColor,
            boolean topDarkIcons,
            int bottomColor,
            boolean bottomDarkIcons
    ) {
        lastTopColor = topColor;
        lastTopDarkIcons = topDarkIcons;
        lastBottomColor = bottomColor;
        lastBottomDarkIcons = bottomDarkIcons;

        Window window = activity.getWindow();
        if (window == null) return;

        // Draw behind status bar, cutout, and gesture bar so our root background
        // seamlessly paints all system bar areas on every Android version (API 23–36).
        WindowCompat.setDecorFitsSystemWindows(window, false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(topColor);

        View contentView = activity.findViewById(android.R.id.content);
        if (contentView != null) {
            if (topColor == bottomColor) {
                contentView.setBackgroundColor(topColor);
            } else {
                contentView.setBackground(new SplitBarDrawable(topColor, bottomColor));
            }
        }

        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);

        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, decorView);
        controller.setAppearanceLightStatusBars(topDarkIcons);
        controller.setAppearanceLightNavigationBars(bottomDarkIcons);
    }
}
