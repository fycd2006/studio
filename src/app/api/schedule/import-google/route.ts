import { NextRequest, NextResponse } from "next/server";
import {
  isAllowedGoogleRedirectUrl,
  parseGoogleScheduleUrl,
} from "@/lib/schedule-import";

const FETCH_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

const PERMISSION_ERROR_MESSAGE =
  "請先將檔案權限設為「知道連結即可檢視」，或改下載 .docx / .xlsx 上傳。";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function looksLikeHtml(bytes: Uint8Array): boolean {
  const sample = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 256))
    .trimStart()
    .toLowerCase();
  return sample.startsWith("<!doctype html") || sample.startsWith("<html");
}

async function readBytesWithLimit(
  response: Response,
  limitBytes: number
): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.byteLength > limitBytes ? null : buffer;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!isPlainRecord(body) || typeof body.url !== "string") {
    return NextResponse.json(
      { error: "請提供有效的 Google 文件或試算表連結。" },
      { status: 400 }
    );
  }

  const target = parseGoogleScheduleUrl(body.url);
  if (!target) {
    return NextResponse.json(
      { error: "僅支援 https://docs.google.com/document/d/... 或 spreadsheets/d/... 連結。" },
      { status: 400 }
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(target.exportUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "NTUT-ChongDe-Camp-Schedule-Importer/1.0",
      },
    });

    if (response.url && !isAllowedGoogleRedirectUrl(response.url)) {
      return NextResponse.json(
        { error: "偵測到非 Google 網域的異常轉址，已中止匯入。" },
        { status: 400 }
      );
    }

    if (response.status === 401 || response.status === 403) {
      return NextResponse.json({ error: PERMISSION_ERROR_MESSAGE }, { status: 403 });
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/html")) {
      return NextResponse.json({ error: PERMISSION_ERROR_MESSAGE }, { status: 403 });
    }

    if (!response.ok) {
      return NextResponse.json(
        { error: `無法取得 Google 檔案（HTTP ${response.status}）。` },
        { status: 502 }
      );
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredSize = Number(contentLengthHeader);
      if (Number.isFinite(declaredSize) && declaredSize > MAX_BODY_BYTES) {
        return NextResponse.json(
          { error: "檔案超過 10MB 上限，請改用本機裁切後的檔案上傳。" },
          { status: 413 }
        );
      }
    }

    const bytes = await readBytesWithLimit(response, MAX_BODY_BYTES);
    if (!bytes) {
      return NextResponse.json(
        { error: "檔案超過 10MB 上限，請改用本機裁切後的檔案上傳。" },
        { status: 413 }
      );
    }

    if (bytes.byteLength === 0 || looksLikeHtml(bytes)) {
      return NextResponse.json({ error: PERMISSION_ERROR_MESSAGE }, { status: 403 });
    }

    const outMime = target.kind === "google-docs" ? DOCX_MIME : XLSX_MIME;
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": outMime,
        "X-Schedule-Source-Kind": target.kind,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return NextResponse.json(
        { error: "下載 Google 檔案逾時（15 秒），請稍後再試或改下載上傳。" },
        { status: 504 }
      );
    }
    console.error("Google schedule import failed", error);
    return NextResponse.json(
      { error: "匯入 Google 檔案失敗，請改下載 .docx / .xlsx 上傳。" },
      { status: 500 }
    );
  } finally {
    clearTimeout(timer);
  }
}
