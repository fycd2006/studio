import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BodyTooLargeError,
  InvalidBodyError,
  readBoundedJson,
} from "@/lib/bounded-json";

function streamRequest(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Request("http://localhost/api/export", {
    method: "POST",
    headers,
    body,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

test("允許恰好等於上限的串流 JSON，並支援無 Content-Length", async () => {
  const prefix = new TextEncoder().encode('{"text":"');
  const suffix = new TextEncoder().encode('"}');
  const limit = 64;
  const fill = new TextEncoder().encode("a".repeat(limit - prefix.byteLength - suffix.byteLength));
  const req = streamRequest([prefix, fill, suffix]);
  const parsed = await readBoundedJson(req, limit);
  assert.deepEqual(parsed, { text: "a".repeat(fill.byteLength) });
});

test("超出上限 1 byte 或偽造較小的 Content-Length 皆丟 BodyTooLargeError", async () => {
  const limit = 16;
  const over = new TextEncoder().encode('{"k":"12345678901"}'); // 19 bytes
  assert.ok(over.byteLength > limit);

  await assert.rejects(
    readBoundedJson(streamRequest([over], { "content-length": "5" }), limit),
    BodyTooLargeError,
  );

  await assert.rejects(
    readBoundedJson(streamRequest([new TextEncoder().encode("{}")], { "content-length": "17" }), limit),
    BodyTooLargeError,
  );
});

test("無效 Content-Length、空內容、非法 UTF-8 與壞 JSON 皆丟 InvalidBodyError", async () => {
  const enc = new TextEncoder();

  await assert.rejects(
    readBoundedJson(streamRequest([enc.encode("{}")], { "content-length": "abc" }), 64),
    InvalidBodyError,
  );
  await assert.rejects(
    readBoundedJson(streamRequest([enc.encode("   \n\t ")]), 64),
    InvalidBodyError,
  );
  await assert.rejects(
    readBoundedJson(streamRequest([new Uint8Array([0xff, 0xfe])]), 64),
    InvalidBodyError,
  );
  await assert.rejects(
    readBoundedJson(streamRequest([enc.encode('{"broken":')]), 64),
    InvalidBodyError,
  );
});

test("跨 chunk 的多位元組 UTF-8 中文字元可正確拼接", async () => {
  const bytes = new TextEncoder().encode('{"name":"北科崇德營"}');
  const chunks = [bytes.subarray(0, 11), bytes.subarray(11, 14), bytes.subarray(14)];
  const parsed = await readBoundedJson(streamRequest(chunks), 1024);
  assert.deepEqual(parsed, { name: "北科崇德營" });
});
