import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loopAlarmWavToDuration, parseWavPcm, stitchAlarmWav } from "../../src/lib/alarm-wav";
import { buildAlarmSchedule } from "../../src/lib/timer-state";

function makeTestWav(
  samples: number[],
  options?: { sampleRate?: number; numChannels?: number; includeListChunk?: boolean },
): ArrayBuffer {
  const sampleRate = options?.sampleRate ?? 1000;
  const numChannels = options?.numChannels ?? 1;
  const extraChunkSize = options?.includeListChunk ? 11 : 0; // odd payload size tests padding
  const extraTotalSize = options?.includeListChunk ? 8 + extraChunkSize + 1 : 0;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + extraTotalSize + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + extraTotalSize + dataSize, true);
  writeStr(8, "WAVE");

  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);

  let pos = 36;
  if (options?.includeListChunk) {
    writeStr(pos, "LIST");
    view.setUint32(pos + 4, extraChunkSize, true);
    writeStr(pos + 8, "INFOtest123");
    pos += extraTotalSize;
  }

  writeStr(pos, "data");
  view.setUint32(pos + 4, dataSize, true);
  pos += 8;

  for (let i = 0; i < samples.length; i++) {
    view.setInt16(pos + i * 2, samples[i], true);
  }
  return buffer;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe("WAV 鬧鐘音檔解析與拼接", () => {
  it("parseWavPcm 能動態跳過額外 chunk（如奇數長度的 LIST）", () => {
    const raw = makeTestWav([100, -200, 300, -400], {
      sampleRate: 22050,
      numChannels: 1,
      includeListChunk: true,
    });
    const parsed = parseWavPcm(raw);
    assert.equal(parsed.sampleRate, 22050);
    assert.equal(parsed.numChannels, 1);
    assert.equal(parsed.bitsPerSample, 16);
    assert.deepEqual([...parsed.samples], [100, -200, 300, -400]);
  });

  it("stitchAlarmWav 依 reminder 與 timeup 排程產生正確總長度與非零波形位置", () => {
    // 1000 Hz => 1 frame == 1 ms, easy to assert exact positions
    const clip = Array.from({ length: 100 }, () => 12000);
    const source = makeTestWav(clip, { sampleRate: 1000, numChannels: 1 });

    const reminderOffsets = buildAlarmSchedule("reminder");
    const reminderWav = stitchAlarmWav(source, reminderOffsets, 250);
    const reminderPcm = parseWavPcm(toArrayBuffer(reminderWav));
    // maxOffset=1300 + clip=100 + tail=250 => 1650 frames
    assert.equal(reminderPcm.samples.length, 1650);
    assert.equal(reminderPcm.samples[0], 12000);
    assert.equal(reminderPcm.samples[200], 0);
    assert.equal(reminderPcm.samples[300], 12000);
    assert.equal(reminderPcm.samples[1350], 12000);
    assert.equal(reminderPcm.samples[1550], 0);

    for (const sec of [3, 5, 10, 30]) {
      const offsets = buildAlarmSchedule("timeup", sec);
      const stitched = stitchAlarmWav(source, offsets, 250);
      const parsed = parseWavPcm(toArrayBuffer(stitched));
      const expectedFrames = Math.max(...offsets) + 100 + 250;
      assert.equal(parsed.samples.length, expectedFrames, `${sec}s stitched length mismatch`);
      for (const ms of offsets) {
        assert.equal(parsed.samples[ms], 12000, `${sec}s offset ${ms}ms should be active`);
      }
    }
  });

  it("重疊混音時會將樣本夾限在 16-bit PCM 範圍內不溢位反轉", () => {
    const source = makeTestWav([25000, -25000, 10000, -10000], { sampleRate: 1000, numChannels: 1 });
    const stitched = stitchAlarmWav(source, [0, 0], 0);
    const parsed = parseWavPcm(toArrayBuffer(stitched));
    assert.deepEqual([...parsed.samples], [32767, -32768, 20000, -20000]);
  });

  it("loopAlarmWavToDuration 會將短音檔循環補滿、長音檔裁切並在尾端平滑淡出", () => {
    // 1000 Hz, 1000 samples (1s) constant amplitude 10000
    const shortClip = makeTestWav(Array.from({ length: 1000 }, () => 10000), {
      sampleRate: 1000,
      numChannels: 1,
    });
    const looped = parseWavPcm(toArrayBuffer(loopAlarmWavToDuration(shortClip, 5, 250)));
    assert.equal(looped.samples.length, 5000);
    assert.equal(looped.samples[1500], 10000);
    assert.ok(Math.abs(looped.samples[4999]) <= 10, `預期尾端淡出趨近 0，實際 ${looped.samples[4999]}`);

    const longClip = makeTestWav(Array.from({ length: 5000 }, () => 10000), {
      sampleRate: 1000,
      numChannels: 1,
    });
    const trimmed = parseWavPcm(toArrayBuffer(loopAlarmWavToDuration(longClip, 3, 250)));
    assert.equal(trimmed.samples.length, 3000);
    assert.ok(Math.abs(trimmed.samples[2999]) <= 10, `預期裁切尾端淡出趨近 0，實際 ${trimmed.samples[2999]}`);
  });
});
