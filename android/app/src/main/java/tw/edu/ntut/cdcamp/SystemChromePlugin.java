package tw.edu.ntut.cdcamp;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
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

    private static volatile Integer lastTopColor = null;
    private static volatile boolean lastTopDarkIcons = true;
    private static volatile Integer lastBottomColor = null;
    private static volatile boolean lastBottomDarkIcons = true;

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
        boolean bottomDarkIcons = call.getBoolean("bottomDarkIcons", darkIcons);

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
