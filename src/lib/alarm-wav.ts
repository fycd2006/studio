/**
 * 純函式 WAV PCM 解析與拼接工具。
 *
 * 為什麼需要把多次短音效拼成單一連續 WAV：
 * 原本網頁版用 `setTimeout` 陣列每隔 165ms 反覆把同一個 `<audio>` 的 `currentTime`
 * 拉回 0 並呼叫 `play()`，結果在手機背景分頁會被節流、在前景也會因為 165ms 連點
 * 覆蓋尚未播完的音軌或觸發 AbortError，導致時間到的聲音響一半就斷掉。
 * 改在記憶體中預先混音拼接成單一連續 16-bit PCM WAV，交給 `<audio>` 一次播完，
 * 就不再受主執行緒計時器節流影響。
 */

export interface ParsedWavPcm {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  samples: Int16Array;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * 動態掃描 RIFF/WAVE 的 `fmt ` 與 `data` chunk（不假設 header 固定為 44 bytes），
 * 並將 16-bit PCM 資料解碼成 `Int16Array`。
 */
export function parseWavPcm(buffer: ArrayBuffer): ParsedWavPcm {
  if (buffer.byteLength < 12) {
    throw new Error("Invalid WAV: buffer too short");
  }
  const view = new DataView(buffer);
  if (readAscii(view, 0, 4) !== "RIFF" || readAscii(view, 8, 4) !== "WAVE") {
    throw new Error("Invalid WAV: missing RIFF/WAVE header");
  }

  let sampleRate = 0;
  let numChannels = 0;
  let bitsPerSample = 0;
  let audioFormat = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;
    const available = buffer.byteLength - payloadStart;
    if (chunkSize > available) {
      throw new Error(`Invalid WAV: truncated chunk "${chunkId}"`);
    }

    if (chunkId === "fmt ") {
      if (chunkSize < 16) {
        throw new Error("Invalid WAV: fmt chunk too short");
      }
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (chunkId === "data") {
      dataOffset = payloadStart;
      dataSize = chunkSize;
    }

    // RIFF chunks are word-aligned (padded to an even byte boundary).
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1) {
    throw new Error(`Unsupported WAV format: expected PCM (1), got ${audioFormat}`);
  }
  if (numChannels <= 0 || sampleRate <= 0 || bitsPerSample !== 16) {
    throw new Error(
      `Unsupported WAV PCM spec: channels=${numChannels}, sampleRate=${sampleRate}, bits=${bitsPerSample}`,
    );
  }
  if (dataOffset < 0) {
    throw new Error("Invalid WAV: missing data chunk");
  }

  const sampleCount = Math.floor(dataSize / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = view.getInt16(dataOffset + i * 2, true);
  }

  return { sampleRate, numChannels, bitsPerSample, samples };
}

/**
 * 依毫秒偏移量清單將來源 16-bit PCM WAV 累加混音拼接成單一連續 WAV 檔（末尾加留白）。
 * 重疊樣本會自動夾限在 `[-32768, 32767]` 避免溢位爆音。
 */
export function stitchAlarmWav(
  sourceWav: ArrayBuffer,
  offsetsMs: readonly number[],
  tailMs = 250,
): Uint8Array {
  const pcm = parseWavPcm(sourceWav);
  const safeTailMs = Math.max(0, tailMs);
  const frameCount = Math.floor(pcm.samples.length / pcm.numChannels);
  const validOffsets = offsetsMs.length > 0 ? offsetsMs.map((ms) => Math.max(0, ms)) : [0];
  const maxOffsetMs = Math.max(...validOffsets);
  const maxOffsetFrames = Math.round((maxOffsetMs * pcm.sampleRate) / 1000);
  const tailFrames = Math.round((safeTailMs * pcm.sampleRate) / 1000);
  const totalFrames = Math.max(1, maxOffsetFrames + frameCount + tailFrames);
  const totalSamples = totalFrames * pcm.numChannels;

  // Use Int32Array during mixing to clamp cleanly without int16 wrap-around.
  const mix = new Int32Array(totalSamples);
  for (const offsetMs of validOffsets) {
    const startSample = Math.round((offsetMs * pcm.sampleRate) / 1000) * pcm.numChannels;
    for (let i = 0; i < pcm.samples.length && startSample + i < totalSamples; i++) {
      mix[startSample + i] += pcm.samples[i];
    }
  }

  const dataByteLength = totalSamples * 2;
  const output = new Uint8Array(44 + dataByteLength);
  const view = new DataView(output.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");

  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, pcm.numChannels, true);
  view.setUint32(24, pcm.sampleRate, true);
  const blockAlign = pcm.numChannels * 2;
  view.setUint32(28, pcm.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  for (let i = 0; i < totalSamples; i++) {
    const v = mix[i];
    const clamped = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    view.setInt16(44 + i * 2, clamped, true);
  }

  return output;
}

/**
 * 將任意長度的 16-bit PCM WAV 從頭播放並平滑循環／裁切至指定秒數（末尾淡出）。
 */
export function loopAlarmWavToDuration(
  sourceWav: ArrayBuffer,
  durationSeconds: number,
  fadeOutMs = 250,
): Uint8Array {
  const pcm = parseWavPcm(sourceWav);
  const clampedSeconds = Math.max(1, Math.min(60, durationSeconds));
  const sourceFrames = Math.max(1, Math.floor(pcm.samples.length / pcm.numChannels));
  const targetFrames = Math.max(1, Math.round(clampedSeconds * pcm.sampleRate));
  const targetSamples = targetFrames * pcm.numChannels;
  const outputSamples = new Int16Array(targetSamples);

  const crossfadeFrames = Math.min(
    Math.floor(sourceFrames / 4),
    Math.round(pcm.sampleRate * 0.02),
  );

  for (let f = 0; f < targetFrames; f++) {
    const srcFrame = f % sourceFrames;
    const isLoopWrap = f >= sourceFrames && crossfadeFrames > 0 && srcFrame < crossfadeFrames;
    const wrapGain = isLoopWrap ? srcFrame / crossfadeFrames : 1;
    for (let ch = 0; ch < pcm.numChannels; ch++) {
      const sample = pcm.samples[srcFrame * pcm.numChannels + ch];
      if (isLoopWrap) {
        const tailFrame = sourceFrames - crossfadeFrames + srcFrame;
        const tailSample = pcm.samples[tailFrame * pcm.numChannels + ch];
        outputSamples[f * pcm.numChannels + ch] = Math.round(
          tailSample * (1 - wrapGain) + sample * wrapGain,
        );
      } else {
        outputSamples[f * pcm.numChannels + ch] = sample;
      }
    }
  }

  const fadeFrames = Math.min(
    Math.floor(targetFrames / 3),
    Math.round((Math.max(0, fadeOutMs) / 1000) * pcm.sampleRate),
  );
  for (let i = 0; i < fadeFrames; i++) {
    const frameIdx = targetFrames - 1 - i;
    const gain = fadeFrames > 1 ? i / (fadeFrames - 1) : 0;
    for (let ch = 0; ch < pcm.numChannels; ch++) {
      const idx = frameIdx * pcm.numChannels + ch;
      outputSamples[idx] = Math.round(outputSamples[idx] * gain);
    }
  }

  const dataByteLength = targetSamples * 2;
  const output = new Uint8Array(44 + dataByteLength);
  const view = new DataView(output.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");

  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, pcm.numChannels, true);
  view.setUint32(24, pcm.sampleRate, true);
  const blockAlign = pcm.numChannels * 2;
  view.setUint32(28, pcm.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  for (let i = 0; i < targetSamples; i++) {
    view.setInt16(44 + i * 2, outputSamples[i], true);
  }

  return output;
}

/**
 * 將單聲道 Float32 PCM（[-1, 1]）編碼為標準 44-byte header 的 16-bit PCM WAV。
 */
export function encodeMonoWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const safeRate = Math.max(8000, Math.round(sampleRate));
  const dataByteLength = samples.length * 2;
  const output = new Uint8Array(44 + dataByteLength);
  const view = new DataView(output.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");

  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample

  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Number.isFinite(samples[i]) ? Math.max(-1, Math.min(1, samples[i])) : 0;
    const pcm = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    view.setInt16(44 + i * 2, pcm, true);
  }

  return output;
}

/**
 * 將 Uint8Array 轉為 Base64 字串（瀏覽器分塊避免 call stack 溢位，Node 直接走 Buffer）。
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

/**
 * 將 Base64 字串解碼為 Uint8Array（相容瀏覽器與 Node）。
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "");
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(cleaned, "base64");
    const out = new Uint8Array(buf.length);
    out.set(buf);
    return out;
  }
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
