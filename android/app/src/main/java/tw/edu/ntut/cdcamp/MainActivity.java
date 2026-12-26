package tw.edu.ntut.cdcamp;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_FROM_ALARM = "tw.edu.ntut.cdcamp.EXTRA_FROM_ALARM";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SystemChromePlugin.class);
        super.onCreate(savedInstanceState);

        CampNotificationHelper.ensureChannels(this);
        applyAlarmLockScreenFlags(getIntent());

        // Apply matching Light/Dark system bars immediately on cold start (zero flash)
        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isNight = nightMask == Configuration.UI_MODE_NIGHT_YES;
        int initialColor = Color.parseColor(isNight ? "#0B1012" : "#F7F4F0");
        SystemChromePlugin.applyBarColors(this, initialColor, !isNight);

        // Pad the activity content root with systemBars + displayCutout + IME insets so:
        // 1. Top status bar / camera cutout & bottom gesture bar show the live synced color
        //    (no black notch letterboxing on Android 10–16).
        // 2. WebView content never hides behind status bar, cutout, gesture bar, or soft keyboard.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                view.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        // Lock outer WebView page zoom so only dedicated inner containers (tables/canvas) zoom
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setBackgroundColor(initialColor);
            WebSettings settings = webView.getSettings();
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyAlarmLockScreenFlags(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        SystemChromePlugin.reapplyLastBarColors(this);
    }

    @Override
    public void onPause() {
        clearAlarmLockScreenFlags();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            SystemChromePlugin.reapplyLastBarColors(this);
        }
    }

    @SuppressWarnings("deprecation")
    private void applyAlarmLockScreenFlags(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_FROM_ALARM, false)) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            Window window = getWindow();
            if (window != null) {
                window.addFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                );
            }
        }
        intent.removeExtra(EXTRA_FROM_ALARM);
    }

    @SuppressWarnings("deprecation")
    private void clearAlarmLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        } else {
            Window window = getWindow();
            if (window != null) {
                window.clearFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                );
            }
        }
    }
}
