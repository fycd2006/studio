import { stripHtml } from "@/lib/utils";
import { stripInvalidXmlChars } from "@/lib/export-filename";

export const formatPropRemarks = (prop: {
  remarks?: string | null;
  isFromClub?: boolean;
  isToPurchase?: boolean;
}): string => {
  const parts = [
    stripHtml(stripInvalidXmlChars(prop.remarks)).trim(),
    prop.isFromClub ? "社團已有" : "",
    prop.isToPurchase ? "待購買" : "",
  ].filter(Boolean);
  return parts.join(" · ");
};

export const parseImageDimensions = (
  bytes: Uint8Array,
  isPng: boolean
): { width: number; height: number } | null => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (isPng) {
    if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47) {
      const width = view.getUint32(16);
      const height = view.getUint32(20);
      if (width > 0 && height > 0) return { width, height };
    }
    return null;
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = view.getUint16(offset + 2);
    if (segLen < 2) break;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      if (width > 0 && height > 0) return { width, height };
      break;
    }
    offset += 2 + segLen;
  }
  return null;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array, start: number, end: number): number => {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

/**
 * 嚴格驗證 PNG / JPEG 二進位完整性（避免截斷或假檔頭通過刪除前備份）：
 * - PNG：簽名、逐 chunk 長度與 CRC32、首 chunk 為 13-byte IHDR、含非空 IDAT、結尾為空 IEND。
 * - JPEG：SOI 起頭、EOI 結尾、含合法 SOF 尺寸與 SOS 掃描資料。
 */
export const validateImageBytes = (
  bytes: Uint8Array,
  isPng: boolean
): { width: number; height: number } | null => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (isPng) {
    if (bytes.length < 8) return null;
    for (let i = 0; i < PNG_SIGNATURE.length; i++) {
      if (bytes[i] !== PNG_SIGNATURE[i]) return null;
    }
    let offset = 8;
    let first = true;
    let dims: { width: number; height: number } | null = null;
    let hasIdat = false;
    let hasIend = false;
    while (offset < bytes.length) {
      if (offset + 12 > bytes.length) return null;
      const length = view.getUint32(offset);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      const crcOffset = dataEnd;
      if (crcOffset + 4 > bytes.length) return null;
      const type = view.getUint32(offset + 4);
      const expectedCrc = view.getUint32(crcOffset);
      if (crc32(bytes, offset + 4, dataEnd) !== expectedCrc) return null;
      if (first) {
        if (type !== 0x49484452 || length !== 13) return null; // IHDR
        const width = view.getUint32(dataStart);
        const height = view.getUint32(dataStart + 4);
        if (width === 0 || height === 0) return null;
        dims = { width, height };
        first = false;
      } else if (type === 0x49444154) {
        // IDAT
        if (length > 0) hasIdat = true;
      } else if (type === 0x49454e44) {
        // IEND
        if (length !== 0 || crcOffset + 4 !== bytes.length) return null;
        hasIend = true;
        break;
      }
      offset = crcOffset + 4;
    }
    return dims && hasIdat && hasIend ? dims : null;
  }

  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null;
  let offset = 2;
  let dims: { width: number; height: number } | null = null;
  let hasSos = false;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (marker === 0xd9) break;
    if (offset + 2 > bytes.length) return null;
    const segLen = view.getUint16(offset);
    if (segLen < 2 || offset + segLen > bytes.length) return null;
    if (marker === 0xda) {
      // SOS：之後必須還有至少 1 byte 影像掃描資料再接結尾 EOI
      if (offset + segLen >= bytes.length - 2) return null;
      hasSos = true;
      break;
    }
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (segLen < 8) return null;
      const height = view.getUint16(offset + 3);
      const width = view.getUint16(offset + 5);
      if (width === 0 || height === 0) return null;
      dims = { width, height };
    }
    offset += segLen;
  }
  return dims && hasSos ? dims : null;
};

export const fitDocxImageDimensions = (
  bytes: Uint8Array,
  isPng: boolean,
  maxWidth = 580,
  maxHeight = 520
): { width: number; height: number } => {
  const natural = parseImageDimensions(bytes, isPng);
  if (!natural) return { width: 580, height: 340 };
  const scale = Math.min(maxWidth / natural.width, maxHeight / natural.height);
  return {
    width: Math.max(1, Math.round(natural.width * scale)),
    height: Math.max(1, Math.round(natural.height * scale)),
  };
};
