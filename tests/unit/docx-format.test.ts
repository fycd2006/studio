import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fitDocxImageDimensions,
  formatPropRemarks,
  parseImageDimensions,
} from "@/lib/docx-format";

test("道具備註清除 HTML 與 XML 控制字元，保留標記順序", () => {
  assert.equal(formatPropRemarks({
    remarks: " <b>紙\u0000板 &amp; 膠帶</b> ",
    isFromClub: true,
    isToPurchase: true,
  }), "紙板 & 膠帶 · 社團已有 · 待購買");
  assert.equal(formatPropRemarks({ remarks: null, isToPurchase: true }), "待購買");
  assert.equal(formatPropRemarks({ isFromClub: true }), "社團已有");
  assert.equal(formatPropRemarks({ remarks: " <br> " }), "");
});

function pngHeader(width: number, height: number) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function jpegHeader(marker: number) {
  return Uint8Array.of(
    0xff, 0xd8,
    0xff, 0xfe, 0, 4, 65, 66,
    0xff, marker, 0, 11, 8, 1, 224, 2, 128, 1, 1, 0x11, 0,
    0xff, 0xd9,
  );
}

test("PNG 依子陣列的起點讀取大端序尺寸", () => {
  const buffer = new Uint8Array(32);
  buffer.set(pngHeader(1024, 768), 5);
  assert.deepEqual(parseImageDimensions(buffer.subarray(5, 29), true), {
    width: 1024, height: 768,
  });
});

test("JPEG 跳過註解段，支援 SOF0 與 SOF2", () => {
  for (const marker of [0xc0, 0xc2]) {
    assert.deepEqual(parseImageDimensions(jpegHeader(marker), false), {
      width: 640, height: 480,
    });
  }
});

test("截斷、零尺寸、錯誤格式與無效段長回傳 null", () => {
  const broken = jpegHeader(0xc0);
  broken[5] = 1;
  assert.equal(parseImageDimensions(broken, false), null);
  assert.equal(parseImageDimensions(jpegHeader(0xc0).slice(0, 14), false), null);
  assert.equal(parseImageDimensions(pngHeader(2, 3).slice(0, 23), true), null);
  assert.equal(parseImageDimensions(pngHeader(0, 3), true), null);
  assert.equal(parseImageDimensions(pngHeader(2, 3), false), null);
  assert.equal(parseImageDimensions(new Uint8Array(24), true), null);
  assert.deepEqual(fitDocxImageDimensions(new Uint8Array(0), false), {
    width: 580, height: 340,
  });
});

test("極端長寬比至少保留一像素，支援指定邊界", () => {
  assert.deepEqual(fitDocxImageDimensions(pngHeader(100000, 1), true), {
    width: 580, height: 1,
  });
  assert.deepEqual(fitDocxImageDimensions(pngHeader(1, 100000), true), {
    width: 1, height: 520,
  });
  assert.deepEqual(fitDocxImageDimensions(jpegHeader(0xc0), false, 320, 200), {
    width: 267, height: 200,
  });
});
