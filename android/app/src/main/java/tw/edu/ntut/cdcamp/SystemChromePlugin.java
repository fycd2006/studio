package tw.edu.ntut.cdcamp;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Synchronizes both Android status bar and system navigation/gesture bar colors
 * and icon contrast in real time with the web app's theme-color coordinator
 * (Light/Dark, modal scrim dimming, Login wall, Timer Saver Mode).
 */
@CapacitorPlugin(name = "SystemChrome")
public class SystemChromePlugin extends Plugin {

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

    @SuppressWarnings("deprecation")
    public static void applyBarColors(Activity activity, int color, boolean darkIcons) {
        Window window = activity.getWindow();
        if (window == null) return;

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(color);

        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);

        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, decorView);
        controller.setAppearanceLightStatusBars(darkIcons);
        controller.setAppearanceLightNavigationBars(darkIcons);
    }
}
