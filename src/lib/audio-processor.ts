/**
 * 純 TypeScript 音訊處理引擎（無外部依賴，瀏覽器與 Node 單元測試結果一致）。
 *
 * 功能：
 *  1. 4 階 Butterworth 反混疊低通濾波 + 三次 Hermite 內插重採樣
 *  2. 廣播人聲美化（去直流、85Hz 高通、溫和向下雜訊門限、EQ、RMS 軟壓縮、響度正規化、淡入淡出）
 *  3. 真正的 TD-PSOLA（Pitch-Synchronous Overlap-Add）Auto-Tune 修音：
 *     嚴格有聲偵測 + 5 幀中位數濾波防八度跳動 + 聲門峰值同步視窗疊加 + 有聲／無聲邊界交叉淡化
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

function computeActiveSpeechRms(samples: Float32Array, sampleRate: number): number {
  const frameSize = Math.max(1, Math.round(sampleRate * 0.02));
  const frameCount = Math.floor(samples.length / frameSize);
  if (frameCount === 0) {
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) sumSq += samples[i] * samples[i];
    return Math.sqrt(sumSq / Math.max(1, samples.length));
  }
  const rmsList: number[] = [];
  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      sumSq += v * v;
    }
    rmsList.push(Math.sqrt(sumSq / frameSize));
  }
  rmsList.sort((a, b) => b - a);
  const topCount = Math.max(1, Math.ceil(rmsList.length * 0.4));
  let sum = 0;
  for (let i = 0; i < topCount; i++) sum += rmsList[i];
  return sum / topCount;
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

function lowPassCoeffs(sampleRate: number, cutoffHz: number, q = 0.707) {
  const w0 = (2 * Math.PI * Math.min(cutoffHz, sampleRate * 0.48)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cosW0) / 2 / a0,
    b1: (1 - cosW0) / a0,
    b2: (1 - cosW0) / 2 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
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

/**
 * 單聲道重採樣：降取樣前套 4 階 Butterworth 低通濾波防止高頻混疊，再以三次 Hermite 內插取樣。
 */
export function resampleMono(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (samples.length === 0 || fromRate <= 0 || toRate <= 0) return new Float32Array(0);
  if (Math.round(fromRate) === Math.round(toRate)) {
    return new Float32Array(samples);
  }

  let src = samples;
  if (toRate < fromRate) {
    const cutoff = 0.42 * toRate;
    const s1 = lowPassCoeffs(fromRate, cutoff, 0.5411961);
    const s2 = lowPassCoeffs(fromRate, cutoff, 1.306563);
    src = applyBiquad(src, s1.b0, s1.b1, s1.b2, s1.a1, s1.a2);
    src = applyBiquad(src, s2.b0, s2.b1, s2.b2, s2.a1, s2.a2);
  }

  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  const lastIdx = src.length - 1;

  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const t = pos - idx;

    const p0 = src[clamp(idx - 1, 0, lastIdx)];
    const p1 = src[clamp(idx, 0, lastIdx)];
    const p2 = src[clamp(idx + 1, 0, lastIdx)];
    const p3 = src[clamp(idx + 2, 0, lastIdx)];

    // Catmull-Rom / cubic Hermite interpolation
    const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
    const b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
    const c = -0.5 * p0 + 0.5 * p2;
    out[i] = ((a * t + b) * t + c) * t + p1;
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
 * 溫和向下雜訊門限（Soft Noise Expander）：低於人聲平均響度 -34 dB 的底噪平滑衰減最多 -12 dB。
 */
function applySoftNoiseExpander(samples: Float32Array, sampleRate: number): Float32Array {
  const speechRms = computeActiveSpeechRms(samples, sampleRate);
  if (speechRms < 1e-4) return new Float32Array(samples);

  const openThreshold = speechRms * Math.pow(10, -34 / 20);
  const minGain = Math.pow(10, -12 / 20); // -12 dB floor
  const attackCoeff = Math.exp(-1 / Math.max(1, 0.015 * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, 0.08 * sampleRate));
  const envCoeff = Math.exp(-1 / Math.max(1, 0.01 * sampleRate));

  const out = new Float32Array(samples.length);
  let env = 0;
  let gain = 1;

  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    env = envCoeff * env + (1 - envCoeff) * abs;
    const targetGain =
      env >= openThreshold
        ? 1
        : Math.max(minGain, env / Math.max(openThreshold, 1e-6));
    const coeff = targetGain > gain ? attackCoeff : releaseCoeff;
    gain = coeff * gain + (1 - coeff) * targetGain;
    out[i] = samples[i] * gain;
  }
  return out;
}

function applyRmsCompressor(
  samples: Float32Array,
  sampleRate: number,
  thresholdDb = -18,
  ratio = 2.5,
  attackMs = 12,
  releaseMs = 120,
): Float32Array {
  const out = new Float32Array(samples.length);
  const attackCoeff = Math.exp(-1 / Math.max(1, (attackMs / 1000) * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, (releaseMs / 1000) * sampleRate));
  const rmsWindowCoeff = Math.exp(-1 / Math.max(1, 0.015 * sampleRate));
  let rmsSq = 0;
  let gainEnv = 1;

  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    rmsSq = rmsWindowCoeff * rmsSq + (1 - rmsWindowCoeff) * x * x;
    const rmsDb = 20 * Math.log10(Math.max(Math.sqrt(rmsSq), 1e-6));

    let targetGainDb = 0;
    if (rmsDb > thresholdDb) {
      targetGainDb = (thresholdDb + (rmsDb - thresholdDb) / ratio) - rmsDb;
    }
    const targetGain = Math.pow(10, targetGainDb / 20);
    const coeff = targetGain < gainEnv ? attackCoeff : releaseCoeff;
    gainEnv = coeff * gainEnv + (1 - coeff) * targetGain;
    out[i] = x * gainEnv;
  }
  return out;
}

/**
 * 廣播人聲美化：去直流 → 85Hz 高通 → 溫和雜訊門限 → 平滑人聲 EQ → RMS 軟壓縮 → 上限 8x 響度正規化 → 淡入淡出。
 */
export function applyBroadcastVocalPolish(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0) return new Float32Array(0);

  let signal = removeDcOffset(samples);

  const hp = highPassCoeffs(sampleRate, 85, 0.707);
  signal = applyBiquad(signal, hp.b0, hp.b1, hp.b2, hp.a1, hp.a2);

  signal = applySoftNoiseExpander(signal, sampleRate);

  const mudCut = peakingEqCoeffs(sampleRate, 250, -1.5, 1.0);
  signal = applyBiquad(signal, mudCut.b0, mudCut.b1, mudCut.b2, mudCut.a1, mudCut.a2);

  const presence = peakingEqCoeffs(sampleRate, 2800, 2.5, 1.0);
  signal = applyBiquad(signal, presence.b0, presence.b1, presence.b2, presence.a1, presence.a2);

  signal = applyRmsCompressor(signal, sampleRate, -18, 2.5, 12, 120);

  // Normalize active speech RMS toward -15 dBFS, capped at 8x so quiet rooms never hiss loudly.
  const activeRms = computeActiveSpeechRms(signal, sampleRate);
  let peak = 0;
  for (let i = 0; i < signal.length; i++) {
    const abs = Math.abs(signal[i]);
    if (abs > peak) peak = abs;
  }

  const targetRms = Math.pow(10, -15 / 20); // ~0.178
  const rmsGain = activeRms > 1e-4 ? targetRms / activeRms : 1;
  const peakSafeGain = peak > 1e-4 ? 0.92 / peak : 1;
  const makeup = Math.min(8.0, Math.max(rmsGain, peakSafeGain * 0.72), peakSafeGain * 1.15);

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
  cmndfThreshold = 0.16,
): { hz: number; probability: number; cmndf: number } | null {
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxTau = Math.min(Math.floor(frame.length / 2), Math.floor(sampleRate / minHz));
  if (maxTau <= minTau + 2) return null;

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
    runningSum += sum;
    cmndf[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
  }

  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < cmndfThreshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) return null;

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
  const bestCmndf = cmndf[tauEstimate];
  return { hz, probability: clamp(1 - bestCmndf, 0, 1), cmndf: bestCmndf };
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

interface VoicedSegment {
  startFrame: number;
  endFrame: number; // inclusive
  startSample: number;
  endSample: number;
}

function trackPitchContour(
  samples: Float32Array,
  sampleRate: number,
  winSize: number,
  hopSize: number,
): { f0: Float32Array; segments: VoicedSegment[] } {
  const frameCount = Math.max(0, Math.floor((samples.length - winSize) / hopSize) + 1);
  const rawF0 = new Float32Array(frameCount);
  const frameBuf = new Float32Array(winSize);
  const speechRms = computeActiveSpeechRms(samples, sampleRate);
  const rmsGate = Math.max(0.018, speechRms * 0.16);

  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < winSize; i++) {
      const v = samples[start + i];
      frameBuf[i] = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / winSize);
    if (rms < rmsGate) continue;

    const pitch = detectPitchYin(frameBuf, sampleRate, 85, 520, 0.16);
    if (pitch) {
      rawF0[f] = pitch.hz;
    }
  }

  // 5-frame median filter on voiced frames removes single-frame octave jumps.
  const f0 = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    if (rawF0[f] <= 0) continue;
    const neighbors: number[] = [];
    for (let k = Math.max(0, f - 2); k <= Math.min(frameCount - 1, f + 2); k++) {
      if (rawF0[k] > 0) neighbors.push(rawF0[k]);
    }
    if (neighbors.length < 2) continue;
    neighbors.sort((a, b) => a - b);
    f0[f] = neighbors[Math.floor(neighbors.length / 2)];
  }

  // Group contiguous voiced frames and discard blips shorter than 3 frames (30ms).
  const segments: VoicedSegment[] = [];
  let i = 0;
  while (i < frameCount) {
    if (f0[i] <= 0) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < frameCount && f0[j + 1] > 0) j++;
    if (j - i + 1 >= 3) {
      const startSample = Math.max(0, i * hopSize);
      const endSample = Math.min(samples.length - 1, j * hopSize + winSize);
      segments.push({ startFrame: i, endFrame: j, startSample, endSample });
    } else {
      for (let k = i; k <= j; k++) f0[k] = 0;
    }
    i = j + 1;
  }

  return { f0, segments };
}

function interpolateF0AtSample(
  sampleIdx: number,
  seg: VoicedSegment,
  f0: Float32Array,
  winSize: number,
  hopSize: number,
): number {
  const halfWin = winSize * 0.5;
  const pos = clamp((sampleIdx - halfWin) / hopSize, seg.startFrame, seg.endFrame);
  const idx0 = Math.floor(pos);
  const idx1 = Math.min(seg.endFrame, idx0 + 1);
  const frac = pos - idx0;
  const v0 = f0[idx0] > 0 ? f0[idx0] : f0[seg.startFrame];
  const v1 = f0[idx1] > 0 ? f0[idx1] : v0;
  return v0 + (v1 - v0) * frac;
}

function extractPitchMarks(
  samples: Float32Array,
  sampleRate: number,
  seg: VoicedSegment,
  f0: Float32Array,
  winSize: number,
  hopSize: number,
): number[] {
  const marks: number[] = [];
  let cursor = seg.startSample;
  const initT0 = sampleRate / Math.max(85, f0[seg.startFrame]);
  const initSearchEnd = Math.min(seg.endSample, Math.floor(seg.startSample + initT0));
  let bestPeakIdx = cursor;
  let bestVal = -Infinity;
  for (let i = seg.startSample; i <= initSearchEnd; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > bestVal) {
      bestVal = abs;
      bestPeakIdx = i;
    }
  }
  cursor = bestPeakIdx;
  marks.push(cursor);

  while (cursor < seg.endSample) {
    const localHz = Math.max(85, interpolateF0AtSample(cursor, seg, f0, winSize, hopSize));
    const T0 = sampleRate / localHz;
    const expected = cursor + T0;
    if (expected >= seg.endSample) break;

    const radius = Math.max(2, Math.floor(T0 * 0.25));
    const lo = Math.max(cursor + Math.floor(T0 * 0.5), Math.floor(expected - radius));
    const hi = Math.min(seg.endSample, Math.ceil(expected + radius));
    if (lo > hi) break;

    let bestIdx = Math.round(expected);
    let maxVal = -Infinity;
    for (let i = lo; i <= hi; i++) {
      // Match positive glottal peaks consistently to preserve waveform phase across marks.
      if (samples[i] > maxVal) {
        maxVal = samples[i];
        bestIdx = i;
      }
    }
    marks.push(bestIdx);
    cursor = bestIdx;
  }

  return marks;
}

/**
 * TD-PSOLA Auto-Tune 音高修正：
 * 僅在嚴格有聲段執行聲門峰值同步的 2-週期 Hann 視窗重疊相加，
 * 輔音與靜音原樣保留並於邊界做 10ms 交叉淡化，避免破音、電音卡頓與共振峰失真。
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

  const winSize = Math.max(256, Math.round(sampleRate * 0.03)); // 30ms
  const hopSize = Math.max(64, Math.round(sampleRate * 0.01)); // 10ms
  if (samples.length < winSize) {
    return { samples: new Float32Array(samples), medianHz: null };
  }

  const { f0, segments } = trackPitchContour(samples, sampleRate, winSize, hopSize);
  const allVoiced: number[] = [];
  for (let i = 0; i < f0.length; i++) {
    if (f0[i] > 0) allVoiced.push(f0[i]);
  }
  let medianHz: number | null = null;
  if (allVoiced.length > 0) {
    allVoiced.sort((a, b) => a - b);
    const mid = Math.floor(allVoiced.length / 2);
    medianHz =
      allVoiced.length % 2 === 0 ? (allVoiced[mid - 1] + allVoiced[mid]) / 2 : allVoiced[mid];
  }

  const output = new Float32Array(samples);
  if (segments.length === 0) {
    return { samples: output, medianHz };
  }

  const strength = mode === "robot" ? 1.0 : 0.6;
  const smoothAlpha = mode === "robot" ? 0.85 : 0.35;
  const boundaryFade = Math.max(1, Math.round(sampleRate * 0.01)); // 10ms crossfade

  for (const seg of segments) {
    const marks = extractPitchMarks(samples, sampleRate, seg, f0, winSize, hopSize);
    if (marks.length < 3) continue;

    const segLen = seg.endSample - seg.startSample + 1;
    const synthAcc = new Float32Array(segLen);
    const weightAcc = new Float32Array(segLen);

    let markIdx = 0;
    let tSynth = marks[0];
    let smoothedRatio = 1.0;

    while (tSynth <= seg.endSample) {
      while (markIdx + 1 < marks.length && Math.abs(marks[markIdx + 1] - tSynth) < Math.abs(marks[markIdx] - tSynth)) {
        markIdx++;
      }
      const tAnalysis = marks[markIdx];
      const localHz = Math.max(85, interpolateF0AtSample(tAnalysis, seg, f0, winSize, hopSize));
      const targetHz = snapFrequencyToScale(localHz, scale, strength);
      const rawRatio = clamp(targetHz / localHz, 0.8, 1.25); // ±4 semitones max
      smoothedRatio = smoothedRatio + (rawRatio - smoothedRatio) * smoothAlpha;

      const synthHz = clamp(localHz * smoothedRatio, 80, 560);
      const analysisPeriod = Math.max(8, Math.round(sampleRate / localHz));
      const synthPeriod = Math.max(8, sampleRate / synthHz);

      // Extract a 2-period Hann-windowed grain centered on analysis pitch mark `tAnalysis`.
      const halfGrain = analysisPeriod;
      const grainLen = halfGrain * 2 + 1;
      for (let g = -halfGrain; g <= halfGrain; g++) {
        const srcIdx = tAnalysis + g;
        const dstIdx = Math.round(tSynth) + g;
        if (srcIdx < 0 || srcIdx >= samples.length) continue;
        if (dstIdx < seg.startSample || dstIdx > seg.endSample) continue;
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * (g + halfGrain)) / (grainLen - 1)));
        const localDst = dstIdx - seg.startSample;
        synthAcc[localDst] += samples[srcIdx] * w;
        weightAcc[localDst] += w;
      }

      tSynth += synthPeriod;
    }

    for (let k = 0; k < segLen; k++) {
      const dstIdx = seg.startSample + k;
      const w = weightAcc[k];
      if (w <= 1e-4) continue;
      const tunedSample = synthAcc[k] / w;
      let mix = 1;
      if (k < boundaryFade) mix = k / boundaryFade;
      else if (k >= segLen - boundaryFade) mix = (segLen - 1 - k) / boundaryFade;
      output[dstIdx] = softLimit(samples[dstIdx] * (1 - mix) + tunedSample * mix, 0.85, 0.96);
    }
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
 * 處理自訂提醒／輪播音效，輸出符合 Firestore 容量上限的單聲道 16-bit PCM WAV。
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
 * 瀏覽器端解碼上傳的音訊 Blob，混成單聲道 Float32Array。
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
