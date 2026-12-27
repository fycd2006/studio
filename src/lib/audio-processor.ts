/**
 * 純 TypeScript 音訊處理引擎（無外部依賴，瀏覽器與 Node 單元測試結果一致）。
 *
 * 功能：
 *  1. 降取樣、前後靜音自動裁切
 *  2. 廣播人聲美化（去直流、100Hz 高通降噪、EQ 人聲增強、軟膝壓縮器、-1 dBFS 正規化、淡入淡出）
 *  3. YIN 音高偵測 + Auto-Tune 音階吸附修音（自然修音 / 電音感，支援 C 大調 / 半音階）
 *  4. 編碼為單聲道 16-bit PCM WAV 並保證 base64 <= 330 KB（供 Firestore 單文件同步）
 */
import { encodeMonoWavPcm16, uint8ArrayToBase64 } from "@/lib/alarm-wav";
import {
  MAX_CUSTOM_SOUND_BASE64_CHARS,
  MAX_CUSTOM_SOUND_SECONDS,
  MIN_CUSTOM_SOUND_MS,
  type AudioProcessOptions,
  type AutoTuneMode,
  type AutoTuneScale,
  type ProcessedAlarmAudio,
} from "@/types/timer-sound";

const C_MAJOR_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function softLimit(sample: number, threshold = 0.85, ceiling = 0.96): number {
  const abs = Math.abs(sample);
  if (abs <= threshold) return sample;
  const excess = (abs - threshold) / (ceiling - threshold);
  const compressed = threshold + (ceiling - threshold) * Math.tanh(excess);
  return sample < 0 ? -compressed : compressed;
}

function removeDcOffset(samples: Float32Array): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  const mean = sum / samples.length;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = samples[i] - mean;
  }
  return out;
}

function applyFades(samples: Float32Array, sampleRate: number, fadeInMs = 15, fadeOutMs = 40): void {
  const fadeIn = Math.min(Math.floor(samples.length / 2), Math.round((fadeInMs / 1000) * sampleRate));
  const fadeOut = Math.min(Math.floor(samples.length / 2), Math.round((fadeOutMs / 1000) * sampleRate));
  for (let i = 0; i < fadeIn; i++) {
    samples[i] *= i / fadeIn;
  }
  for (let i = 0; i < fadeOut; i++) {
    const idx = samples.length - 1 - i;
    samples[idx] *= i / fadeOut;
  }
}

/**
 * 單聲道重採樣：降取樣前先套 3-tap 低通濾波減少混疊，再做線性內插。
 */
export function resampleMono(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (samples.length === 0 || fromRate <= 0 || toRate <= 0) return new Float32Array(0);
  if (Math.round(fromRate) === Math.round(toRate)) {
    return new Float32Array(samples);
  }

  let src = samples;
  if (toRate < fromRate) {
    const filtered = new Float32Array(samples.length);
    filtered[0] = samples[0];
    for (let i = 1; i < samples.length - 1; i++) {
      filtered[i] = 0.25 * samples[i - 1] + 0.5 * samples[i] + 0.25 * samples[i + 1];
    }
    if (samples.length > 1) {
      filtered[samples.length - 1] = samples[samples.length - 1];
    }
    src = filtered;
  }

  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = src[Math.min(idx, src.length - 1)];
    const s1 = src[Math.min(idx + 1, src.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * 自動裁切前後靜音（20ms RMS 視窗，保留 80ms 前置與 150ms 尾韻）。
 */
export function trimSilence(
  samples: Float32Array,
  sampleRate: number,
): { samples: Float32Array; trimmed: boolean } {
  if (samples.length === 0 || sampleRate <= 0) {
    return { samples: new Float32Array(samples), trimmed: false };
  }

  const frameSize = Math.max(1, Math.round(sampleRate * 0.02));
  const frameCount = Math.floor(samples.length / frameSize);
  if (frameCount < 2) {
    return { samples: new Float32Array(samples), trimmed: false };
  }

  const rmsValues = new Float32Array(frameCount);
  let peakRms = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    rmsValues[f] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  const threshold = Math.max(0.008, peakRms * 0.016);
  let firstActive = -1;
  let lastActive = -1;
  for (let f = 0; f < frameCount; f++) {
    if (rmsValues[f] >= threshold) {
      if (firstActive === -1) firstActive = f;
      lastActive = f;
    }
  }

  if (firstActive === -1 || lastActive === -1) {
    return { samples: new Float32Array(samples), trimmed: false };
  }

  const preRoll = Math.round(sampleRate * 0.08);
  const tailRoll = Math.round(sampleRate * 0.15);
  const startIdx = Math.max(0, firstActive * frameSize - preRoll);
  const endIdx = Math.min(samples.length, (lastActive + 1) * frameSize + tailRoll);
  const trimmedLen = endIdx - startIdx;
  const minSamples = Math.round((MIN_CUSTOM_SOUND_MS / 1000) * sampleRate);

  if (trimmedLen < minSamples || trimmedLen >= samples.length - frameSize) {
    return { samples: new Float32Array(samples), trimmed: false };
  }

  return {
    samples: samples.slice(startIdx, endIdx),
    trimmed: startIdx > 0 || endIdx < samples.length,
  };
}

/**
 * Direct Form II Transposed 雙二階濾波器（Biquad）。
 */
export function applyBiquad(
  samples: Float32Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
): Float32Array {
  const out = new Float32Array(samples.length);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    out[i] = y;
  }
  return out;
}

function highPassCoeffs(sampleRate: number, cutoffHz: number, q = 0.707) {
  const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW0) / 2 / a0,
    b1: -(1 + cosW0) / a0,
    b2: (1 + cosW0) / 2 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function peakingEqCoeffs(sampleRate: number, freqHz: number, gainDb: number, q = 1.0) {
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a = Math.pow(10, gainDb / 40);
  const a0 = 1 + alpha / a;
  return {
    b0: (1 + alpha * a) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * a) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / a) / a0,
  };
}

function applySoftCompressor(
  samples: Float32Array,
  sampleRate: number,
  thresholdDb = -16,
  ratio = 3.5,
  attackMs = 8,
  releaseMs = 90,
): Float32Array {
  const out = new Float32Array(samples.length);
  const attackCoeff = Math.exp(-1 / Math.max(1, (attackMs / 1000) * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, (releaseMs / 1000) * sampleRate));
  let env = 0;

  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    const coeff = abs > env ? attackCoeff : releaseCoeff;
    env = coeff * env + (1 - coeff) * abs;

    const envDb = 20 * Math.log10(Math.max(env, 1e-6));
    let gainDb = 0;
    if (envDb > thresholdDb) {
      gainDb = (thresholdDb + (envDb - thresholdDb) / ratio) - envDb;
    }
    const gain = Math.pow(10, gainDb / 20);
    out[i] = samples[i] * gain;
  }
  return out;
}

/**
 * 廣播人聲美化：去直流 → 100Hz 高通降噪 → 280Hz 去悶 → 3kHz 人聲清晰度增強 → 軟壓縮 → -1 dBFS 正規化 → 淡入淡出。
 */
export function applyBroadcastVocalPolish(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0) return new Float32Array(0);

  let signal = removeDcOffset(samples);

  const hp = highPassCoeffs(sampleRate, 100, 0.707);
  signal = applyBiquad(signal, hp.b0, hp.b1, hp.b2, hp.a1, hp.a2);

  const mudCut = peakingEqCoeffs(sampleRate, 280, -2.0, 1.0);
  signal = applyBiquad(signal, mudCut.b0, mudCut.b1, mudCut.b2, mudCut.a1, mudCut.a2);

  const presence = peakingEqCoeffs(sampleRate, 3000, 3.5, 1.1);
  signal = applyBiquad(signal, presence.b0, presence.b1, presence.b2, presence.a1, presence.a2);

  signal = applySoftCompressor(signal, sampleRate, -16, 3.5, 8, 90);

  let peak = 0;
  for (let i = 0; i < signal.length; i++) {
    const abs = Math.abs(signal[i]);
    if (abs > peak) peak = abs;
  }

  const targetPeak = Math.pow(10, -1 / 20); // ~0.891 (-1 dBFS)
  const makeup = peak > 1e-4 ? Math.min(18, targetPeak / peak) : 1;
  for (let i = 0; i < signal.length; i++) {
    signal[i] = softLimit(signal[i] * makeup, 0.85, 0.96);
  }

  applyFades(signal, sampleRate, 15, 40);
  return signal;
}

/**
 * YIN 音高偵測（回傳基頻 Hz 與信心值，無明顯週期性時回傳 null）。
 */
export function detectPitchYin(
  frame: Float32Array,
  sampleRate: number,
  minHz = 85,
  maxHz = 520,
): { hz: number; probability: number } | null {
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxTau = Math.min(Math.floor(frame.length / 2), Math.floor(sampleRate / minHz));
  if (maxTau <= minTau + 2) return null;

  const diff = new Float32Array(maxTau + 1);
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;

  const windowLen = frame.length - maxTau;
  if (windowLen <= 0) return null;

  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < windowLen; i++) {
      const delta = frame[i] - frame[i + tau];
      sum += delta * delta;
    }
    diff[tau] = sum;
    runningSum += sum;
    cmndf[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
  }

  const threshold = 0.22;
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) {
    let bestTau = minTau;
    let bestVal = cmndf[minTau];
    for (let tau = minTau + 1; tau <= maxTau; tau++) {
      if (cmndf[tau] < bestVal) {
        bestVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (bestVal > 0.35) return null;
    tauEstimate = bestTau;
  }

  let betterTau = tauEstimate;
  if (tauEstimate > minTau && tauEstimate < maxTau) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const hz = sampleRate / betterTau;
  if (!Number.isFinite(hz) || hz < minHz * 0.9 || hz > maxHz * 1.1) return null;
  const probability = clamp(1 - cmndf[tauEstimate], 0, 1);
  return { hz, probability };
}

/**
 * 將頻率吸附到目標音階（依 strength 在原音高與最近音階音高之間內插）。
 */
export function snapFrequencyToScale(hz: number, scale: AutoTuneScale, strength: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return hz;
  const midi = 69 + 12 * Math.log2(hz / 440);
  let nearestMidi = Math.round(midi);

  if (scale === "C-major") {
    let bestDist = Infinity;
    const base = Math.floor(midi) - 2;
    for (let candidate = base; candidate <= base + 4; candidate++) {
      const pitchClass = ((candidate % 12) + 12) % 12;
      if (!C_MAJOR_PITCH_CLASSES.has(pitchClass)) continue;
      const dist = Math.abs(candidate - midi);
      if (dist < bestDist) {
        bestDist = dist;
        nearestMidi = candidate;
      }
    }
  }

  const targetMidi = midi + (nearestMidi - midi) * clamp(strength, 0, 1);
  return 440 * Math.pow(2, (targetMidi - 69) / 12);
}

/**
 * Auto-Tune 音高修正（週期同步視窗重採樣 + Hann 疊加，保持時長不變）。
 */
export function applyAutoTune(
  samples: Float32Array,
  sampleRate: number,
  mode: Exclude<AutoTuneMode, "off">,
  scale: AutoTuneScale,
): { samples: Float32Array; medianHz: number | null } {
  if (samples.length === 0 || sampleRate <= 0) {
    return { samples: new Float32Array(samples), medianHz: null };
  }

  const frameSize = Math.max(256, Math.round(sampleRate * 0.04)); // 40ms
  const hopSize = Math.max(64, Math.round(sampleRate * 0.01)); // 10ms
  if (samples.length < frameSize) {
    return { samples: new Float32Array(samples), medianHz: null };
  }

  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  const output = new Float32Array(samples.length);
  const weightSum = new Float32Array(samples.length);
  const frameBuf = new Float32Array(frameSize);
  const detectedHzList: number[] = [];

  const strength = mode === "robot" ? 1.0 : 0.58;
  const smoothAlpha = mode === "robot" ? 0.85 : 0.35;
  let smoothedRatio = 1.0;

  // Read head phase preserved across voiced frames for smooth pitch shifting without clicks.
  let readPhase = 0;

  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      frameBuf[i] = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    const pitch = rms > 0.015 ? detectPitchYin(frameBuf, sampleRate) : null;

    if (pitch) {
      detectedHzList.push(pitch.hz);
      const targetHz = snapFrequencyToScale(pitch.hz, scale, strength);
      const rawRatio = clamp(targetHz / pitch.hz, 0.75, 1.35);
      smoothedRatio = smoothedRatio + (rawRatio - smoothedRatio) * smoothAlpha;

      const period = clamp(sampleRate / pitch.hz, sampleRate / 520, sampleRate / 85);
      const center = frameSize * 0.5;
      for (let i = 0; i < frameSize; i++) {
        // Shift around frame center, wrapping cleanly across integer pitch periods inside the frame.
        let pos = center + (i - center) * smoothedRatio + readPhase;
        while (pos < 0) pos += period;
        while (pos >= frameSize - 1) pos -= period;

        const idx = Math.floor(pos);
        const frac = pos - idx;
        const sample =
          frameBuf[idx] + (frameBuf[Math.min(idx + 1, frameSize - 1)] - frameBuf[idx]) * frac;
        const w = hann[i];
        output[start + i] += sample * w * w;
        weightSum[start + i] += w * w;
      }

      readPhase = (readPhase + hopSize * (smoothedRatio - 1)) % period;
      if (readPhase < 0) readPhase += period;
    } else {
      smoothedRatio = smoothedRatio + (1.0 - smoothedRatio) * 0.25;
      readPhase = 0;
      for (let i = 0; i < frameSize; i++) {
        const w = hann[i];
        output[start + i] += frameBuf[i] * w * w;
        weightSum[start + i] += w * w;
      }
    }
  }

  for (let i = 0; i < output.length; i++) {
    if (weightSum[i] > 1e-4) {
      output[i] = softLimit(output[i] / weightSum[i], 0.85, 0.96);
    } else {
      output[i] = samples[i];
    }
  }

  let medianHz: number | null = null;
  if (detectedHzList.length > 0) {
    detectedHzList.sort((a, b) => a - b);
    const mid = Math.floor(detectedHzList.length / 2);
    medianHz =
      detectedHzList.length % 2 === 0
        ? (detectedHzList[mid - 1] + detectedHzList[mid]) / 2
        : detectedHzList[mid];
  }

  return { samples: output, medianHz };
}

/**
 * 產生波形預覽條高度（正規化至 0..1）。
 */
export function computeWaveformPeaks(samples: Float32Array, barCount = 48): number[] {
  const safeCount = Math.max(8, barCount);
  if (samples.length === 0) return Array.from({ length: safeCount }, () => 0);

  const blockSize = Math.max(1, Math.floor(samples.length / safeCount));
  const raw: number[] = [];
  let maxPeak = 0;
  for (let i = 0; i < safeCount; i++) {
    const start = i * blockSize;
    const end = i === safeCount - 1 ? samples.length : Math.min(samples.length, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > peak) peak = abs;
    }
    raw.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak < 1e-4) return raw.map(() => 0.08);
  return raw.map((p) => clamp(p / maxPeak, 0.06, 1));
}

function finalizeToWav(
  working: Float32Array,
  sourceRate: number,
  targetRate: number,
  options: AudioProcessOptions,
): {
  wavBytes: Uint8Array;
  audioBase64: string;
  processed: Float32Array;
  detectedMedianHz: number | null;
} {
  let signal = resampleMono(working, sourceRate, targetRate);

  if (options.broadcastPolish) {
    signal = applyBroadcastVocalPolish(signal, targetRate);
  } else {
    // 音樂模式不做語音 EQ 與裁靜音，但仍做溫和響度正規化至 -1 dBFS 與首尾淡入淡出
    signal = removeDcOffset(signal);
    let peak = 0;
    for (let i = 0; i < signal.length; i++) {
      const abs = Math.abs(signal[i]);
      if (abs > peak) peak = abs;
    }
    const targetPeak = Math.pow(10, -1 / 20);
    const gain = peak > 1e-4 ? Math.min(12, targetPeak / peak) : 1;
    for (let i = 0; i < signal.length; i++) {
      signal[i] = softLimit(signal[i] * gain, 0.85, 0.96);
    }
    applyFades(signal, targetRate, 15, 40);
  }

  let detectedMedianHz: number | null = null;
  if (options.autoTune !== "off") {
    const tuned = applyAutoTune(signal, targetRate, options.autoTune, options.autoTuneScale);
    signal = tuned.samples;
    detectedMedianHz = tuned.medianHz;
    for (let i = 0; i < signal.length; i++) {
      signal[i] = softLimit(signal[i], 0.85, 0.96);
    }
    applyFades(signal, targetRate, 10, 30);
  }

  const wavBytes = encodeMonoWavPcm16(signal, targetRate);
  const audioBase64 = uint8ArrayToBase64(wavBytes);
  return { wavBytes, audioBase64, processed: signal, detectedMedianHz };
}

/**
 * 處理自訂 3 分鐘提醒音效，輸出符合 Firestore 容量上限的單聲道 16-bit PCM WAV。
 */
export function processCustomAlarmAudio(
  inputMono: Float32Array,
  inputSampleRate: number,
  options: AudioProcessOptions,
): ProcessedAlarmAudio {
  const safeRate = Math.max(8000, Math.round(inputSampleRate || 16000));
  const sanitized = new Float32Array(inputMono.length);
  for (let i = 0; i < inputMono.length; i++) {
    sanitized[i] = Number.isFinite(inputMono[i]) ? inputMono[i] : 0;
  }

  const rawOffsetSec = options.startOffsetSeconds ?? 0;
  const startSample =
    Number.isFinite(rawOffsetSec) && rawOffsetSec > 0
      ? Math.min(Math.max(0, sanitized.length - 1), Math.round(rawOffsetSec * safeRate))
      : 0;
  const sliced = startSample > 0 ? sanitized.slice(startSample) : sanitized;

  const trimmedResult = options.broadcastPolish
    ? trimSilence(sliced, safeRate)
    : { samples: sliced, trimmed: false };

  const maxInputSamples = safeRate * MAX_CUSTOM_SOUND_SECONDS;
  const capped =
    trimmedResult.samples.length > maxInputSamples
      ? trimmedResult.samples.slice(0, maxInputSamples)
      : trimmedResult.samples;

  const durationSec = capped.length / safeRate;
  let targetRate = durationSec <= 7.0 ? 16000 : 11025;

  let result = finalizeToWav(capped, safeRate, targetRate, options);

  if (result.audioBase64.length > MAX_CUSTOM_SOUND_BASE64_CHARS && targetRate !== 11025) {
    targetRate = 11025;
    result = finalizeToWav(capped, safeRate, targetRate, options);
  }

  if (result.audioBase64.length > MAX_CUSTOM_SOUND_BASE64_CHARS) {
    const maxBytes = Math.floor((MAX_CUSTOM_SOUND_BASE64_CHARS * 3) / 4) - 44;
    const maxSamples = Math.max(1, Math.floor(maxBytes / 2));
    const trimmedOut = result.processed.slice(0, maxSamples);
    applyFades(trimmedOut, targetRate, 5, 30);
    const wavBytes = encodeMonoWavPcm16(trimmedOut, targetRate);
    result = {
      wavBytes,
      audioBase64: uint8ArrayToBase64(wavBytes),
      processed: trimmedOut,
      detectedMedianHz: result.detectedMedianHz,
    };
  }

  return {
    wavBytes: result.wavBytes,
    audioBase64: result.audioBase64,
    sampleRate: targetRate,
    durationMs: Math.round((result.processed.length / targetRate) * 1000),
    byteLength: result.wavBytes.byteLength,
    peaks: computeWaveformPeaks(result.processed, 48),
    trimmed: trimmedResult.trimmed,
    detectedMedianHz: result.detectedMedianHz,
  };
}

/**
 * 瀏覽器端解碼上傳或錄音取得的音訊 Blob，混成單聲道 Float32Array。
 */
export async function decodeAudioBlobToMono(
  blob: Blob,
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    throw new Error("此瀏覽器不支援音訊解碼");
  }

  const ctx = new Ctor();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const length = audioBuffer.length;
    const channels = audioBuffer.numberOfChannels;
    const mono = new Float32Array(length);

    if (channels === 1) {
      mono.set(audioBuffer.getChannelData(0));
    } else {
      for (let ch = 0; ch < channels; ch++) {
        const data = audioBuffer.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          mono[i] += data[i] / channels;
        }
      }
    }

    return { samples: mono, sampleRate: audioBuffer.sampleRate };
  } finally {
    void ctx.close().catch(() => {});
  }
}
