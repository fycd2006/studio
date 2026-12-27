import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  base64ToUint8Array,
  encodeMonoWavPcm16,
  parseWavPcm,
  uint8ArrayToBase64,
} from "../../src/lib/alarm-wav";
import {
  applyAutoTune,
  applyBroadcastVocalPolish,
  detectPitchYin,
  processCustomAlarmAudio,
  trimSilence,
} from "../../src/lib/audio-processor";
import { MAX_CUSTOM_SOUND_BASE64_CHARS } from "../../src/types/timer-sound";

function synthSine(hz: number, sampleRate: number, durationSec: number, amp = 0.5): Float32Array {
  const len = Math.round(sampleRate * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  }
  return out;
}

function synthHarmonicVoice(hz: number, sampleRate: number, durationSec: number, amp = 0.5): Float32Array {
  const len = Math.round(sampleRate * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    out[i] =
      amp *
      (0.65 * Math.sin(2 * Math.PI * hz * t) +
        0.25 * Math.sin(2 * Math.PI * hz * 2 * t) +
        0.1 * Math.sin(2 * Math.PI * hz * 3 * t));
  }
  return out;
}

describe("音訊編解碼與自動調音處理", () => {
  it("encodeMonoWavPcm16 與 Base64 可完整來回還原", () => {
    const sr = 16000;
    const tone = synthSine(440, sr, 0.2, 0.5);
    const wav = encodeMonoWavPcm16(tone, sr);
    const b64 = uint8ArrayToBase64(wav);
    const restored = base64ToUint8Array(b64);

    assert.equal(restored.byteLength, wav.byteLength);
    const copy = new Uint8Array(restored.byteLength);
    copy.set(restored);
    const parsed = parseWavPcm(copy.buffer);
    assert.equal(parsed.sampleRate, sr);
    assert.equal(parsed.numChannels, 1);
    assert.equal(parsed.bitsPerSample, 16);
    assert.equal(parsed.samples.length, tone.length);
  });

  it("trimSilence 會裁掉前後 1 秒靜音並保留中間訊號", () => {
    const sr = 16000;
    const padded = new Float32Array(sr * 3);
    const middle = synthSine(300, sr, 1.0, 0.4);
    padded.set(middle, sr);

    const result = trimSilence(padded, sr);
    assert.equal(result.trimmed, true);
    assert.ok(result.samples.length < sr * 1.6, `預期裁切後 < 1.6s，實際 ${result.samples.length / sr}s`);
    assert.ok(result.samples.length >= sr * 0.9, `預期保留中間訊號，實際 ${result.samples.length / sr}s`);
  });

  it("廣播人聲美化會放大微弱訊號並防止削波失真", () => {
    const sr = 16000;
    const quiet = synthSine(440, sr, 1.0, 0.06); // ~ -24 dB
    const polished = applyBroadcastVocalPolish(quiet, sr);

    let peak = 0;
    for (let i = 0; i < polished.length; i++) {
      const abs = Math.abs(polished[i]);
      if (abs > peak) peak = abs;
    }
    assert.ok(peak >= 0.7, `預期美化後峰值 >= 0.70，實際 ${peak.toFixed(3)}`);
    assert.ok(peak <= 0.99, `預期美化後峰值 <= 0.99，實際 ${peak.toFixed(3)}`);
  });

  it("detectPitchYin 可準確辨識 440Hz 與 425Hz", () => {
    const sr = 16000;
    const frame440 = synthHarmonicVoice(440, sr, 0.05, 0.5);
    const frame425 = synthHarmonicVoice(425, sr, 0.05, 0.5);

    const p440 = detectPitchYin(frame440, sr);
    const p425 = detectPitchYin(frame425, sr);
    assert.ok(p440 && Math.abs(p440.hz - 440) <= 6, `440Hz 偵測偏差過大: ${p440?.hz}`);
    assert.ok(p425 && Math.abs(p425.hz - 425) <= 6, `425Hz 偵測偏差過大: ${p425?.hz}`);
  });

  it("Auto-Tune 電音模式會將偏低 425Hz 泛音往 C 大調 440Hz 修正", () => {
    const sr = 16000;
    const flatTone = synthHarmonicVoice(425, sr, 0.8, 0.5);
    const tuned = applyAutoTune(flatTone, sr, "robot", "C-major");

    const midStart = Math.round(sr * 0.35);
    const midFrame = tuned.samples.slice(midStart, midStart + Math.round(sr * 0.05));
    const detected = detectPitchYin(midFrame, sr);
    assert.ok(detected, "預期修音後仍可偵測到穩定音高");
    assert.ok(
      detected.hz >= 428 && detected.hz <= 452,
      `預期修音後接近 440Hz，實際 ${detected.hz.toFixed(1)}Hz`,
    );
    assert.ok(
      Math.abs(detected.hz - 440) < Math.abs(detected.hz - 425),
      `預期更接近 440Hz 而非 425Hz，實際 ${detected.hz.toFixed(1)}Hz`,
    );
  });

  it("10 秒完整音訊會自動降取樣並壓在 Firestore Base64 上限內", () => {
    const sr = 44100;
    const full10s = synthHarmonicVoice(330, sr, 10.0, 0.4);
    const result = processCustomAlarmAudio(full10s, sr, {
      broadcastPolish: true,
      autoTune: "natural",
      autoTuneScale: "C-major",
    });

    assert.ok(result.audioBase64.length <= MAX_CUSTOM_SOUND_BASE64_CHARS);
    assert.equal(result.sampleRate, 11025);
    const copy = new Uint8Array(result.wavBytes.byteLength);
    copy.set(result.wavBytes);
    const parsed = parseWavPcm(copy.buffer);
    assert.equal(parsed.sampleRate, 11025);
    assert.equal(parsed.numChannels, 1);
    assert.equal(result.peaks.length, 48);
  });

  it("startOffsetSeconds 會跳過前奏並於音樂模式溫和正規化響度", () => {
    const sr = 16000;
    const song = new Float32Array(sr * 5);
    const chorus = synthHarmonicVoice(440, sr, 3.0, 0.12);
    song.set(chorus, sr * 2); // 前 2 秒為靜音前奏，第 2 秒起進入主歌

    const result = processCustomAlarmAudio(song, sr, {
      broadcastPolish: false,
      autoTune: "off",
      autoTuneScale: "C-major",
      startOffsetSeconds: 2.0,
    });

    assert.ok(result.durationMs >= 2900 && result.durationMs <= 3100, `預期裁切後約 3 秒，實際 ${result.durationMs}ms`);
    const copy = new Uint8Array(result.wavBytes.byteLength);
    copy.set(result.wavBytes);
    const parsed = parseWavPcm(copy.buffer);
    let peak = 0;
    for (let i = 0; i < parsed.samples.length; i++) {
      const a = Math.abs(parsed.samples[i]) / 32768;
      if (a > peak) peak = a;
    }
    assert.ok(peak >= 0.75, `預期音樂模式正規化峰值 >= 0.75，實際 ${peak.toFixed(3)}`);
  });
});
