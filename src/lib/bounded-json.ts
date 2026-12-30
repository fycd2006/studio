export const MAX_EXPORT_BODY_BYTES = 16 * 1024 * 1024;

export class BodyTooLargeError extends Error {
  constructor(message = "Request body too large") {
    super(message);
    this.name = "BodyTooLargeError";
  }
}

export class InvalidBodyError extends Error {
  constructor(message = "Invalid request body") {
    super(message);
    this.name = "InvalidBodyError";
  }
}

const DECIMAL_DIGITS_RE = /^\d+$/;

/**
 * 讀取並解析有位元組上限的 JSON 請求，防止繞過 Content-Length 的串流 DoS。
 */
export async function readBoundedJson(
  request: Request,
  maxBytes = MAX_EXPORT_BODY_BYTES,
): Promise<unknown> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const trimmed = declaredLength.trim();
    if (!DECIMAL_DIGITS_RE.test(trimmed)) {
      throw new InvalidBodyError("Invalid Content-Length header");
    }
    const parsedLength = Number(trimmed);
    if (!Number.isSafeInteger(parsedLength) || parsedLength > maxBytes) {
      throw new BodyTooLargeError();
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    throw new InvalidBodyError("Empty request body");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (value.byteLength > maxBytes - totalBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError();
      }

      totalBytes += value.byteLength;
      try {
        text += decoder.decode(value, { stream: true });
      } catch {
        await reader.cancel().catch(() => undefined);
        throw new InvalidBodyError("Invalid UTF-8 body");
      }
    }

    try {
      text += decoder.decode();
    } catch {
      throw new InvalidBodyError("Invalid UTF-8 body");
    }
  } finally {
    reader.releaseLock();
  }

  if (!text.trim()) {
    throw new InvalidBodyError("Empty request body");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidBodyError("Malformed JSON body");
  }
}
