package tw.edu.ntut.cdcamp;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.lang.ref.WeakReference;

/**
 * Native lock-screen full-screen alarm Activity launched via FullScreenIntent
 * when the timer reaches 00:00 while the device is locked or backgrounded.
 */
public class CampAlarmActivity extends AppCompatActivity {

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";

    private static final int COLOR_BG = Color.parseColor("#120909");
    private static final int COLOR_BADGE_BG = Color.parseColor("#3B1414");
    private static final int COLOR_ACCENT = Color.parseColor("#FFB4AB");
    private static final int COLOR_ON_ACCENT = Color.parseColor("#560C0C");
    private static final int COLOR_TITLE = Color.parseColor("#FFF5F3");
    private static final int COLOR_BODY = Color.parseColor("#E3C2BE");
    private static final int COLOR_SECONDARY_BG = Color.parseColor("#2A1818");

    private static WeakReference<CampAlarmActivity> activeInstance = null;

    public static void dismissIfActive() {
        CampAlarmActivity activity = activeInstance != null ? activeInstance.get() : null;
        if (activity != null && !activity.isFinishing()) {
            activity.runOnUiThread(() -> {
                if (!activity.isFinishing()) {
                    activity.finish();
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);

        configureLockScreenWindow();

        String title = getIntent() != null ? getIntent().getStringExtra(EXTRA_TITLE) : null;
        String body = getIntent() != null ? getIntent().getStringExtra(EXTRA_BODY) : null;
        if (title == null || title.trim().isEmpty()) title = "換關時間到！";
        if (body == null || body.trim().isEmpty()) body = "請各小隊進行換關";

        setContentView(buildContentView(title, body));
    }

    @SuppressWarnings("deprecation")
    private void configureLockScreenWindow() {
        Window window = getWindow();
        if (window == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            window.addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(COLOR_BG);
        window.setNavigationBarColor(COLOR_BG);
        window.getDecorView().setBackgroundColor(COLOR_BG);

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);
    }

    private View buildContentView(String title, String body) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(COLOR_BG);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        final int padH = dp(24);
        final int padV = dp(28);
        root.setPadding(padH, padV, padH, padV);

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            view.setPadding(
                    padH + bars.left,
                    padV + bars.top,
                    padH + bars.right,
                    padV + bars.bottom
            );
            return WindowInsetsCompat.CONSUMED;
        });

        // Top badge
        TextView badge = new TextView(this);
        badge.setText("同步計時器 · 時間到");
        badge.setTextColor(COLOR_ACCENT);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setPadding(dp(16), dp(8), dp(16), dp(8));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(COLOR_BADGE_BG);
        badgeBg.setCornerRadius(dp(999));
        badge.setBackground(badgeBg);
        root.addView(badge, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        // Flexible spacer top
        View topSpacer = new View(this);
        root.addView(topSpacer, new LinearLayout.LayoutParams(0, 0, 1f));

        // Giant 00:00 readout
        TextView digits = new TextView(this);
        digits.setText("00:00");
        digits.setTextColor(COLOR_ACCENT);
        digits.setTextSize(TypedValue.COMPLEX_UNIT_SP, 84);
        digits.setTypeface(Typeface.DEFAULT_BOLD);
        digits.setFontFeatureSettings("tnum");
        digits.setGravity(Gravity.CENTER);
        root.addView(digits);

        TextView titleView = new TextView(this);
        titleView.setText(title);
        titleView.setTextColor(COLOR_TITLE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(12);
        root.addView(titleView, titleLp);

        TextView bodyView = new TextView(this);
        bodyView.setText(body);
        bodyView.setTextColor(COLOR_BODY);
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        bodyView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dp(8);
        root.addView(bodyView, bodyLp);

        // Flexible spacer bottom
        View bottomSpacer = new View(this);
        root.addView(bottomSpacer, new LinearLayout.LayoutParams(0, 0, 1f));

        // Primary dismiss button (>= 64dp)
        Button stopBtn = createPillButton("關閉鬧鐘", COLOR_ACCENT, COLOR_ON_ACCENT, true);
        stopBtn.setOnClickListener(v -> stopAlarmAndClose());
        LinearLayout.LayoutParams stopLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(64)
        );
        root.addView(stopBtn, stopLp);

        // Secondary button: stop & open app
        Button openAppBtn = createPillButton("停止並開啟工作台", COLOR_SECONDARY_BG, COLOR_TITLE, false);
        openAppBtn.setOnClickListener(v -> stopAlarmAndOpenApp());
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(52)
        );
        openLp.topMargin = dp(12);
        root.addView(openAppBtn, openLp);

        return root;
    }

    private Button createPillButton(String label, int bgColor, int textColor, boolean bold) {
        Button btn = new Button(this);
        btn.setAllCaps(false);
        btn.setText(label);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, bold ? 18 : 15);
        btn.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(999));
        btn.setBackground(bg);
        btn.setStateListAnimator(null);
        return btn;
    }

    private void stopAlarmAndClose() {
        CampAlarmService.stop(this);
        finish();
    }

    private void stopAlarmAndOpenApp() {
        CampAlarmService.stop(this);
        Runnable openMain = () -> {
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            finish();
        };

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) {
                km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                    @Override
                    public void onDismissSucceeded() {
                        openMain.run();
                    }

                    @Override
                    public void onDismissCancelled() {
                        finish();
                    }

                    @Override
                    public void onDismissError() {
                        finish();
                    }
                });
                return;
            }
        }
        openMain.run();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            stopAlarmAndClose();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (activeInstance != null && activeInstance.get() == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }
}
