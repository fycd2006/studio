package tw.edu.ntut.cdcamp;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import android.util.Base64;
import com.google.firebase.messaging.FirebaseMessaging;

import java.io.ByteArrayOutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/**
 * Synchronizes both Android status bar (including display cutout / punch-hole area)
 * and system navigation/gesture bar colors + icon contrast in real time with the
 * web app's theme-color coordinator, and bridges native timer notifications,
 * exact AlarmManager wake-ups, full-screen alarms, and USAGE_ALARM audio playback.
 */
@CapacitorPlugin(
        name = "SystemChrome",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS }
                ),
                @Permission(
                        alias = "microphone",
                        strings = { Manifest.permission.RECORD_AUDIO }
                )
        }
)
public class SystemChromePlugin extends Plugin {

    private static volatile Integer lastTopColor = null;
    private static volatile boolean lastTopDarkIcons = true;
    private static volatile Integer lastBottomColor = null;
    private static volatile boolean lastBottomDarkIcons = true;
    private static volatile WeakReference<SystemChromePlugin> activePluginRef = null;

    private static final int DEFAULT_ALARM_DURATION_SECONDS = 5;
    private static final int RECORD_SAMPLE_RATE = 16000;
    private static final int RECORD_MAX_BYTES = RECORD_SAMPLE_RATE * 2 * 10 + (RECORD_SAMPLE_RATE); // ~10.5s 16-bit mono

    private final Object recordLock = new Object();
    private volatile boolean isNativeRecording = false;
    private AudioRecord activeAudioRecord = null;
    private Thread recordingThread = null;
    private ByteArrayOutputStream recordedPcm = null;
    private long recordStartedAtMs = 0L;
    private PluginCall pendingRecordCall = null;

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

    private void setActivityVolumeStream(int streamType) {
        Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> activity.setVolumeControlStream(streamType));
    }

    @Override
    public void load() {
        super.load();
        activePluginRef = new WeakReference<>(this);
        CampAlarmEngine.getInstance().setStateListener((isRinging, remainingMs, pattern) -> {
            setActivityVolumeStream(isRinging ? AudioManager.STREAM_ALARM : AudioManager.USE_DEFAULT_STREAM_TYPE);
            JSObject event = new JSObject();
            event.put("isRinging", isRinging);
            event.put("remainingMs", Math.max(0L, remainingMs));
            if (pattern != null) {
                event.put("pattern", pattern);
            }
            notifyListeners("alarmStateChanged", event);
        });
    }

    @Override
    protected void handleOnDestroy() {
        releaseNativeRecorder();
        CampAlarmEngine.getInstance().stopPreview(getContext(), -1);
        setActivityVolumeStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
        if (activePluginRef != null && activePluginRef.get() == this) {
            activePluginRef = null;
        }
        CampAlarmEngine.getInstance().setStateListener(null);
        super.handleOnDestroy();
    }

    public static void emitFcmTokenRefreshed(String token) {
        SystemChromePlugin plugin = activePluginRef != null ? activePluginRef.get() : null;
        if (plugin == null || token == null || token.isEmpty()) return;
        JSObject data = new JSObject();
        data.put("token", token);
        plugin.notifyListeners("fcmTokenRefreshed", data);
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
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(call.getInt("trackIndex", 0));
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
            res.put("isCurrentlyRinging", engine.isRinging());
            res.put("remainingMs", engine.getRemainingRingingMs());
            call.resolve(res);
            return;
        }

        String title = isReminder ? "剩餘 3 分鐘！" : "換關時間到！";
        String body = isReminder ? "請各關卡準備換關" : "請各小隊進行換關";
        boolean played = true;
        try {
            CampAlarmService.startAlarm(
                    context,
                    roundKey,
                    pattern,
                    rawDuration,
                    trackIndex,
                    true,
                    false,
                    !isReminder,
                    title,
                    body
            );
        } catch (RuntimeException ignored) {
            played = engine.play(context, pattern, rawDuration, roundKey, trackIndex, false, !isReminder, null);
        }

        JSObject res = new JSObject();
        res.put("played", played);
        call.resolve(res);
    }

    @PluginMethod
    public void stopAlarm(PluginCall call) {
        CampAlarmService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void playPreviewWav(PluginCall call) {
        Context context = getContext();
        String audioBase64 = call.getString("audioBase64");
        int previewId = call.getInt("previewId", 0);
        if (context == null || audioBase64 == null || audioBase64.trim().isEmpty()) {
            JSObject res = new JSObject();
            res.put("played", false);
            call.resolve(res);
            return;
        }

        final Context appContext = context.getApplicationContext();
        final String encoded = audioBase64.trim();
        new Thread(() -> {
            boolean played = false;
            try {
                byte[] wavBytes = Base64.decode(encoded, Base64.DEFAULT);
                played = CampAlarmEngine.getInstance().playPreviewWav(appContext, wavBytes, previewId, () -> {
                    if (!CampAlarmEngine.getInstance().isRinging()) {
                        setActivityVolumeStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
                    }
                    JSObject ev = new JSObject();
                    ev.put("previewId", previewId);
                    notifyListeners("previewEnded", ev);
                });
            } catch (IllegalArgumentException ignored) {
                played = false;
            }
            if (played) {
                setActivityVolumeStream(AudioManager.STREAM_ALARM);
            }
            JSObject res = new JSObject();
            res.put("played", played);
            call.resolve(res);
        }, "cdcamp-decode-preview").start();
    }

    @PluginMethod
    public void stopPreviewWav(PluginCall call) {
        int previewId = call.getInt("previewId", -1);
        CampAlarmEngine.getInstance().stopPreview(getContext(), previewId);
        if (!CampAlarmEngine.getInstance().isRinging()) {
            setActivityVolumeStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
        }
        call.resolve();
    }

    @PluginMethod
    public void getNotificationPermissionStatus(PluginCall call) {
        call.resolve(buildPermissionStatus(getContext()));
    }

    @PluginMethod
    public void setCustomReminderSound(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            call.resolve(res);
            return;
        }
        String audioBase64 = call.getString("audioBase64");
        String versionKey = call.getString("versionKey", "");
        if (audioBase64 == null || audioBase64.trim().isEmpty()) {
            CampAlarmEngine.clearCustomReminderWav(context);
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("cleared", true);
            call.resolve(res);
            return;
        }

        final Context appContext = context.getApplicationContext();
        final String encoded = audioBase64.trim();
        new Thread(() -> {
            boolean saved = false;
            try {
                byte[] wavBytes = Base64.decode(encoded, Base64.DEFAULT);
                saved = CampAlarmEngine.saveCustomReminderWav(appContext, versionKey, wavBytes);
            } catch (IllegalArgumentException ignored) {
                saved = false;
            }
            JSObject res = new JSObject();
            res.put("saved", saved);
            call.resolve(res);
        }, "cdcamp-save-reminder-wav").start();
    }

    @PluginMethod
    public void setCustomTimeupSounds(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("count", 0);
            call.resolve(res);
            return;
        }
        JSArray tracks = call.getArray("tracks");
        String versionKey = call.getString("versionKey", "");
        if (tracks == null || tracks.length() == 0) {
            CampAlarmEngine.clearCustomTimeupWavs(context);
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("cleared", true);
            res.put("count", 0);
            call.resolve(res);
            return;
        }

        final Context appContext = context.getApplicationContext();
        final List<String> encodedList = new ArrayList<>();
        for (int i = 0; i < tracks.length(); i++) {
            try {
                String b64 = tracks.getString(i);
                if (b64 != null && !b64.trim().isEmpty()) {
                    encodedList.add(b64.trim());
                }
            } catch (JSONException ignored) {
                // Skip invalid entries
            }
        }
        if (encodedList.isEmpty()) {
            CampAlarmEngine.clearCustomTimeupWavs(appContext);
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("cleared", true);
            res.put("count", 0);
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            List<byte[]> decoded = new ArrayList<>();
            for (String b64 : encodedList) {
                try {
                    decoded.add(Base64.decode(b64, Base64.DEFAULT));
                } catch (IllegalArgumentException ignored) {
                    // Skip invalid base64
                }
            }
            boolean saved = CampAlarmEngine.saveCustomTimeupWavs(appContext, versionKey, decoded);
            JSObject res = new JSObject();
            res.put("saved", saved);
            res.put("count", decoded.size());
            call.resolve(res);
        }, "cdcamp-save-timeup-wavs").start();
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("granted", false);
            call.resolve(res);
            return;
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        Context context = getContext();
        boolean granted = context != null
                && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        if (call == pendingRecordCall) {
            pendingRecordCall = null;
            if (!granted) {
                JSObject res = new JSObject();
                res.put("started", false);
                res.put("denied", true);
                call.resolve(res);
                return;
            }
            beginNativeRecording(call);
            return;
        }
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void startNativeRecording(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            pendingRecordCall = call;
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        beginNativeRecording(call);
    }

    private void beginNativeRecording(PluginCall call) {
        releaseNativeRecorder();
        int minBuf = AudioRecord.getMinBufferSize(
                RECORD_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
        );
        if (minBuf <= 0) {
            minBuf = 4096;
        }
        int bufSize = Math.max(minBuf * 2, 4096);

        AudioRecord recorder = null;
        int[] sources = new int[]{
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.MIC
        };
        for (int source : sources) {
            try {
                AudioRecord candidate = new AudioRecord(
                        source,
                        RECORD_SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufSize
                );
                if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                    recorder = candidate;
                    break;
                }
                candidate.release();
            } catch (SecurityException | IllegalArgumentException ignored) {
                // Try next source
            }
        }

        if (recorder == null) {
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }

        final AudioRecord finalRecorder = recorder;
        final ByteArrayOutputStream pcmOut = new ByteArrayOutputStream();
        synchronized (recordLock) {
            activeAudioRecord = finalRecorder;
            recordedPcm = pcmOut;
            recordStartedAtMs = System.currentTimeMillis();
            isNativeRecording = true;
        }

        try {
            finalRecorder.startRecording();
        } catch (IllegalStateException | SecurityException e) {
            releaseNativeRecorder();
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }

        Thread worker = new Thread(() -> {
            byte[] readBuf = new byte[2048];
            long lastEmitMs = 0L;
            boolean hitLimit = false;
            while (isNativeRecording) {
                int read;
                try {
                    read = finalRecorder.read(readBuf, 0, readBuf.length);
                } catch (RuntimeException e) {
                    break;
                }
                if (read > 0) {
                    synchronized (recordLock) {
                        if (recordedPcm == pcmOut) {
                            int remaining = RECORD_MAX_BYTES - pcmOut.size();
                            if (remaining <= 0) {
                                hitLimit = true;
                                break;
                            }
                            int toWrite = Math.min(read, remaining);
                            pcmOut.write(readBuf, 0, toWrite);
                            if (pcmOut.size() >= RECORD_MAX_BYTES) {
                                hitLimit = true;
                            }
                        }
                    }
                    long now = System.currentTimeMillis();
                    if (now - lastEmitMs >= 80L) {
                        lastEmitMs = now;
                        int peak = 0;
                        for (int i = 0; i + 1 < read; i += 2) {
                            int sample = (short) ((readBuf[i] & 0xFF) | (readBuf[i + 1] << 8));
                            int abs = Math.abs(sample);
                            if (abs > peak) peak = abs;
                        }
                        JSObject event = new JSObject();
                        event.put("level", Math.min(1.0, (peak / 32768.0) * 2.5));
                        event.put("elapsedMs", Math.max(0L, now - recordStartedAtMs));
                        notifyListeners("recordingLevel", event);
                    }
                    if (hitLimit) {
                        isNativeRecording = false;
                        break;
                    }
                } else if (read < 0) {
                    break;
                }
            }
            if (hitLimit) {
                notifyListeners("recordingStopped", new JSObject());
            }
        }, "cdcamp-native-record");

        synchronized (recordLock) {
            recordingThread = worker;
        }
        worker.start();

        JSObject res = new JSObject();
        res.put("started", true);
        res.put("sampleRate", RECORD_SAMPLE_RATE);
        call.resolve(res);
    }

    @PluginMethod
    public void stopNativeRecording(PluginCall call) {
        byte[] pcmBytes;
        Thread toJoin;
        AudioRecord rec;
        synchronized (recordLock) {
            isNativeRecording = false;
            toJoin = recordingThread;
            recordingThread = null;
            rec = activeAudioRecord;
            activeAudioRecord = null;
        }
        if (rec != null) {
            try {
                rec.stop();
            } catch (IllegalStateException ignored) {}
        }
        if (toJoin != null) {
            try {
                toJoin.join(500L);
            } catch (InterruptedException ignored) {}
        }
        if (rec != null) {
            try {
                rec.release();
            } catch (RuntimeException ignored) {}
        }
        synchronized (recordLock) {
            pcmBytes = recordedPcm != null ? recordedPcm.toByteArray() : new byte[0];
            recordedPcm = null;
        }

        if (pcmBytes.length == 0) {
            JSObject res = new JSObject();
            res.put("audioBase64", "");
            res.put("sampleRate", RECORD_SAMPLE_RATE);
            res.put("durationMs", 0);
            call.resolve(res);
            return;
        }

        byte[] wav = wrapPcmAsWav(pcmBytes, RECORD_SAMPLE_RATE);
        int durationMs = (int) Math.round(((pcmBytes.length / 2.0) / RECORD_SAMPLE_RATE) * 1000.0);
        JSObject res = new JSObject();
        res.put("audioBase64", Base64.encodeToString(wav, Base64.NO_WRAP));
        res.put("sampleRate", RECORD_SAMPLE_RATE);
        res.put("durationMs", durationMs);
        call.resolve(res);
    }

    private void releaseNativeRecorder() {
        Thread toJoin;
        AudioRecord rec;
        synchronized (recordLock) {
            isNativeRecording = false;
            toJoin = recordingThread;
            recordingThread = null;
            rec = activeAudioRecord;
            activeAudioRecord = null;
            recordedPcm = null;
        }
        if (rec != null) {
            try {
                rec.stop();
            } catch (IllegalStateException ignored) {}
        }
        if (toJoin != null) {
            try {
                toJoin.join(300L);
            } catch (InterruptedException ignored) {}
        }
        if (rec != null) {
            try {
                rec.release();
            } catch (RuntimeException ignored) {}
        }
    }

    private static byte[] wrapPcmAsWav(byte[] pcm, int sampleRate) {
        int totalDataLen = pcm.length + 36;
        int byteRate = sampleRate * 2;
        byte[] header = new byte[44];
        header[0] = 'R'; header[1] = 'I'; header[2] = 'F'; header[3] = 'F';
        header[4] = (byte) (totalDataLen & 0xff);
        header[5] = (byte) ((totalDataLen >> 8) & 0xff);
        header[6] = (byte) ((totalDataLen >> 16) & 0xff);
        header[7] = (byte) ((totalDataLen >> 24) & 0xff);
        header[8] = 'W'; header[9] = 'A'; header[10] = 'V'; header[11] = 'E';
        header[12] = 'f'; header[13] = 'm'; header[14] = 't'; header[15] = ' ';
        header[16] = 16; header[17] = 0; header[18] = 0; header[19] = 0;
        header[20] = 1; header[21] = 0;
        header[22] = 1; header[23] = 0;
        header[24] = (byte) (sampleRate & 0xff);
        header[25] = (byte) ((sampleRate >> 8) & 0xff);
        header[26] = (byte) ((sampleRate >> 16) & 0xff);
        header[27] = (byte) ((sampleRate >> 24) & 0xff);
        header[28] = (byte) (byteRate & 0xff);
        header[29] = (byte) ((byteRate >> 8) & 0xff);
        header[30] = (byte) ((byteRate >> 16) & 0xff);
        header[31] = (byte) ((byteRate >> 24) & 0xff);
        header[32] = 2; header[33] = 0;
        header[34] = 16; header[35] = 0;
        header[36] = 'd'; header[37] = 'a'; header[38] = 't'; header[39] = 'a';
        header[40] = (byte) (pcm.length & 0xff);
        header[41] = (byte) ((pcm.length >> 8) & 0xff);
        header[42] = (byte) ((pcm.length >> 16) & 0xff);
        header[43] = (byte) ((pcm.length >> 24) & 0xff);

        byte[] wav = new byte[44 + pcm.length];
        System.arraycopy(header, 0, wav, 0, 44);
        System.arraycopy(pcm, 0, wav, 44, pcm.length);
        return wav;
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
    public void showRunningTimerNotification(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("shown", false);
            call.resolve(res);
            return;
        }

        long roundKey = getLongArg(call, "roundKey", 0L);
        long endTimeMs = getLongArg(call, "endTimeMs", 0L);
        String title = call.getString("title", "計時已開始");
        String body = call.getString("body", "");

        boolean alertOnce = (roundKey > 0L && roundKey == CampAlarmEngine.getLastRunningRoundKey(context));
        if (roundKey > 0L) {
            CampAlarmEngine.setLastRunningRoundKey(context, roundKey);
        }

        boolean shown = CampNotificationHelper.showRunningCountdown(context, endTimeMs, title, body, alertOnce);
        JSObject res = new JSObject();
        res.put("shown", shown);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelRunningTimerNotification(PluginCall call) {
        CampAlarmEngine.setLastRunningRoundKey(getContext(), -1L);
        CampNotificationHelper.cancelOngoingNotification(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setAlarmSoundPreference(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        CampAlarmEngine.setSoundEnabledPref(getContext(), enabled);
        call.resolve();
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        Context context = getContext();
        try {
            FirebaseMessaging.getInstance().getToken()
                    .addOnSuccessListener(token -> {
                        if (context != null && token != null && !token.isEmpty()) {
                            CampAlarmEngine.saveFcmToken(context, token);
                        }
                        JSObject res = new JSObject();
                        res.put("token", token);
                        call.resolve(res);
                    })
                    .addOnFailureListener(err -> {
                        JSObject res = new JSObject();
                        String cached = context != null ? CampAlarmEngine.getSavedFcmToken(context) : null;
                        res.put("token", cached);
                        call.resolve(res);
                    });
        } catch (RuntimeException ignored) {
            JSObject res = new JSObject();
            String cached = context != null ? CampAlarmEngine.getSavedFcmToken(context) : null;
            res.put("token", cached);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void subscribeTimerTopic(PluginCall call) {
        String topic = call.getString("topic", "camp_timer_broadcast");
        Context context = getContext();
        try {
            FirebaseMessaging.getInstance().subscribeToTopic(topic)
                    .addOnSuccessListener(unused -> {
                        if (context != null) {
                            CampAlarmEngine.setTopicSubscribedPref(context, true);
                        }
                        JSObject res = new JSObject();
                        res.put("subscribed", true);
                        call.resolve(res);
                    })
                    .addOnFailureListener(err -> {
                        JSObject res = new JSObject();
                        res.put("subscribed", false);
                        call.resolve(res);
                    });
        } catch (RuntimeException ignored) {
            JSObject res = new JSObject();
            res.put("subscribed", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void unsubscribeTimerTopic(PluginCall call) {
        String topic = call.getString("topic", "camp_timer_broadcast");
        Context context = getContext();
        try {
            FirebaseMessaging.getInstance().unsubscribeFromTopic(topic)
                    .addOnSuccessListener(unused -> {
                        if (context != null) {
                            CampAlarmEngine.setTopicSubscribedPref(context, false);
                        }
                        JSObject res = new JSObject();
                        res.put("unsubscribed", true);
                        call.resolve(res);
                    })
                    .addOnFailureListener(err -> {
                        JSObject res = new JSObject();
                        res.put("unsubscribed", false);
                        call.resolve(res);
                    });
        } catch (RuntimeException ignored) {
            JSObject res = new JSObject();
            res.put("unsubscribed", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void testFullScreenAlarm(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }

        int durationSeconds = CampAlarmEngine.clampDurationSeconds(call.getInt("durationSeconds", 5));
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(call.getInt("trackIndex", 0));
        String title = call.getString("title", "全螢幕鬧鐘測試");
        String body = call.getString("body", "確認鈴聲完整響完並點選「關閉鬧鐘」");

        boolean started = true;
        try {
            CampAlarmService.startAlarm(
                    context,
                    0L,
                    "timeup",
                    durationSeconds,
                    trackIndex,
                    true,
                    true,
                    true,
                    title,
                    body
            );
            Intent activityIntent = new Intent(context, CampAlarmActivity.class);
            activityIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            activityIntent.putExtra(CampAlarmActivity.EXTRA_TITLE, title);
            activityIntent.putExtra(CampAlarmActivity.EXTRA_BODY, body);
            context.startActivity(activityIntent);
        } catch (RuntimeException ignored) {
            started = CampAlarmEngine.getInstance().play(context, "timeup", durationSeconds, 0L, trackIndex, true, true, null);
        }

        JSObject res = new JSObject();
        res.put("started", started);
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
        int trackIndex = CampAlarmEngine.normalizeTrackIndex(call.getInt("trackIndex", 0));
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
                    trackIndex,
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
            } else if ("fullscreen".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
            } else if ("battery".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
            } else if ("app-details".equals(target)) {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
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
                try {
                    Intent fallback;
                    if ("battery".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    } else if ("fullscreen".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        fallback = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        fallback.putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
                    } else {
                        fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        fallback.setData(Uri.parse("package:" + activity.getPackageName()));
                    }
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
            res.put("batteryOptimizationIgnored", false);
            return res;
        }
        res.put("granted", CampNotificationHelper.hasNotificationPermission(context));
        res.put("exactAlarmGranted", CampAlarmReceiver.canScheduleExactAlarms(context));
        res.put("fullScreenGranted", CampNotificationHelper.canUseFullScreenIntent(context));
        res.put("batteryOptimizationIgnored", CampNotificationHelper.isIgnoringBatteryOptimizations(context));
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
