"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, deleteDoc, doc, setDoc } from "firebase/firestore";
import {
  Check,
  Mic,
  Play,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { ResponsiveSheetDialog, TonalPillButton } from "@/components/ui/studio-primitives";
import { useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import { useTimer } from "@/lib/timer-context";
import { useTranslation } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";
import { playPreviewWavBytes, ringAlarm, stopAlarm, useAlarmAudio } from "@/lib/alarm-audio";
import { base64ToUint8Array, encodeMonoWavPcm16, parseWavPcm } from "@/lib/alarm-wav";
import {
  decodeAudioBlobToMono,
  processCustomAlarmAudio,
} from "@/lib/audio-processor";
import {
  addNativeRecordingListener,
  isCapacitorNative,
  startNativeRecording,
  stopNativeRecording,
} from "@/lib/capacitor-bridge";
import { triggerHaptic } from "@/lib/m3-motion";
import { cn } from "@/lib/utils";
import {
  DEFAULT_AUDIO_PROCESS_OPTIONS,
  DEFAULT_TIMEUP_PROCESS_OPTIONS,
  MAX_CUSTOM_SOUND_SECONDS,
  MAX_TIMEUP_ROTATION_TRACKS,
  MAX_UPLOAD_FILE_BYTES,
  SOUND_NAME_MAX_LENGTH,
  type AudioProcessOptions,
  type AutoTuneMode,
  type AutoTuneScale,
  type CustomTimerSound,
  type ProcessedAlarmAudio,
  type TimerSoundSlot,
} from "@/types/timer-sound";

interface ReminderSoundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slot?: TimerSoundSlot;
}

interface RawDraftAudio {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  rawWavBytes: Uint8Array;
  sourceLabel: string;
}

function formatOffsetLabel(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)} 秒`;
}

function formatKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function WaveformCanvas({ peaks }: { peaks: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 360;
    const height = 56;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const styles = window.getComputedStyle(canvas);
    const barColor = styles.color || "#C85A17";
    const count = peaks.length || 1;
    const gap = 3;
    const barWidth = Math.max(2, (width - gap * (count - 1)) / count);

    ctx.fillStyle = barColor;
    peaks.forEach((peak, idx) => {
      const normalized = Math.max(0.08, Math.min(1, peak));
      const barHeight = Math.max(4, normalized * (height - 8));
      const x = idx * (barWidth + gap);
      const y = (height - barHeight) / 2;
      const radius = Math.min(barWidth / 2, barHeight / 2, 3);
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, barWidth, barHeight, radius);
      } else {
        ctx.rect(x, y, barWidth, barHeight);
      }
      ctx.fill();
    });
  }, [peaks]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-14 w-full text-tonal-primary"
    />
  );
}

const AUTOTUNE_MODES: ReadonlyArray<{ value: AutoTuneMode; labelKey: "REMINDER_SOUND_AUTOTUNE_OFF" | "REMINDER_SOUND_AUTOTUNE_NATURAL" | "REMINDER_SOUND_AUTOTUNE_ROBOT" }> = [
  { value: "off", labelKey: "REMINDER_SOUND_AUTOTUNE_OFF" },
  { value: "natural", labelKey: "REMINDER_SOUND_AUTOTUNE_NATURAL" },
  { value: "robot", labelKey: "REMINDER_SOUND_AUTOTUNE_ROBOT" },
];

const AUTOTUNE_SCALES: ReadonlyArray<{ value: AutoTuneScale; labelKey: "REMINDER_SOUND_SCALE_C_MAJOR" | "REMINDER_SOUND_SCALE_CHROMATIC" }> = [
  { value: "C-major", labelKey: "REMINDER_SOUND_SCALE_C_MAJOR" },
  { value: "chromatic", labelKey: "REMINDER_SOUND_SCALE_CHROMATIC" },
];

export function ReminderSoundDialog({
  open,
  onOpenChange,
  slot = "reminder",
}: ReminderSoundDialogProps) {
  const isTimeupSlot = slot === "timeup";
  const db = useFirestore();
  const timer = useTimer();
  const { t, language } = useTranslation();
  const isEn = language === "en";
  const { toast } = useToast();
  const { readiness, enable, isRinging } = useAlarmAudio();

  const soundsQuery = useMemoFirebase(() => {
    if (!open || !db) return null;
    return collection(db, "timerSounds");
  }, [open, db]);
  const { data: savedSoundsRaw, isLoading: isLoadingSounds } = useCollection<CustomTimerSound>(soundsQuery);

  const savedSounds = useMemo(() => {
    return [...(savedSoundsRaw ?? [])]
      .filter((item) => (item.slot ?? "reminder") === slot)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }, [savedSoundsRaw, slot]);

  const [draft, setDraft] = useState<RawDraftAudio | null>(null);
  const [options, setOptions] = useState<AudioProcessOptions>(() =>
    isTimeupSlot ? { ...DEFAULT_TIMEUP_PROCESS_OPTIONS } : { ...DEFAULT_AUDIO_PROCESS_OPTIONS },
  );
  const [soundName, setSoundName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [inputLevel, setInputLevel] = useState(0);
  const [isDecoding, setIsDecoding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activePreviewKey, setActivePreviewKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const captureProcRef = useRef<ScriptProcessorNode | null>(null);
  const captureGainRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(16000);
  const usingNativeRecorderRef = useRef(false);
  const removeNativeRecListenerRef = useRef<(() => void) | null>(null);
  const stopPreviewRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recordStartedAtRef = useRef(0);
  const mountedRef = useRef(true);

  const processed: ProcessedAlarmAudio | null = useMemo(() => {
    if (!draft) return null;
    return processCustomAlarmAudio(draft.samples, draft.sampleRate, options);
  }, [draft, options]);

  const stopPreview = useCallback(() => {
    if (stopPreviewRef.current) {
      stopPreviewRef.current();
      stopPreviewRef.current = null;
    }
    setActivePreviewKey(null);
  }, []);

  const releaseRecordingResources = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (removeNativeRecListenerRef.current) {
      removeNativeRecListenerRef.current();
      removeNativeRecListenerRef.current = null;
    }
    if (captureProcRef.current) {
      captureProcRef.current.onaudioprocess = null;
      try {
        captureProcRef.current.disconnect();
      } catch {
        /* ignore */
      }
      captureProcRef.current = null;
    }
    if (captureSourceRef.current) {
      try {
        captureSourceRef.current.disconnect();
      } catch {
        /* ignore */
      }
      captureSourceRef.current = null;
    }
    if (captureGainRef.current) {
      try {
        captureGainRef.current.disconnect();
      } catch {
        /* ignore */
      }
      captureGainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    setInputLevel(0);
  }, []);

  const applyCapturedSamples = useCallback(
    (samples: Float32Array, sampleRate: number, sourceLabel: string) => {
      if (samples.length === 0) {
        setErrorMsg(isEn ? "No audio was captured. Please try again." : "未錄到任何音訊，請再試一次。");
        return;
      }
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        const abs = Math.abs(samples[i]);
        if (abs > peak) peak = abs;
      }
      if (peak < 0.005) {
        const msg = isEn
          ? "Recording is completely silent. Check microphone permissions or move closer to the mic."
          : "錄到的聲音幾乎是靜音，請確認麥克風沒有被遮住或權限是否正常。";
        setErrorMsg(msg);
        toast({ title: isEn ? "Silent recording" : "未偵測到人聲", description: msg, variant: "destructive" });
        return;
      }
      const previewSamples = samples.slice(0, Math.min(samples.length, sampleRate * 12));
      const rawWavBytes = encodeMonoWavPcm16(previewSamples, sampleRate);
      setOptions(
        isTimeupSlot ? { ...DEFAULT_TIMEUP_PROCESS_OPTIONS } : { ...DEFAULT_AUDIO_PROCESS_OPTIONS },
      );
      setDraft({
        samples,
        sampleRate,
        durationSec: samples.length / sampleRate,
        rawWavBytes,
        sourceLabel,
      });
      setSoundName((prev) => prev.trim() || sourceLabel.slice(0, SOUND_NAME_MAX_LENGTH));
    },
    [isEn, isTimeupSlot, toast],
  );

  const stopRecording = useCallback(() => {
    if (usingNativeRecorderRef.current) {
      usingNativeRecorderRef.current = false;
      releaseRecordingResources();
      if (mountedRef.current) {
        setIsRecording(false);
        setRecordingMs(0);
      }
      void stopNativeRecording().then((result) => {
        if (!mountedRef.current) return;
        if (!result || !result.audioBase64) {
          setErrorMsg(isEn ? "No audio was captured. Please try again." : "未錄到任何音訊，請再試一次。");
          return;
        }
        try {
          const wavBytes = base64ToUint8Array(result.audioBase64);
          const copy = new Uint8Array(wavBytes.byteLength);
          copy.set(wavBytes);
          const pcm = parseWavPcm(copy.buffer);
          const floats = new Float32Array(pcm.samples.length);
          for (let i = 0; i < pcm.samples.length; i++) {
            floats[i] = pcm.samples[i] / 32768;
          }
          applyCapturedSamples(
            floats,
            pcm.sampleRate,
            isTimeupSlot
              ? isEn
                ? "Time-up recording"
                : "時間到錄音"
              : isEn
                ? "3-min recording"
                : "3 分鐘錄音",
          );
        } catch {
          setErrorMsg(isEn ? "Failed to read recorded audio." : "讀取錄音檔失敗，請重試。");
        }
      });
      return;
    }

    const chunks = pcmChunksRef.current;
    const sampleRate = pcmSampleRateRef.current;
    pcmChunksRef.current = [];
    const hadWebCapture = captureCtxRef.current !== null || streamRef.current !== null;
    releaseRecordingResources();
    if (mountedRef.current) {
      setIsRecording(false);
      setRecordingMs(0);
    }

    if (hadWebCapture && chunks.length > 0 && mountedRef.current) {
      let totalLen = 0;
      for (const c of chunks) totalLen += c.length;
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      applyCapturedSamples(
        merged,
        sampleRate,
        isTimeupSlot
          ? isEn
            ? "Time-up recording"
            : "時間到錄音"
          : isEn
            ? "3-min recording"
            : "3 分鐘錄音",
      );
    }
  }, [applyCapturedSamples, isEn, isTimeupSlot, releaseRecordingResources]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPreview();
      stopRecording();
      releaseRecordingResources();
    };
  }, [releaseRecordingResources, stopPreview, stopRecording]);

  useEffect(() => {
    if (!open) {
      stopPreview();
      stopRecording();
    }
  }, [open, stopPreview, stopRecording]);

  // Options changed while previewing -> stop stale preview audio.
  useEffect(() => {
    if (activePreviewKey === "draft-processed") {
      stopPreview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);

  const loadDecodedBlob = useCallback(async (blob: Blob, sourceLabel: string) => {
    setIsDecoding(true);
    setErrorMsg(null);
    stopPreview();
    try {
      const decoded = await decodeAudioBlobToMono(blob);
      if (decoded.samples.length === 0) {
        throw new Error(isEn ? "Audio clip is empty" : "音檔內容為空");
      }
      // Keep up to 180s decoded for chorus start-offset picking when uploading full songs
      const maxDecoded = Math.min(decoded.samples.length, decoded.sampleRate * 180);
      const decodedSlice = decoded.samples.slice(0, maxDecoded);
      const previewSamples = decodedSlice.slice(0, Math.min(decodedSlice.length, decoded.sampleRate * 12));
      const rawWavBytes = encodeMonoWavPcm16(previewSamples, decoded.sampleRate);
      if (!mountedRef.current) return;
      setOptions(
        isTimeupSlot ? { ...DEFAULT_TIMEUP_PROCESS_OPTIONS } : { ...DEFAULT_AUDIO_PROCESS_OPTIONS },
      );
      setDraft({
        samples: decodedSlice,
        sampleRate: decoded.sampleRate,
        durationSec: decodedSlice.length / decoded.sampleRate,
        rawWavBytes,
        sourceLabel,
      });
      setSoundName((prev) => prev.trim() || sourceLabel.slice(0, SOUND_NAME_MAX_LENGTH));
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : isEn ? "Failed to decode audio" : "音檔解碼失敗";
      setErrorMsg(msg);
      toast({
        title: isEn ? "Could not read audio" : "無法讀取音檔",
        description: msg,
        variant: "destructive",
      });
    } finally {
      if (mountedRef.current) setIsDecoding(false);
    }
  }, [isEn, isTimeupSlot, stopPreview, toast]);

  const startRecording = async () => {
    triggerHaptic(8);
    setErrorMsg(null);
    stopPreview();

    // Path 1: Android Capacitor native AudioRecord (avoids WebView MediaRecorder & dual-permission bugs).
    if (isCapacitorNative()) {
      const nativeRes = await startNativeRecording();
      if (!mountedRef.current) {
        if (nativeRes.started) void stopNativeRecording();
        return;
      }
      if (nativeRes.denied) {
        const msg = isEn
          ? "Microphone permission was denied. Enable it in system settings or upload an audio file."
          : "尚未開啟麥克風權限，請到系統設定允許或改用上傳音檔。";
        setErrorMsg(msg);
        toast({ title: isEn ? "Permission denied" : "沒有麥克風權限", description: msg, variant: "destructive" });
        return;
      }
      if (nativeRes.started) {
        usingNativeRecorderRef.current = true;
        setRecordingMs(0);
        setIsRecording(true);
        removeNativeRecListenerRef.current = addNativeRecordingListener(
          ({ level, elapsedMs }) => {
            if (!mountedRef.current) return;
            setInputLevel(level);
            setRecordingMs(Math.min(elapsedMs, MAX_CUSTOM_SOUND_SECONDS * 1000));
          },
          () => {
            if (!mountedRef.current || !usingNativeRecorderRef.current) return;
            stopRecording();
          },
        );
        return;
      }
      // Fall through to Web PCM capture if running on an older APK shell (< 2.15.1)
    }

    // Path 2: Single-AudioContext Direct Float32 PCM capture (reliable across iOS Safari, Android Chrome & desktop).
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const msg = isEn
        ? "This browser does not support audio recording. Please upload an audio file instead."
        : "此瀏覽器不支援直接錄音，請改用「上傳音檔」。";
      setErrorMsg(msg);
      toast({ title: isEn ? "Recording unavailable" : "無法錄音", description: msg, variant: "destructive" });
      return;
    }

    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      const msg = isEn
        ? "Audio capture is not supported in this browser."
        : "此瀏覽器不支援音訊擷取，請改用「上傳音檔」。";
      setErrorMsg(msg);
      toast({ title: isEn ? "Recording unavailable" : "無法錄音", description: msg, variant: "destructive" });
      return;
    }

    // Create & resume AudioContext inside the user gesture BEFORE awaiting getUserMedia (required by iOS Safari).
    const ctx = new Ctor();
    captureCtxRef.current = ctx;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (constraintErr) {
        if (
          constraintErr instanceof Error &&
          (constraintErr.name === "OverconstrainedError" || constraintErr.name === "TypeError")
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        void ctx.close().catch(() => {});
        captureCtxRef.current = null;
        return;
      }

      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

      streamRef.current = stream;
      pcmChunksRef.current = [];
      pcmSampleRateRef.current = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      captureSourceRef.current = source;
      captureProcRef.current = processor;
      captureGainRef.current = silentGain;

      const maxSamples = Math.round(ctx.sampleRate * (MAX_CUSTOM_SOUND_SECONDS + 0.5));
      let collected = 0;

      processor.onaudioprocess = (event) => {
        if (!mountedRef.current || captureCtxRef.current !== ctx) return;
        const input = event.inputBuffer.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < input.length; i++) {
          const abs = Math.abs(input[i]);
          if (abs > peak) peak = abs;
        }
        setInputLevel(Math.min(1, peak * 2.5));

        if (collected < maxSamples) {
          const copy = new Float32Array(input.length);
          copy.set(input);
          pcmChunksRef.current.push(copy);
          collected += copy.length;
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      recordStartedAtRef.current = Date.now();
      setRecordingMs(0);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartedAtRef.current;
        setRecordingMs(Math.min(elapsed, MAX_CUSTOM_SOUND_SECONDS * 1000));
        if (elapsed >= MAX_CUSTOM_SOUND_SECONDS * 1000) {
          stopRecording();
        }
      }, 100);
    } catch (err) {
      pcmChunksRef.current = [];
      releaseRecordingResources();
      setIsRecording(false);
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? isEn
            ? "Microphone access blocked. Allow microphone permission or upload a file."
            : "麥克風存取被封鎖，請允許權限後重試（Android App 請更新至 v2.15.1 以上）。"
          : isEn
            ? "Could not start recording."
            : "無法啟動錄音，請確認裝置有麥克風或改用上傳音檔。";
      setErrorMsg(msg);
      toast({ title: isEn ? "Recording failed" : "錄音失敗", description: msg, variant: "destructive" });
    }
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      const msg = isEn ? "File exceeds 15 MB limit." : "音檔超過 15 MB 上限，請先裁切或壓縮。";
      setErrorMsg(msg);
      toast({ title: isEn ? "File too large" : "檔案過大", description: msg, variant: "destructive" });
      return;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "").trim() || (isEn ? "Uploaded sound" : "上傳音效");
    await loadDecodedBlob(file, baseName.slice(0, SOUND_NAME_MAX_LENGTH));
  };

  const togglePreviewBytes = (key: string, wavBytes: Uint8Array) => {
    triggerHaptic(6);
    if (activePreviewKey === key) {
      stopPreview();
      return;
    }
    stopPreview();
    if (isRinging) stopAlarm();
    setActivePreviewKey(key);
    stopPreviewRef.current = playPreviewWavBytes(wavBytes, () => {
      if (mountedRef.current) setActivePreviewKey(null);
    });
  };

  const handlePreviewDefaultBeep = async () => {
    triggerHaptic(6);
    stopPreview();
    if (isRinging) {
      stopAlarm();
      return;
    }
    if (readiness !== "ready") {
      const ok = await enable();
      if (!ok) return;
    }
    ringAlarm("reminder");
  };

  const handleSaveAndApply = async () => {
    setNameTouched(true);
    const trimmedName = soundName.trim();
    if (!db || !processed || !trimmedName) {
      if (!trimmedName) {
        setErrorMsg(isEn ? "Please enter a name for this sound." : "請輸入音效名稱。");
      }
      return;
    }

    triggerHaptic(10);
    setIsSaving(true);
    setErrorMsg(null);
    stopPreview();

    try {
      const now = Date.now();
      const id = `snd-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const payload: CustomTimerSound = {
        id,
        name: trimmedName.slice(0, SOUND_NAME_MAX_LENGTH),
        slot,
        mimeType: "audio/wav",
        audioBase64: processed.audioBase64,
        sampleRate: processed.sampleRate,
        durationMs: processed.durationMs,
        byteLength: processed.byteLength,
        processing: options,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, "timerSounds", id), payload);
      if (isTimeupSlot) {
        const currentList = timer.timeupSoundIds.map((existingId, i) => ({
          id: existingId,
          name: timer.timeupSoundNames[i] ?? `音效 ${i + 1}`,
        }));
        const nextList =
          currentList.length < MAX_TIMEUP_ROTATION_TRACKS
            ? [...currentList, { id: payload.id, name: payload.name }]
            : currentList;
        const applied = await timer.setTimeupSounds(nextList);
        if (!applied) {
          throw new Error(isEn ? "Sound saved but failed to add to playlist." : "音效已儲存，但加入輪播歌單失敗。");
        }
        toast({
          title: isEn ? "Added to time-up playlist" : "已儲存並加入輪播歌單",
          description: payload.name,
        });
      } else {
        const applied = await timer.setReminderSound({ id: payload.id, name: payload.name });
        if (!applied) {
          throw new Error(isEn ? "Sound saved but failed to activate." : "音效已儲存，但套用至全域設定失敗。");
        }
        toast({ title: t("REMINDER_SOUND_SAVED"), description: payload.name });
      }
      setDraft(null);
      setSoundName("");
      setNameTouched(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : isEn ? "Save failed" : "儲存失敗，請確認權限與網路";
      setErrorMsg(msg);
      toast({ title: isEn ? "Save failed" : "儲存失敗", description: msg, variant: "destructive" });
    } finally {
      if (mountedRef.current) setIsSaving(false);
    }
  };

  const handleApplySound = async (sound: { id: string; name: string } | null) => {
    triggerHaptic(6);
    setBusyId(sound?.id ?? "default");
    try {
      const ok = await timer.setReminderSound(sound);
      if (!ok) {
        throw new Error(isEn ? "Failed to update active sound." : "無法切換音效，請確認權限與網路。");
      }
      toast({
        title: isEn ? "Updated 3-min alert sound" : "已切換全體剩 3 分鐘音效",
        description: sound?.name ?? t("REMINDER_SOUND_DEFAULT"),
      });
    } catch (err) {
      toast({
        title: isEn ? "Switch failed" : "切換失敗",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const handleToggleTimeupTrack = async (sound: CustomTimerSound) => {
    triggerHaptic(6);
    setBusyId(sound.id);
    try {
      const currentList = timer.timeupSoundIds.map((existingId, i) => ({
        id: existingId,
        name: timer.timeupSoundNames[i] ?? `音效 ${i + 1}`,
      }));
      const exists = currentList.some((s) => s.id === sound.id);
      if (!exists && currentList.length >= MAX_TIMEUP_ROTATION_TRACKS) {
        toast({
          title: isEn
            ? `Playlist limit (${MAX_TIMEUP_ROTATION_TRACKS}) reached`
            : `輪播上限為 ${MAX_TIMEUP_ROTATION_TRACKS} 首`,
          variant: "destructive",
        });
        return;
      }
      const nextList = exists
        ? currentList.filter((s) => s.id !== sound.id)
        : [...currentList, { id: sound.id, name: sound.name }];
      const ok = await timer.setTimeupSounds(nextList);
      if (!ok) {
        throw new Error(isEn ? "Failed to update playlist." : "無法更新輪播歌單。");
      }
      toast({
        title: exists
          ? isEn
            ? "Removed from playlist"
            : "已移出輪播歌單"
          : isEn
            ? "Added to playlist"
            : "已加入輪播歌單",
        description: sound.name,
      });
    } catch (err) {
      toast({
        title: isEn ? "Update failed" : "更新失敗",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const handleResetTimeupDefault = async () => {
    triggerHaptic(6);
    setBusyId("timeup-default");
    try {
      const ok = await timer.setTimeupSounds([]);
      if (!ok) {
        throw new Error(isEn ? "Failed to reset default alarm." : "無法還原預設警報聲。");
      }
      toast({ title: isEn ? "Using default alarm" : "已還原系統預設警報聲" });
    } catch (err) {
      toast({
        title: isEn ? "Reset failed" : "還原失敗",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const handleDeleteSound = async (sound: CustomTimerSound) => {
    if (!db) return;
    triggerHaptic(8);
    setBusyId(sound.id);
    stopPreview();
    try {
      if (isTimeupSlot) {
        if (timer.timeupSoundIds.includes(sound.id)) {
          const nextList = timer.timeupSoundIds
            .map((existingId, i) => ({
              id: existingId,
              name: timer.timeupSoundNames[i] ?? `音效 ${i + 1}`,
            }))
            .filter((s) => s.id !== sound.id);
          const cleared = await timer.setTimeupSounds(nextList);
          if (!cleared) {
            throw new Error(isEn ? "Failed to remove from playlist before delete." : "無法先移出輪播歌單，已取消刪除。");
          }
        }
      } else if (timer.reminderSoundId === sound.id) {
        const cleared = await timer.setReminderSound(null);
        if (!cleared) {
          throw new Error(isEn ? "Failed to reset active sound before delete." : "無法先還原預設音效，已取消刪除。");
        }
      }
      await deleteDoc(doc(db, "timerSounds", sound.id));
      toast({ title: isEn ? "Deleted sound" : "已刪除音效", description: sound.name });
    } catch (err) {
      toast({
        title: isEn ? "Delete failed" : "刪除失敗",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const nameInvalid = nameTouched && !soundName.trim();
  const maxStartOffset = draft ? Math.max(0, Math.floor((draft.durationSec - 3) * 2) / 2) : 0;
  const dialogTitle = isTimeupSlot ? t("TIMEUP_SOUND_DIALOG_TITLE") : t("REMINDER_SOUND_DIALOG_TITLE");
  const dialogDesc = isTimeupSlot ? t("TIMEUP_SOUND_DIALOG_DESC") : t("REMINDER_SOUND_DIALOG_DESC");

  return (
    <ResponsiveSheetDialog
      open={open}
      onOpenChange={onOpenChange}
      title={dialogTitle}
      description={dialogDesc}
      maxWidthClass="max-w-lg"
      avoidKeyboard
    >
      <div className="space-y-4 max-h-[72vh] overflow-y-auto pr-0.5">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {dialogDesc}
        </p>

        {/* Section 1: Capture / Upload + DSP Studio */}
        <section className="rounded-2xl bg-surface-container-high/60 p-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <TonalPillButton
              type="button"
              data-testid="reminder-record-btn"
              variant={isRecording ? "tonal" : "primary"}
              disabled={isDecoding || isSaving}
              onClick={isRecording ? stopRecording : () => void startRecording()}
              className={cn(
                "min-h-11 w-full",
                isRecording && "bg-tonal-alert text-white dark:text-background hover:bg-tonal-alert/90",
              )}
            >
              {isRecording ? (
                <>
                  <Square className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    {t("REMINDER_SOUND_STOP_RECORD")} {(recordingMs / 1000).toFixed(1)}s
                  </span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("REMINDER_SOUND_RECORD")}</span>
                </>
              )}
            </TonalPillButton>

            <label
              className={cn(
                "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-surface-container px-4 text-sm font-medium text-foreground ring-1 ring-foreground/10 cursor-pointer",
                "transition-[background-color,transform] duration-150 hover:bg-surface-container-hover active:scale-[0.97] motion-reduce:transition-none",
                "focus-within:ring-2 focus-within:ring-tonal-primary",
                (isRecording || isDecoding || isSaving) && "opacity-50 pointer-events-none",
              )}
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("REMINDER_SOUND_UPLOAD")}</span>
              <input
                ref={fileInputRef}
                data-testid="reminder-upload-input"
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => void handleFileSelected(e)}
              />
            </label>
          </div>

          {isRecording && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>{isEn ? "Recording…" : "錄音中（最長 10 秒，到期自動停止）"}</span>
                <span>
                  {(recordingMs / 1000).toFixed(1)} / {MAX_CUSTOM_SOUND_SECONDS}.0s
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-container">
                <div
                  className="h-full w-full origin-left rounded-full bg-tonal-primary transition-transform duration-75 ease-out motion-reduce:transition-none"
                  style={{
                    transform: `scaleX(${Math.min(1, Math.max(0.04, inputLevel))})`,
                  }}
                />
              </div>
            </div>
          )}

          {isDecoding && (
            <p className="text-xs text-muted-foreground">
              {isEn ? "Decoding audio…" : "正在解碼並分析音訊…"}
            </p>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-tonal-alert">
              {errorMsg}
            </p>
          )}

          {draft && processed && (
            <div className="space-y-3.5 pt-1 border-t border-foreground/10">
              <div className="rounded-xl bg-surface-container px-3 py-2.5 space-y-2">
                <WaveformCanvas peaks={processed.peaks} />
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                  <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 font-medium text-foreground">
                    {formatSeconds(processed.durationMs)}
                  </span>
                  <span className="rounded-full bg-surface-container-high px-2.5 py-0.5">
                    {formatKb(processed.byteLength)}
                  </span>
                  <span className="rounded-full bg-surface-container-high px-2.5 py-0.5">
                    {(processed.sampleRate / 1000).toFixed(processed.sampleRate === 16000 ? 0 : 1)} kHz
                  </span>
                  {processed.trimmed && (
                    <span className="rounded-full bg-tonal-ok-soft px-2.5 py-0.5 font-medium text-tonal-on-ok-soft">
                      {isEn ? "Silence trimmed" : "已裁前後靜音"}
                    </span>
                  )}
                </div>
              </div>

              {draft.durationSec > MAX_CUSTOM_SOUND_SECONDS && (
                <div className="space-y-1.5 rounded-xl bg-surface-container px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                    <span className="font-medium text-foreground">{t("TIMEUP_SOUND_START_OFFSET")}</span>
                    <span className="text-muted-foreground">
                      {isEn
                        ? `From ${formatOffsetLabel(options.startOffsetSeconds ?? 0)} (10s clip)`
                        : `從 ${formatOffsetLabel(options.startOffsetSeconds ?? 0)} 起擷取 10 秒`}
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="sound-start-offset-slider"
                    min={0}
                    max={maxStartOffset}
                    step={0.5}
                    value={Math.min(maxStartOffset, options.startOffsetSeconds ?? 0)}
                    onChange={(e) => {
                      const nextOffset = Number(e.target.value);
                      setOptions((prev) => ({ ...prev, startOffsetSeconds: nextOffset }));
                    }}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>
              )}

              {/* Broadcast Vocal Polish Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={options.broadcastPolish}
                data-testid="reminder-polish-toggle"
                onClick={() => {
                  triggerHaptic(6);
                  setOptions((prev) => ({ ...prev, broadcastPolish: !prev.broadcastPolish }));
                }}
                className={cn(
                  "flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left cursor-pointer",
                  "transition-[background-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                  options.broadcastPolish
                    ? "bg-tonal-primary-soft/70 text-tonal-on-primary-soft"
                    : "bg-surface-container text-foreground",
                )}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{t("REMINDER_SOUND_POLISH")}</div>
                  <div className="text-xs opacity-80">{t("REMINDER_SOUND_POLISH_DESC")}</div>
                </div>
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full",
                    options.broadcastPolish ? "bg-tonal-primary" : "bg-foreground/25",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-150 ease-camp-enter motion-reduce:transition-none",
                      options.broadcastPolish ? "translate-x-6" : "translate-x-1",
                    )}
                  />
                </span>
              </button>

              {/* Auto-Tune Pitch Correction */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("REMINDER_SOUND_AUTOTUNE")}</span>
                </div>
                <div
                  role="group"
                  aria-label={t("REMINDER_SOUND_AUTOTUNE")}
                  data-testid="reminder-autotune-group"
                  className="grid grid-cols-3 gap-1.5"
                >
                  {AUTOTUNE_MODES.map((item) => {
                    const active = options.autoTune === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          triggerHaptic(6);
                          setOptions((prev) => ({ ...prev, autoTune: item.value }));
                        }}
                        className={cn(
                          "min-h-11 rounded-full text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                          active
                            ? "bg-tonal-primary text-tonal-on-primary"
                            : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                        )}
                      >
                        {t(item.labelKey)}
                      </button>
                    );
                  })}
                </div>

                {options.autoTune !== "off" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {AUTOTUNE_SCALES.map((scale) => {
                      const active = options.autoTuneScale === scale.value;
                      return (
                        <button
                          key={scale.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            triggerHaptic(6);
                            setOptions((prev) => ({ ...prev, autoTuneScale: scale.value }));
                          }}
                          className={cn(
                            "min-h-11 rounded-full text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                            active
                              ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                              : "bg-surface-container text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(scale.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* A/B Preview */}
              <div className="flex flex-wrap items-center gap-2">
                <TonalPillButton
                  type="button"
                  size="sm"
                  variant={activePreviewKey === "draft-processed" ? "tonal" : "soft"}
                  data-testid="reminder-preview-processed"
                  onClick={() => togglePreviewBytes("draft-processed", processed.wavBytes)}
                  className={cn(
                    "min-h-11 flex-1",
                    activePreviewKey === "draft-processed" && "bg-tonal-alert text-white dark:text-background hover:bg-tonal-alert/90",
                  )}
                >
                  {activePreviewKey === "draft-processed" ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>{t("REMINDER_SOUND_STOP_PREVIEW")}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("REMINDER_SOUND_PREVIEW_PROCESSED")}</span>
                    </>
                  )}
                </TonalPillButton>

                <TonalPillButton
                  type="button"
                  size="sm"
                  variant="tonal"
                  data-testid="reminder-preview-raw"
                  onClick={() => togglePreviewBytes("draft-raw", draft.rawWavBytes)}
                  className={cn(
                    "min-h-11",
                    activePreviewKey === "draft-raw" && "bg-tonal-alert text-white dark:text-background hover:bg-tonal-alert/90",
                  )}
                >
                  {activePreviewKey === "draft-raw" ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>{t("REMINDER_SOUND_STOP_PREVIEW")}</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("REMINDER_SOUND_PREVIEW_RAW")}</span>
                    </>
                  )}
                </TonalPillButton>

                <button
                  type="button"
                  onClick={() => {
                    stopPreview();
                    setDraft(null);
                    setErrorMsg(null);
                    setNameTouched(false);
                  }}
                  aria-label={t("REMINDER_SOUND_CLEAR_DRAFT")}
                  title={t("REMINDER_SOUND_CLEAR_DRAFT")}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-container text-muted-foreground hover:text-foreground hover:bg-surface-container-hover cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Name & Save */}
              <div className="space-y-2">
                <input
                  type="text"
                  data-testid="reminder-sound-name-input"
                  value={soundName}
                  maxLength={SOUND_NAME_MAX_LENGTH}
                  placeholder={t("REMINDER_SOUND_NAME_PLACEHOLDER")}
                  onBlur={() => setNameTouched(true)}
                  onChange={(e) => {
                    setSoundName(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  aria-invalid={nameInvalid}
                  className={cn(
                    "min-h-11 w-full rounded-xl border bg-background px-3.5 text-base md:text-sm text-foreground",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    nameInvalid ? "border-tonal-alert" : "border-input",
                  )}
                />
                {nameInvalid && (
                  <p className="text-xs text-tonal-alert">
                    {isEn ? "Name is required." : "請輸入音效名稱。"}
                  </p>
                )}

                <TonalPillButton
                  type="button"
                  data-testid="reminder-sound-save"
                  variant="primary"
                  disabled={isSaving}
                  onClick={() => void handleSaveAndApply()}
                  className="min-h-11 w-full"
                >
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isSaving ? (isEn ? "Saving…" : "儲存同步中…") : t("REMINDER_SOUND_SAVE_APPLY")}</span>
                </TonalPillButton>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Synced Sound Library */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold text-muted-foreground px-1">
            {isTimeupSlot ? t("TIMEUP_SOUND_LIST_TITLE") : t("REMINDER_SOUND_LIST_TITLE")}
          </h3>

          <div className="space-y-2">
            {/* Built-in default row */}
            {isTimeupSlot ? (
              <div
                data-testid="timeup-sound-item-default"
                className={cn(
                  "flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5",
                  timer.timeupSoundIds.length === 0
                    ? "bg-tonal-primary-soft/60 ring-1 ring-tonal-primary/30"
                    : "bg-surface-container-high/50",
                )}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">
                    {t("TIMEUP_SOUND_DEFAULT")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("TIMEUP_SOUND_DEFAULT_DESC")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {timer.timeupSoundIds.length === 0 ? (
                    <span className="inline-flex min-h-8 items-center rounded-full bg-tonal-primary px-3 text-xs font-semibold text-tonal-on-primary">
                      {t("REMINDER_SOUND_IN_USE")}
                    </span>
                  ) : (
                    <TonalPillButton
                      type="button"
                      size="sm"
                      variant="tonal"
                      disabled={busyId === "timeup-default"}
                      onClick={() => void handleResetTimeupDefault()}
                      className="min-h-11 sm:min-h-9"
                    >
                      {t("TIMEUP_SOUND_RESET_DEFAULT")}
                    </TonalPillButton>
                  )}
                </div>
              </div>
            ) : (
              <div
                data-testid="reminder-sound-item-default"
                className={cn(
                  "flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5",
                  !timer.reminderSoundId
                    ? "bg-tonal-primary-soft/60 ring-1 ring-tonal-primary/30"
                    : "bg-surface-container-high/50",
                )}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">
                    {t("REMINDER_SOUND_DEFAULT")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {isEn ? "Built-in short double beep" : "內建短雙聲嗶聲"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handlePreviewDefaultBeep()}
                    className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-full bg-surface-container text-foreground hover:bg-surface-container-hover cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                    aria-label={isEn ? "Preview default beep" : "試聽預設提示音"}
                  >
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {!timer.reminderSoundId ? (
                    <span className="inline-flex min-h-8 items-center rounded-full bg-tonal-primary px-3 text-xs font-semibold text-tonal-on-primary">
                      {t("REMINDER_SOUND_IN_USE")}
                    </span>
                  ) : (
                    <TonalPillButton
                      type="button"
                      size="sm"
                      variant="tonal"
                      disabled={busyId === "default"}
                      onClick={() => void handleApplySound(null)}
                      className="min-h-11 sm:min-h-9"
                    >
                      {t("REMINDER_SOUND_APPLY")}
                    </TonalPillButton>
                  )}
                </div>
              </div>
            )}

            {isLoadingSounds && (
              <p className="px-2 py-2 text-xs text-muted-foreground">
                {isEn ? "Loading saved sounds…" : "載入已儲存音效中…"}
              </p>
            )}

            {savedSounds.map((item) => {
              const rotationPos = isTimeupSlot ? timer.timeupSoundIds.indexOf(item.id) : -1;
              const active = isTimeupSlot
                ? rotationPos >= 0
                : timer.reminderSoundId === item.id;
              const previewing = activePreviewKey === `saved:${item.id}`;
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`reminder-sound-item-${item.id}`}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5",
                    active
                      ? "bg-tonal-primary-soft/60 ring-1 ring-tonal-primary/30"
                      : "bg-surface-container-high/50",
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-medium text-foreground truncate">
                      {item.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                      <span>{formatSeconds(item.durationMs)}</span>
                      {isTimeupSlot && rotationPos >= 0 && (
                        <span className="rounded-full bg-tonal-primary px-2 py-0.5 text-tonal-on-primary font-semibold">
                          {isEn ? `#${rotationPos + 1}` : `輪播第 ${rotationPos + 1} 首`}
                        </span>
                      )}
                      {item.processing?.broadcastPolish && (
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-foreground">
                          {isEn ? "Polished" : "人聲美化"}
                        </span>
                      )}
                      {item.processing?.autoTune === "natural" && (
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-foreground">
                          {t("REMINDER_SOUND_AUTOTUNE_NATURAL")}
                        </span>
                      )}
                      {item.processing?.autoTune === "robot" && (
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-foreground">
                          {t("REMINDER_SOUND_AUTOTUNE_ROBOT")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (previewing) {
                          stopPreview();
                          return;
                        }
                        try {
                          togglePreviewBytes(`saved:${item.id}`, base64ToUint8Array(item.audioBase64));
                        } catch {
                          toast({ title: isEn ? "Preview failed" : "試聽失敗", variant: "destructive" });
                        }
                      }}
                      className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-full bg-surface-container text-foreground hover:bg-surface-container-hover cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                      aria-label={previewing ? t("REMINDER_SOUND_STOP_PREVIEW") : `${item.name} 試聽`}
                    >
                      {previewing ? (
                        <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    {isTimeupSlot ? (
                      <TonalPillButton
                        type="button"
                        size="sm"
                        variant={active ? "soft" : "tonal"}
                        disabled={isBusy}
                        data-testid={`timeup-sound-toggle-${item.id}`}
                        onClick={() => void handleToggleTimeupTrack(item)}
                        className="min-h-11 sm:min-h-9"
                      >
                        {active ? t("TIMEUP_SOUND_REMOVE_ROTATION") : t("TIMEUP_SOUND_ADD_ROTATION")}
                      </TonalPillButton>
                    ) : active ? (
                      <span className="inline-flex min-h-8 items-center rounded-full bg-tonal-primary px-3 text-xs font-semibold text-tonal-on-primary">
                        {t("REMINDER_SOUND_IN_USE")}
                      </span>
                    ) : (
                      <TonalPillButton
                        type="button"
                        size="sm"
                        variant="tonal"
                        disabled={isBusy}
                        data-testid={`reminder-sound-select-${item.id}`}
                        onClick={() => void handleApplySound({ id: item.id, name: item.name })}
                        className="min-h-11 sm:min-h-9"
                      >
                        {t("REMINDER_SOUND_APPLY")}
                      </TonalPillButton>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      data-testid={`reminder-sound-delete-${item.id}`}
                      onClick={() => void handleDeleteSound(item)}
                      aria-label={`${t("REMINDER_SOUND_DELETE")} ${item.name}`}
                      className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-full bg-surface-container text-muted-foreground hover:text-tonal-alert hover:bg-tonal-alert-soft/60 cursor-pointer transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </ResponsiveSheetDialog>
  );
}
