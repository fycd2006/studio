package tw.edu.ntut.cdcamp;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SystemChromePlugin.class);
        super.onCreate(savedInstanceState);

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
    public void onResume() {
        super.onResume();
        SystemChromePlugin.reapplyLastBarColors(this);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            SystemChromePlugin.reapplyLastBarColors(this);
        }
    }
}
