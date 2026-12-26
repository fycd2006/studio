package tw.edu.ntut.cdcamp;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Synchronizes both Android status bar (including display cutout / punch-hole area)
 * and system navigation/gesture bar colors + icon contrast in real time with the
 * web app's theme-color coordinator (Light/Dark, modal scrim dimming, Login wall,
 * Timer Saver Mode). Works across Android 10–16 via edge-to-edge transparent bars
 * backed by the inset-padded activity root background.
 */
@CapacitorPlugin(name = "SystemChrome")
public class SystemChromePlugin extends Plugin {

    private static volatile Integer lastColor = null;
    private static volatile boolean lastDarkIcons = true;

    @PluginMethod
    public void setBars(PluginCall call) {
        String colorHex = call.getString("color", "#0B1012");
        boolean darkIcons = Boolean.TRUE.equals(call.getBoolean("darkIcons", false));

        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }

        final int parsedColor;
        try {
            parsedColor = Color.parseColor(colorHex);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid color hex: " + colorHex);
            return;
        }

        activity.runOnUiThread(() -> {
            applyBarColors(activity, parsedColor, darkIcons);
            call.resolve();
        });
    }

    public static void reapplyLastBarColors(Activity activity) {
        Integer color = lastColor;
        if (color != null && activity != null) {
            applyBarColors(activity, color, lastDarkIcons);
        }
    }

    @SuppressWarnings("deprecation")
    public static void applyBarColors(Activity activity, int color, boolean darkIcons) {
        lastColor = color;
        lastDarkIcons = darkIcons;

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
        decorView.setBackgroundColor(color);

        View contentView = activity.findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(color);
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
        controller.setAppearanceLightStatusBars(darkIcons);
        controller.setAppearanceLightNavigationBars(darkIcons);
    }
}
