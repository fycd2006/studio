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
