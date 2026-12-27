package tw.edu.ntut.cdcamp;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Process-wide alarm playback engine shared by {@link CampAlarmService},
 * {@link SystemChromePlugin}, {@link CampAlarmReceiver}, and {@link CampAlarmActivity}.
 *
 * Pre-stitches the entire alarm schedule into a single continuous 16-bit PCM buffer
 * and streams it via {@link AudioTrack} on a dedicated high-priority thread using
 * {@link AudioAttributes#USAGE_ALARM}. This guarantees the full configured duration
 * (3/5/10/15/30/60s) plays smoothly without SoundPool clipping or Handler throttling.
 */
public final class CampAlarmEngine {

    public interface AlarmStateListener {
        void onStateChanged(boolean isRinging, long remainingMs, String pattern);
    }

    private static final CampAlarmEngine INSTANCE = new CampAlarmEngine();

    private static final String PREFS_NAME = "camp_native_alarm_state";
    private static final String KEY_ROUND_KEY = "fired_round_key";
    private static final String KEY_FIRED_SOUNDS = "fired_sound_patterns";
    private static final String KEY_FIRED_NOTIFIES = "fired_notify_patterns";
    private static final String KEY_SOUND_ENABLED = "alarm_sound_enabled";
    private static final String KEY_LAST_RUNNING_ROUND = "last_running_round_key";
    private static final String KEY_FCM_TOKEN = "fcm_token";
    private static final String KEY_TOPIC_SUBSCRIBED = "fcm_topic_subscribed";
    private static final String KEY_CUSTOM_REMINDER_VERSION = "custom_reminder_version";
    private static final String CUSTOM_REMINDER_FILE = "custom_reminder.wav";
    private static final int MAX_CUSTOM_REMINDER_BYTES = 350_000;
    private static final String KEY_CUSTOM_TIMEUP_COUNT = "custom_timeup_count";
    private static final String KEY_CUSTOM_TIMEUP_VERSION = "custom_timeup_version";
    private static final String CUSTOM_TIMEUP_PREFIX = "custom_timeup_";
    private static final int MAX_CUSTOM_TIMEUP_TRACKS = 8;
    private static final int MAX_PREVIEW_WAV_BYTES = 3_000_000;
    private static final int LOOP_FADE_OUT_MS = 250;

    private static final int[] REMINDER_OFFSETS_MS = new int[]{0, 300, 1000, 1300};
    private static final int[] TIMEUP_GROUP_OFFSETS_MS = new int[]{0, 165, 330, 495};
    private static final int TIMEUP_GROUP_STRIDE_MS = 880;
    private static final int DEFAULT_ALARM_DURATION_SECONDS = 5;
    private static final int TAIL_PADDING_MS = 250;
    private static final int WRITE_CHUNK_BYTES = 4096;

    private static final long[] TIMEUP_VIBRATION_MS = new long[]{0, 500, 250, 500, 250};
    private static final long[] REMINDER_VIBRATION_MS = new long[]{0, 200, 120, 200};

    private static final long SCREEN_WAKE_TIMEOUT_MS = 8_000L;
    private static final long CPU_WAKE_SAFETY_PADDING_MS = 5_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object playbackLock = new Object();

    private volatile boolean ringingNow = false;
    private volatile long ringingUntilMs = 0L;
    private volatile String activePattern = null;
    private volatile int activePreviewId = -1;
    private volatile int sequenceId = 0;
    private volatile boolean cancelled = false;
    private volatile AlarmStateListener stateListener;

    private AudioTrack activeTrack;
    private Thread playbackThread;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock cpuWakeLock;
    private PowerManager.WakeLock screenWakeLock;

    private CampAlarmEngine() {}

    public static CampAlarmEngine getInstance() {
        return INSTANCE;
    }

    public void setStateListener(AlarmStateListener listener) {
        this.stateListener = listener;
    }

    public boolean isRinging() {
        return ringingNow && System.currentTimeMillis() < ringingUntilMs;
    }

    public long getRemainingRingingMs() {
        if (!ringingNow) return 0L;
        return Math.max(0L, ringingUntilMs - System.currentTimeMillis());
    }

    public static int clampDurationSeconds(int rawSeconds) {
        if (rawSeconds <= 0) return DEFAULT_ALARM_DURATION_SECONDS;
        return Math.max(1, Math.min(60, rawSeconds));
    }

    public static int normalizeTrackIndex(int rawTrackIndex) {
        return Math.max(0, Math.min(99, rawTrackIndex));
    }

    public static int normalizeTrackIndex(int rawTrackIndex, int count) {
        if (count <= 0) return 0;
        return ((rawTrackIndex % count) + count) % count;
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

    public static boolean getSoundEnabledPref(Context context) {
        if (context == null) return true;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_SOUND_ENABLED, true);
    }

    public static void setSoundEnabledPref(Context context, boolean enabled) {
        if (context == null) return;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_SOUND_ENABLED, enabled).apply();
    }

    public static long getLastRunningRoundKey(Context context) {
        if (context == null) return -1L;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getLong(KEY_LAST_RUNNING_ROUND, -1L);
    }

    public static void setLastRunningRoundKey(Context context, long roundKey) {
        if (context == null) return;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putLong(KEY_LAST_RUNNING_ROUND, roundKey).apply();
    }

    public static void saveFcmToken(Context context, String token) {
        if (context == null || token == null) return;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_FCM_TOKEN, token).apply();
    }

    public static String getSavedFcmToken(Context context) {
        if (context == null) return null;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_FCM_TOKEN, null);
    }

    public static boolean isTopicSubscribedPref(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_TOPIC_SUBSCRIBED, false);
    }

    public static void setTopicSubscribedPref(Context context, boolean subscribed) {
        if (context == null) return;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_TOPIC_SUBSCRIBED, subscribed).apply();
    }

    public static synchronized boolean saveCustomReminderWav(Context context, String versionKey, byte[] wavBytes) {
        if (context == null || wavBytes == null || wavBytes.length < 44 || wavBytes.length > MAX_CUSTOM_REMINDER_BYTES) {
            return false;
        }
        try {
            parseWavPcm(wavBytes);
        } catch (IOException | RuntimeException e) {
            return false;
        }

        Context appContext = context.getApplicationContext();
        File target = new File(appContext.getFilesDir(), CUSTOM_REMINDER_FILE);
        File tmp = new File(appContext.getFilesDir(), CUSTOM_REMINDER_FILE + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
            fos.write(wavBytes);
            fos.getFD().sync();
        } catch (IOException e) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return false;
        }

        if (!tmp.renameTo(target)) {
            try (FileOutputStream fos = new FileOutputStream(target, false)) {
                fos.write(wavBytes);
                fos.getFD().sync();
            } catch (IOException e) {
                return false;
            } finally {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        }

        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_CUSTOM_REMINDER_VERSION, versionKey != null ? versionKey : "").apply();
        return true;
    }

    public static synchronized void clearCustomReminderWav(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        File target = new File(appContext.getFilesDir(), CUSTOM_REMINDER_FILE);
        if (target.exists()) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        }
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_CUSTOM_REMINDER_VERSION).apply();
    }

    public static synchronized boolean saveCustomTimeupWavs(
            Context context,
            String versionKey,
            List<byte[]> tracks
    ) {
        if (context == null || tracks == null || tracks.isEmpty()) {
            clearCustomTimeupWavs(context);
            return false;
        }
        Context appContext = context.getApplicationContext();
        File dir = appContext.getFilesDir();
        int savedCount = 0;
        int limit = Math.min(MAX_CUSTOM_TIMEUP_TRACKS, tracks.size());
        for (int i = 0; i < limit; i++) {
            byte[] wavBytes = tracks.get(i);
            if (wavBytes == null || wavBytes.length < 44 || wavBytes.length > MAX_CUSTOM_REMINDER_BYTES) {
                continue;
            }
            try {
                parseWavPcm(wavBytes);
            } catch (IOException | RuntimeException e) {
                continue;
            }
            File target = new File(dir, CUSTOM_TIMEUP_PREFIX + savedCount + ".wav");
            File tmp = new File(dir, CUSTOM_TIMEUP_PREFIX + savedCount + ".wav.tmp");
            boolean wrote = false;
            try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
                fos.write(wavBytes);
                fos.getFD().sync();
                wrote = true;
            } catch (IOException ignored) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
            if (!wrote) continue;
            if (!tmp.renameTo(target)) {
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(wavBytes);
                    fos.getFD().sync();
                } catch (IOException ignored) {
                    continue;
                } finally {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }
            }
            savedCount++;
        }

        for (int j = savedCount; j < MAX_CUSTOM_TIMEUP_TRACKS; j++) {
            File stale = new File(dir, CUSTOM_TIMEUP_PREFIX + j + ".wav");
            if (stale.exists()) {
                //noinspection ResultOfMethodCallIgnored
                stale.delete();
            }
        }

        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putInt(KEY_CUSTOM_TIMEUP_COUNT, savedCount)
                .putString(KEY_CUSTOM_TIMEUP_VERSION, versionKey != null ? versionKey : "")
                .apply();
        return savedCount > 0;
    }

    public static synchronized void clearCustomTimeupWavs(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        File dir = appContext.getFilesDir();
        for (int i = 0; i < MAX_CUSTOM_TIMEUP_TRACKS; i++) {
            File f = new File(dir, CUSTOM_TIMEUP_PREFIX + i + ".wav");
            if (f.exists()) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putInt(KEY_CUSTOM_TIMEUP_COUNT, 0)
                .remove(KEY_CUSTOM_TIMEUP_VERSION)
                .apply();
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
        mainHandler.post(() -> acquireScreenWakeLock(appContext, Math.max(1_000L, Math.min(12_000L, timeoutMs))));
    }

    public boolean play(
            Context context,
            String pattern,
            int rawDurationSeconds,
            long roundKey,
            boolean wakeScreen,
            boolean vibrate
    ) {
        return play(context, pattern, rawDurationSeconds, roundKey, 0, wakeScreen, vibrate, null);
    }

    public boolean play(
            Context context,
            String pattern,
            int rawDurationSeconds,
            long roundKey,
            boolean wakeScreen,
            boolean vibrate,
            Runnable onFinished
    ) {
        return play(context, pattern, rawDurationSeconds, roundKey, 0, wakeScreen, vibrate, onFinished);
    }

    public boolean play(
            Context context,
            String pattern,
            int rawDurationSeconds,
            long roundKey,
            int trackIndex,
            boolean wakeScreen,
            boolean vibrate,
            Runnable onFinished
    ) {
        if (context == null) return false;
        final Context appContext = context.getApplicationContext();
        final boolean isReminder = "reminder".equals(pattern);
        final String normalizedPattern = isReminder ? "reminder" : "timeup";
        final int durationSeconds = clampDurationSeconds(rawDurationSeconds);

        final int runId;
        synchronized (playbackLock) {
            stopLocked(appContext, false);
            cancelled = false;
            activePreviewId = -1;
            runId = ++sequenceId;
        }

        if (roundKey > 0) {
            markSoundFired(appContext, roundKey, normalizedPattern);
        }

        ParsedPcm loadedClip = null;
        boolean usedCustomReminder = false;
        boolean usedTimeupTrack = false;
        if (isReminder) {
            File customFile = new File(appContext.getFilesDir(), CUSTOM_REMINDER_FILE);
            if (customFile.exists() && customFile.length() > 44 && customFile.length() <= MAX_CUSTOM_REMINDER_BYTES) {
                try {
                    loadedClip = readWavPcm(customFile);
                    usedCustomReminder = true;
                } catch (IOException | RuntimeException ignored) {
                    loadedClip = null;
                }
            }
        } else {
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            int customCount = prefs.getInt(KEY_CUSTOM_TIMEUP_COUNT, 0);
            if (customCount > 0) {
                int idx = normalizeTrackIndex(trackIndex, customCount);
                File customTrackFile = new File(appContext.getFilesDir(), CUSTOM_TIMEUP_PREFIX + idx + ".wav");
                if (customTrackFile.exists()
                        && customTrackFile.length() > 44
                        && customTrackFile.length() <= MAX_CUSTOM_REMINDER_BYTES) {
                    try {
                        loadedClip = readWavPcm(customTrackFile);
                        usedTimeupTrack = true;
                    } catch (IOException | RuntimeException ignored) {
                        loadedClip = null;
                    }
                }
            }
        }
        if (loadedClip == null) {
            try {
                loadedClip = readWavPcm(appContext, isReminder ? R.raw.beep : R.raw.alarm_urgent);
            } catch (IOException | RuntimeException e) {
                if (onFinished != null) {
                    mainHandler.post(onFinished);
                }
                return false;
            }
        }
        final ParsedPcm clip = loadedClip;
        final byte[] stitchedPcm;
        if (usedTimeupTrack) {
            stitchedPcm = loopPcmToDuration(clip, durationSeconds, LOOP_FADE_OUT_MS);
        } else {
            final int[] offsets = usedCustomReminder ? new int[]{0} : buildScheduleOffsets(isReminder, durationSeconds);
            stitchedPcm = stitchPcm(clip, offsets, TAIL_PADDING_MS);
        }
        final int bytesPerFrame = clip.numChannels * 2;
        final long totalFrames = stitchedPcm.length / bytesPerFrame;
        final long totalDurationMs = Math.max(500L, (totalFrames * 1000L) / clip.sampleRate);

        ringingNow = true;
        activePattern = normalizedPattern;
        ringingUntilMs = System.currentTimeMillis() + totalDurationMs;
        notifyState(true, totalDurationMs, normalizedPattern);

        if (wakeScreen) {
            acquireScreenWakeLock(appContext, Math.max(SCREEN_WAKE_TIMEOUT_MS, Math.min(totalDurationMs, 15_000L)));
        }
        acquireCpuWakeLock(appContext, totalDurationMs + CPU_WAKE_SAFETY_PADDING_MS);

        if (vibrate) {
            triggerVibration(
                    appContext,
                    isReminder ? REMINDER_VIBRATION_MS : TIMEUP_VIBRATION_MS,
                    isReminder ? -1 : 0
            );
        }

        Thread thread = new Thread(() -> {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            AudioTrack track = null;
            try {
                requestAlarmAudioFocus(appContext);

                int channelConfig = clip.numChannels == 1
                        ? AudioFormat.CHANNEL_OUT_MONO
                        : AudioFormat.CHANNEL_OUT_STEREO;
                int minBuf = AudioTrack.getMinBufferSize(
                        clip.sampleRate,
                        channelConfig,
                        AudioFormat.ENCODING_PCM_16BIT
                );
                if (minBuf <= 0) {
                    minBuf = WRITE_CHUNK_BYTES * 2;
                }
                int bufferSize = Math.max(minBuf, WRITE_CHUNK_BYTES * 2);

                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                AudioFormat format = new AudioFormat.Builder()
                        .setSampleRate(clip.sampleRate)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(channelConfig)
                        .build();

                track = new AudioTrack.Builder()
                        .setAudioAttributes(attrs)
                        .setAudioFormat(format)
                        .setBufferSizeInBytes(bufferSize)
                        .setTransferMode(AudioTrack.MODE_STREAM)
                        .build();

                synchronized (playbackLock) {
                    if (cancelled || runId != sequenceId) {
                        track.release();
                        return;
                    }
                    activeTrack = track;
                }

                track.play();

                int offset = 0;
                while (offset < stitchedPcm.length && !cancelled && runId == sequenceId) {
                    int toWrite = Math.min(WRITE_CHUNK_BYTES, stitchedPcm.length - offset);
                    int written = track.write(stitchedPcm, offset, toWrite);
                    if (written < 0) {
                        break;
                    }
                    offset += written;
                }

                // Wait briefly so AudioTrack drains its internal ring buffer completely before stop/release.
                if (!cancelled && runId == sequenceId) {
                    long waitUntil = System.currentTimeMillis() + 350L;
                    while (!cancelled && runId == sequenceId && System.currentTimeMillis() < waitUntil) {
                        try {
                            Thread.sleep(25L);
                        } catch (InterruptedException ignored) {
                            break;
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                // Best effort playback cleanup below
            } finally {
                synchronized (playbackLock) {
                    if (activeTrack == track) {
                        activeTrack = null;
                    }
                }
                if (track != null) {
                    try {
                        track.pause();
                        track.flush();
                        track.stop();
                    } catch (RuntimeException ignored) {}
                    try {
                        track.release();
                    } catch (RuntimeException ignored) {}
                }

                boolean isCurrentRun;
                synchronized (playbackLock) {
                    isCurrentRun = runId == sequenceId;
                    if (isCurrentRun) {
                        playbackThread = null;
                        ringingNow = false;
                        ringingUntilMs = 0L;
                        activePattern = null;
                    }
                }
                if (isCurrentRun) {
                    cancelVibration(appContext);
                    abandonAlarmAudioFocus();
                    releaseWakeLocks();
                    notifyState(false, 0L, normalizedPattern);
                    if (onFinished != null) {
                        mainHandler.post(onFinished);
                    }
                }
            }
        }, "cdcamp-alarm-audio");

        synchronized (playbackLock) {
            playbackThread = thread;
        }
        thread.start();
        return true;
    }

    public void stop(Context context) {
        final Context appContext = context != null ? context.getApplicationContext() : null;
        final String prevPattern;
        synchronized (playbackLock) {
            prevPattern = activePattern;
            stopLocked(appContext, true);
            ringingNow = false;
            ringingUntilMs = 0L;
            activePattern = null;
            activePreviewId = -1;
        }
        releaseWakeLocks();
        if (appContext != null) {
            CampNotificationHelper.cancelAlarmNotifications(appContext);
        }
        notifyState(false, 0L, prevPattern);
    }

    /**
     * Plays a raw 16-bit PCM WAV clip once on {@link AudioAttributes#USAGE_ALARM}
     * without vibration, screen wake lock, or alarmStateChanged notifications so
     * in-dialog previews match actual alarm loudness without raising the dismiss banner.
     */
    public boolean playPreviewWav(Context context, byte[] wavBytes, int previewId, Runnable onFinished) {
        if (context == null || wavBytes == null || wavBytes.length < 44 || wavBytes.length > MAX_PREVIEW_WAV_BYTES) {
            return false;
        }
        final ParsedPcm clip;
        try {
            clip = parseWavPcm(wavBytes);
        } catch (IOException | RuntimeException e) {
            return false;
        }

        final byte[] pcmBytes = new byte[clip.samples.length * 2];
        for (int i = 0; i < clip.samples.length; i++) {
            short v = clip.samples[i];
            pcmBytes[i * 2] = (byte) (v & 0xFF);
            pcmBytes[i * 2 + 1] = (byte) ((v >> 8) & 0xFF);
        }

        final Context appContext = context.getApplicationContext();
        final boolean wasRinging;
        final String prevPattern;
        final int runId;
        synchronized (playbackLock) {
            wasRinging = ringingNow;
            prevPattern = activePattern;
            stopLocked(appContext, true);
            cancelled = false;
            runId = ++sequenceId;
            ringingNow = false;
            ringingUntilMs = 0L;
            activePattern = "preview";
            activePreviewId = previewId;
        }
        if (wasRinging) {
            notifyState(false, 0L, prevPattern);
        }

        Thread thread = new Thread(() -> {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            AudioTrack track = null;
            try {
                requestAlarmAudioFocus(appContext);

                int channelConfig = clip.numChannels == 1
                        ? AudioFormat.CHANNEL_OUT_MONO
                        : AudioFormat.CHANNEL_OUT_STEREO;
                int minBuf = AudioTrack.getMinBufferSize(
                        clip.sampleRate,
                        channelConfig,
                        AudioFormat.ENCODING_PCM_16BIT
                );
                if (minBuf <= 0) {
                    minBuf = WRITE_CHUNK_BYTES * 2;
                }
                int bufferSize = Math.max(minBuf, WRITE_CHUNK_BYTES * 2);

                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                AudioFormat format = new AudioFormat.Builder()
                        .setSampleRate(clip.sampleRate)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(channelConfig)
                        .build();

                track = new AudioTrack.Builder()
                        .setAudioAttributes(attrs)
                        .setAudioFormat(format)
                        .setBufferSizeInBytes(bufferSize)
                        .setTransferMode(AudioTrack.MODE_STREAM)
                        .build();

                synchronized (playbackLock) {
                    if (cancelled || runId != sequenceId) {
                        track.release();
                        return;
                    }
                    activeTrack = track;
                }

                track.play();

                int offset = 0;
                while (offset < pcmBytes.length && !cancelled && runId == sequenceId) {
                    int toWrite = Math.min(WRITE_CHUNK_BYTES, pcmBytes.length - offset);
                    int written = track.write(pcmBytes, offset, toWrite);
                    if (written < 0) {
                        break;
                    }
                    offset += written;
                }

                if (!cancelled && runId == sequenceId) {
                    long waitUntil = System.currentTimeMillis() + 300L;
                    while (!cancelled && runId == sequenceId && System.currentTimeMillis() < waitUntil) {
                        try {
                            Thread.sleep(25L);
                        } catch (InterruptedException ignored) {
                            break;
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                // Best effort playback cleanup below
            } finally {
                synchronized (playbackLock) {
                    if (activeTrack == track) {
                        activeTrack = null;
                    }
                }
                if (track != null) {
                    try {
                        track.pause();
                        track.flush();
                        track.stop();
                    } catch (RuntimeException ignored) {}
                    try {
                        track.release();
                    } catch (RuntimeException ignored) {}
                }

                boolean isCurrentRun;
                synchronized (playbackLock) {
                    isCurrentRun = runId == sequenceId;
                    if (isCurrentRun) {
                        playbackThread = null;
                        activePattern = null;
                        activePreviewId = -1;
                    }
                }
                if (isCurrentRun) {
                    abandonAlarmAudioFocus();
                    if (onFinished != null) {
                        mainHandler.post(onFinished);
                    }
                }
            }
        }, "cdcamp-preview-audio");

        synchronized (playbackLock) {
            playbackThread = thread;
        }
        thread.start();
        return true;
    }

    public void stopPreview(Context context, int previewId) {
        final Context appContext = context != null ? context.getApplicationContext() : null;
        synchronized (playbackLock) {
            if ("preview".equals(activePattern) && (previewId <= 0 || activePreviewId == previewId)) {
                stopLocked(appContext, false);
                activePattern = null;
                activePreviewId = -1;
            }
        }
    }

    private void stopLocked(Context appContext, boolean cancelVib) {
        cancelled = true;
        sequenceId++;
        if (activeTrack != null) {
            try {
                activeTrack.pause();
                activeTrack.flush();
                activeTrack.stop();
            } catch (RuntimeException ignored) {}
            try {
                activeTrack.release();
            } catch (RuntimeException ignored) {}
            activeTrack = null;
        }
        if (playbackThread != null) {
            playbackThread.interrupt();
            playbackThread = null;
        }
        if (cancelVib && appContext != null) {
            cancelVibration(appContext);
        }
        abandonAlarmAudioFocus();
    }

    private void notifyState(boolean isRinging, long remainingMs, String pattern) {
        final AlarmStateListener listener = this.stateListener;
        if (listener == null) return;
        mainHandler.post(() -> listener.onStateChanged(isRinging, remainingMs, pattern));
    }

    private static final class ParsedPcm {
        final int sampleRate;
        final int numChannels;
        final short[] samples;

        ParsedPcm(int sampleRate, int numChannels, short[] samples) {
            this.sampleRate = sampleRate;
            this.numChannels = numChannels;
            this.samples = samples;
        }
    }

    private static ParsedPcm readWavPcm(Context context, int rawResId) throws IOException {
        try (InputStream is = context.getResources().openRawResource(rawResId)) {
            return parseWavPcm(readAllBytes(is));
        }
    }

    private static ParsedPcm readWavPcm(File file) throws IOException {
        try (InputStream is = new FileInputStream(file)) {
            return parseWavPcm(readAllBytes(is));
        }
    }

    private static byte[] readAllBytes(InputStream is) throws IOException {
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int read;
            while ((read = is.read(buf)) != -1) {
                baos.write(buf, 0, read);
            }
            return baos.toByteArray();
        }
    }

    private static ParsedPcm parseWavPcm(byte[] bytes) throws IOException {
        if (bytes.length < 12
                || !matchAscii(bytes, 0, "RIFF")
                || !matchAscii(bytes, 8, "WAVE")) {
            throw new IOException("Invalid WAV header");
        }

        int audioFormat = 0;
        int numChannels = 0;
        int sampleRate = 0;
        int bitsPerSample = 0;
        int dataOffset = -1;
        int dataSize = 0;

        int offset = 12;
        while (offset + 8 <= bytes.length) {
            int chunkSize = readInt32LE(bytes, offset + 4);
            int payloadStart = offset + 8;
            if (chunkSize < 0 || chunkSize > bytes.length - payloadStart) {
                throw new IOException("Truncated WAV chunk");
            }
            if (matchAscii(bytes, offset, "fmt ") && chunkSize >= 16) {
                audioFormat = readUint16LE(bytes, payloadStart);
                numChannels = readUint16LE(bytes, payloadStart + 2);
                sampleRate = readInt32LE(bytes, payloadStart + 4);
                bitsPerSample = readUint16LE(bytes, payloadStart + 14);
            } else if (matchAscii(bytes, offset, "data")) {
                dataOffset = payloadStart;
                dataSize = chunkSize;
            }
            offset = payloadStart + chunkSize + (chunkSize & 1);
        }

        if (audioFormat != 1 || bitsPerSample != 16 || numChannels <= 0 || sampleRate <= 0 || dataOffset < 0) {
            throw new IOException("Unsupported WAV PCM format");
        }

        int sampleCount = dataSize / 2;
        short[] samples = new short[sampleCount];
        for (int i = 0; i < sampleCount; i++) {
            samples[i] = readInt16LE(bytes, dataOffset + i * 2);
        }
        return new ParsedPcm(sampleRate, numChannels, samples);
    }

    private static byte[] loopPcmToDuration(ParsedPcm clip, int durationSeconds, int fadeOutMs) {
        int clampedSeconds = clampDurationSeconds(durationSeconds);
        int sourceFrames = Math.max(1, clip.samples.length / clip.numChannels);
        int targetFrames = Math.max(1, clampedSeconds * clip.sampleRate);
        int totalSamples = targetFrames * clip.numChannels;
        short[] outSamples = new short[totalSamples];

        int crossfadeFrames = Math.min(sourceFrames / 4, Math.round(clip.sampleRate * 0.02f));
        for (int f = 0; f < targetFrames; f++) {
            int srcFrame = f % sourceFrames;
            boolean isWrap = f >= sourceFrames && crossfadeFrames > 0 && srcFrame < crossfadeFrames;
            float wrapGain = isWrap ? ((float) srcFrame / crossfadeFrames) : 1f;
            for (int ch = 0; ch < clip.numChannels; ch++) {
                short sample = clip.samples[srcFrame * clip.numChannels + ch];
                if (isWrap) {
                    int tailFrame = sourceFrames - crossfadeFrames + srcFrame;
                    short tailSample = clip.samples[tailFrame * clip.numChannels + ch];
                    outSamples[f * clip.numChannels + ch] = (short) Math.round(
                            tailSample * (1f - wrapGain) + sample * wrapGain
                    );
                } else {
                    outSamples[f * clip.numChannels + ch] = sample;
                }
            }
        }

        int fadeFrames = Math.min(targetFrames / 3, Math.round((Math.max(0, fadeOutMs) / 1000f) * clip.sampleRate));
        for (int i = 0; i < fadeFrames; i++) {
            int frameIdx = targetFrames - 1 - i;
            float gain = fadeFrames > 1 ? ((float) i / (fadeFrames - 1)) : 0f;
            for (int ch = 0; ch < clip.numChannels; ch++) {
                int idx = frameIdx * clip.numChannels + ch;
                outSamples[idx] = (short) Math.round(outSamples[idx] * gain);
            }
        }

        byte[] output = new byte[totalSamples * 2];
        for (int i = 0; i < totalSamples; i++) {
            short v = outSamples[i];
            output[i * 2] = (byte) (v & 0xFF);
            output[i * 2 + 1] = (byte) ((v >> 8) & 0xFF);
        }
        return output;
    }

    private static byte[] stitchPcm(ParsedPcm clip, int[] offsetsMs, int tailMs) {
        int clipFrames = clip.samples.length / clip.numChannels;
        int maxOffsetMs = 0;
        for (int ms : offsetsMs) {
            if (ms > maxOffsetMs) maxOffsetMs = ms;
        }
        int maxOffsetFrames = Math.round((maxOffsetMs * (float) clip.sampleRate) / 1000f);
        int tailFrames = Math.round((Math.max(0, tailMs) * (float) clip.sampleRate) / 1000f);
        int totalFrames = Math.max(1, maxOffsetFrames + clipFrames + tailFrames);
        int totalSamples = totalFrames * clip.numChannels;

        int[] mix = new int[totalSamples];
        for (int offsetMs : offsetsMs) {
            int safeOffset = Math.max(0, offsetMs);
            int startSample = Math.round((safeOffset * (float) clip.sampleRate) / 1000f) * clip.numChannels;
            for (int i = 0; i < clip.samples.length && startSample + i < totalSamples; i++) {
                mix[startSample + i] += clip.samples[i];
            }
        }

        byte[] output = new byte[totalSamples * 2];
        for (int i = 0; i < totalSamples; i++) {
            int v = mix[i];
            if (v > 32767) v = 32767;
            else if (v < -32768) v = -32768;
            output[i * 2] = (byte) (v & 0xFF);
            output[i * 2 + 1] = (byte) ((v >> 8) & 0xFF);
        }
        return output;
    }

    private static boolean matchAscii(byte[] data, int offset, String target) {
        if (offset + target.length() > data.length) return false;
        for (int i = 0; i < target.length(); i++) {
            if ((data[offset + i] & 0xFF) != target.charAt(i)) return false;
        }
        return true;
    }

    private static int readUint16LE(byte[] data, int offset) {
        return (data[offset] & 0xFF) | ((data[offset + 1] & 0xFF) << 8);
    }

    private static short readInt16LE(byte[] data, int offset) {
        return (short) readUint16LE(data, offset);
    }

    private static int readInt32LE(byte[] data, int offset) {
        return (data[offset] & 0xFF)
                | ((data[offset + 1] & 0xFF) << 8)
                | ((data[offset + 2] & 0xFF) << 16)
                | ((data[offset + 3] & 0xFF) << 24);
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
    private void triggerVibration(Context appContext, long[] timings, int repeatIndex) {
        Vibrator vibrator = getVibrator(appContext);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                vibrator.vibrate(VibrationEffect.createWaveform(timings, repeatIndex), attrs);
            } else {
                vibrator.vibrate(timings, repeatIndex);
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
