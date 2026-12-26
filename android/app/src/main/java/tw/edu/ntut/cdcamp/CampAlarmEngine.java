package tw.edu.ntut.cdcamp;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.SoundPool;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Process-wide alarm playback engine shared by the foreground Capacitor plugin
 * ({@link SystemChromePlugin}) and the background {@link CampAlarmReceiver}.
 *
 * Uses Android's {@link AudioAttributes#USAGE_ALARM} stream so the unified camp
 * sound bypasses media volume mute, coordinates audio focus, wake locks, and
 * vibration, and deduplicates playback per timer round via SharedPreferences.
 */
public final class CampAlarmEngine {

    private static final CampAlarmEngine INSTANCE = new CampAlarmEngine();

    private static final String PREFS_NAME = "camp_native_alarm_state";
    private static final String KEY_ROUND_KEY = "fired_round_key";
    private static final String KEY_FIRED_SOUNDS = "fired_sound_patterns";
    private static final String KEY_FIRED_NOTIFIES = "fired_notify_patterns";

    private static final int[] REMINDER_OFFSETS_MS = new int[]{0, 300, 1000, 1300};
    private static final int[] TIMEUP_GROUP_OFFSETS_MS = new int[]{0, 165, 330, 495};
    private static final int TIMEUP_GROUP_STRIDE_MS = 880;
    private static final int DEFAULT_ALARM_DURATION_SECONDS = 5;

    private static final long[] TIMEUP_VIBRATION_MS = new long[]{0, 500, 200, 500, 200, 500};
    private static final long[] REMINDER_VIBRATION_MS = new long[]{0, 200, 120, 200};

    private static final long SCREEN_WAKE_TIMEOUT_MS = 6_000L;
    private static final long CPU_WAKE_SAFETY_PADDING_MS = 3_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Integer> activeStreamIds = new ArrayList<>();
    private final Set<Integer> loadedSoundIds = new HashSet<>();

    private SoundPool soundPool;
    private int beepSoundId = 0;
    private int urgentSoundId = 0;
    private int pendingSoundId = 0;
    private Runnable pendingPlayback;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock cpuWakeLock;
    private PowerManager.WakeLock screenWakeLock;
    private int sequenceId = 0;

    private CampAlarmEngine() {}

    public static CampAlarmEngine getInstance() {
        return INSTANCE;
    }

    public static int clampDurationSeconds(int rawSeconds) {
        if (rawSeconds <= 0) return DEFAULT_ALARM_DURATION_SECONDS;
        return Math.max(1, Math.min(60, rawSeconds));
    }

    public static int[] buildScheduleOffsets(boolean isReminder, int durationSeconds) {
        if (isReminder) {
            return REMINDER_OFFSETS_MS;
        }
        int clamped = clampDurationSeconds(durationSeconds);
        int limitMs = clamped * 1000;
        int groupSpanMs = TIMEUP_GROUP_OFFSETS_MS[TIMEUP_GROUP_OFFSETS_MS.length - 1];
        List<Integer> offsets = new ArrayList<>();
        for (int base = 0; base == 0 || base + groupSpanMs < limitMs; base += TIMEUP_GROUP_STRIDE_MS) {
            for (int rel : TIMEUP_GROUP_OFFSETS_MS) {
                offsets.add(base + rel);
            }
        }
        int[] result = new int[offsets.size()];
        for (int i = 0; i < offsets.size(); i++) {
            result[i] = offsets.get(i);
        }
        return result;
    }

    public synchronized boolean hasSoundFired(Context context, long roundKey, String pattern) {
        if (roundKey <= 0 || pattern == null) return false;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getLong(KEY_ROUND_KEY, -1L) != roundKey) return false;
        Set<String> fired = prefs.getStringSet(KEY_FIRED_SOUNDS, null);
        return fired != null && fired.contains(pattern);
    }

    public synchronized void markSoundFired(Context context, long roundKey, String pattern) {
        if (roundKey <= 0 || pattern == null) return;
        markPattern(context, roundKey, KEY_FIRED_SOUNDS, pattern);
    }

    public synchronized boolean hasNotified(Context context, long roundKey, String pattern) {
        if (roundKey <= 0 || pattern == null) return false;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getLong(KEY_ROUND_KEY, -1L) != roundKey) return false;
        Set<String> fired = prefs.getStringSet(KEY_FIRED_NOTIFIES, null);
        return fired != null && fired.contains(pattern);
    }

    public synchronized void markNotified(Context context, long roundKey, String pattern) {
        if (roundKey <= 0 || pattern == null) return;
        markPattern(context, roundKey, KEY_FIRED_NOTIFIES, pattern);
    }

    private void markPattern(Context context, long roundKey, String setKey, String pattern) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long storedRound = prefs.getLong(KEY_ROUND_KEY, -1L);
        SharedPreferences.Editor editor = prefs.edit();
        if (storedRound != roundKey) {
            editor.putLong(KEY_ROUND_KEY, roundKey);
            Set<String> fresh = new HashSet<>();
            fresh.add(pattern);
            editor.putStringSet(setKey, fresh);
            String otherKey = KEY_FIRED_SOUNDS.equals(setKey) ? KEY_FIRED_NOTIFIES : KEY_FIRED_SOUNDS;
            editor.putStringSet(otherKey, new HashSet<>());
        } else {
            Set<String> existing = prefs.getStringSet(setKey, null);
            Set<String> updated = existing != null ? new HashSet<>(existing) : new HashSet<>();
            updated.add(pattern);
            editor.putStringSet(setKey, updated);
        }
        editor.apply();
    }

    public void wakeScreenBriefly(Context context, long timeoutMs) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        handler.post(() -> acquireScreenWakeLock(appContext, Math.max(1_000L, Math.min(10_000L, timeoutMs))));
    }

    public boolean play(
            Context context,
            String pattern,
            int rawDurationSeconds,
            long roundKey,
            boolean wakeScreen,
            boolean vibrate
    ) {
        if (context == null) return false;
        final Context appContext = context.getApplicationContext();
        final boolean isReminder = "reminder".equals(pattern);
        final int durationSeconds = clampDurationSeconds(rawDurationSeconds);
        final int[] offsets = buildScheduleOffsets(isReminder, durationSeconds);
        int maxDelay = 0;
        for (int delay : offsets) {
            if (delay > maxDelay) maxDelay = delay;
        }
        final int cleanupDelayMs = isReminder
                ? maxDelay + 500
                : Math.max(durationSeconds * 1000, maxDelay + 300);

        if (wakeScreen) {
            acquireScreenWakeLock(appContext, SCREEN_WAKE_TIMEOUT_MS);
        }
        acquireCpuWakeLock(appContext, cleanupDelayMs + CPU_WAKE_SAFETY_PADDING_MS);

        handler.post(() -> {
            ensureAlarmSoundPool(appContext);
            cancelInternal(appContext, false);

            final int soundId = isReminder ? beepSoundId : urgentSoundId;
            if (soundId == 0) {
                releaseWakeLocks();
                return;
            }

            if (roundKey > 0) {
                markSoundFired(appContext, roundKey, isReminder ? "reminder" : "timeup");
            }

            if (vibrate) {
                triggerVibration(appContext, isReminder ? REMINDER_VIBRATION_MS : TIMEUP_VIBRATION_MS);
            }

            final int runId = ++sequenceId;
            final Runnable startPlayback = () -> {
                if (runId != sequenceId || soundPool == null) return;
                requestAlarmAudioFocus(appContext);
                for (int delay : offsets) {
                    handler.postDelayed(() -> {
                        if (runId != sequenceId || soundPool == null) return;
                        int streamId = soundPool.play(soundId, 1.0f, 1.0f, 1, 0, 1.0f);
                        if (streamId != 0) {
                            activeStreamIds.add(streamId);
                        }
                    }, delay);
                }
                handler.postDelayed(() -> {
                    if (runId == sequenceId) {
                        abandonAlarmAudioFocus();
                        activeStreamIds.clear();
                        releaseWakeLocks();
                    }
                }, cleanupDelayMs);
            };

            if (loadedSoundIds.contains(soundId)) {
                startPlayback.run();
            } else {
                pendingSoundId = soundId;
                pendingPlayback = startPlayback;
            }
        });

        return true;
    }

    public void stop(Context context) {
        final Context appContext = context != null ? context.getApplicationContext() : null;
        handler.post(() -> {
            cancelInternal(appContext, true);
            releaseWakeLocks();
            if (appContext != null) {
                CampNotificationHelper.cancelAlarmNotifications(appContext);
            }
        });
    }

    private void ensureAlarmSoundPool(Context appContext) {
        if (soundPool != null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        soundPool = new SoundPool.Builder()
                .setMaxStreams(4)
                .setAudioAttributes(attrs)
                .build();
        soundPool.setOnLoadCompleteListener((pool, sampleId, status) -> {
            if (status != 0) return;
            handler.post(() -> {
                loadedSoundIds.add(sampleId);
                if (pendingSoundId == sampleId && pendingPlayback != null) {
                    Runnable run = pendingPlayback;
                    pendingSoundId = 0;
                    pendingPlayback = null;
                    run.run();
                }
            });
        });
        beepSoundId = soundPool.load(appContext, R.raw.beep, 1);
        urgentSoundId = soundPool.load(appContext, R.raw.alarm_urgent, 1);
    }

    private void cancelInternal(Context appContext, boolean cancelVibration) {
        sequenceId++;
        handler.removeCallbacksAndMessages(null);
        pendingSoundId = 0;
        pendingPlayback = null;
        if (soundPool != null) {
            for (int streamId : activeStreamIds) {
                soundPool.stop(streamId);
            }
        }
        activeStreamIds.clear();
        if (cancelVibration && appContext != null) {
            cancelVibration(appContext);
        }
        abandonAlarmAudioFocus();
    }

    @SuppressWarnings("deprecation")
    private void requestAlarmAudioFocus(Context appContext) {
        if (audioManager == null) {
            audioManager = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
        }
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChange -> {})
                        .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            audioManager.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonAlarmAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            audioManager.abandonAudioFocus(null);
        }
    }

    private void acquireCpuWakeLock(Context appContext, long timeoutMs) {
        PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        if (cpuWakeLock == null) {
            cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cdcamp:alarmCpu");
            cpuWakeLock.setReferenceCounted(false);
        }
        try {
            cpuWakeLock.acquire(timeoutMs);
        } catch (RuntimeException ignored) {
            // Best effort if restricted by OEM power policy
        }
    }

    @SuppressWarnings("deprecation")
    private void acquireScreenWakeLock(Context appContext, long timeoutMs) {
        PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        if (screenWakeLock == null) {
            screenWakeLock = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                            | PowerManager.ACQUIRE_CAUSES_WAKEUP
                            | PowerManager.ON_AFTER_RELEASE,
                    "cdcamp:alarmScreen"
            );
            screenWakeLock.setReferenceCounted(false);
        }
        try {
            screenWakeLock.acquire(timeoutMs);
        } catch (RuntimeException ignored) {
            // Best effort
        }
    }

    private void releaseWakeLocks() {
        if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
            try {
                cpuWakeLock.release();
            } catch (RuntimeException ignored) {}
        }
        if (screenWakeLock != null && screenWakeLock.isHeld()) {
            try {
                screenWakeLock.release();
            } catch (RuntimeException ignored) {}
        }
    }

    @SuppressWarnings("deprecation")
    private void triggerVibration(Context appContext, long[] timings) {
        Vibrator vibrator = getVibrator(appContext);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                vibrator.vibrate(VibrationEffect.createWaveform(timings, -1), attrs);
            } else {
                vibrator.vibrate(timings, -1);
            }
        } catch (RuntimeException ignored) {}
    }

    private void cancelVibration(Context appContext) {
        Vibrator vibrator = getVibrator(appContext);
        if (vibrator == null) return;
        try {
            vibrator.cancel();
        } catch (RuntimeException ignored) {}
    }

    @SuppressWarnings("deprecation")
    private Vibrator getVibrator(Context appContext) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) appContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) appContext.getSystemService(Context.VIBRATOR_SERVICE);
    }
}
