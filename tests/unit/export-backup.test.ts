import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { assertBackupDocxCount, buildProjectBackupZipBlob } from "@/lib/export-excel";
import { parseImageDimensions, validateImageBytes } from "@/lib/docx-format";
import { exportToDocxBlob } from "@/lib/export-utils";
import type { LessonPlan } from "@/types/plan";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function plan(id: string, activityName = "闖關"): LessonPlan {
  return {
    id, campId: "camp", ownerId: "owner", category: "activity",
    scheduledName: "大地", activityName, members: "", time: "", location: "",
    purpose: "", process: "", content: "", divisionOfLabor: "", props: [],
    remarks: "", openingClosingRemarks: "", googleDocUrl: "", order: 0, updatedAt: 1,
  };
}

async function backup(plans: LessonPlan[]) {
  const blob = await buildProjectBackupZipBlob(
    "camp", "營隊", [], plans, [], async (p) => new Blob([p.id]),
  );
  return JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
}

test("同分類同名教案各保留一份，排除其他營隊", async () => {
  const zip = await backup([plan("a"), plan("b"), { ...plan("c"), campId: "other" }]);
  assert.equal(zip.file(/\.docx$/).length, 2);
  assert.equal(await zip.file("教案_Word/大地_闖關.docx")?.async("text"), "a");
  assert.equal(await zip.file("教案_Word/大地_闖關 (2).docx")?.async("text"), "b");
});

test("Unicode 正規化、大小寫及非法字元替換後仍去重", async () => {
  const zip = await backup([plan("a", "Café/A"), plan("b", "Cafe\u0301:a")]);
  assert.equal(await zip.file("教案_Word/大地_Café_A.docx")?.async("text"), "a");
  assert.equal(await zip.file("教案_Word/大地_Café_a (2).docx")?.async("text"), "b");
});

test("任一 DOCX 失敗即中止，錯誤指出教案 ID", async () => {
  const seen: string[] = [];
  await assert.rejects(
    buildProjectBackupZipBlob("camp", "營隊", [], [plan("a"), plan("b"), plan("c")], [], async (p) => {
      seen.push(p.id);
      if (p.id === "b") throw new Error("conversion failed");
      return new Blob([p.id]);
    }),
    /DOCX export failed for plan b/,
  );
  assert.deepEqual(seen, ["a", "b"]);
});

test("空營隊仍產生 Excel，沒有 DOCX", async () => {
  const zip = await backup([]);
  assert.equal(zip.file(/\.docx$/).length, 0);
  assert.ok(zip.file("營隊_道具清單_闖關表.xlsx"));
});

test("檔名被覆蓋時，其他目錄的 DOCX 不能補足缺件", () => {
  const zip = new JSZip();
  zip.file("教案_Word/a.docx", "a");
  zip.file("教案_Word/a.docx", "b");
  zip.file("other/b.docx", "b");
  assert.throws(() => assertBackupDocxCount(zip, 2), /expected 2, found 1/);
});

test("嚴格備份模式：畫布 JSON 轉 PNG 失敗時拒收並中止備份", async () => {
  const withCanvas = { ...plan("canvas-fail"), canvasData: '{"objects":[1]}' };
  await assert.rejects(
    buildProjectBackupZipBlob("camp", "營隊", [], [withCanvas], [], (p) =>
      exportToDocxBlob(p, undefined, {
        strict: true,
        renderCanvas: async () => {
          throw new Error("canvas boom");
        },
      }),
    ),
    /DOCX export failed for plan canvas-fail/,
  );
});

test("嚴格備份模式：畫布 JSON 轉出空字串時拒收", async () => {
  const withCanvas = { ...plan("canvas-empty"), canvasData: '{"objects":[1]}' };
  await assert.rejects(
    exportToDocxBlob(withCanvas, undefined, {
      strict: true,
      renderCanvas: async () => "",
    }),
    /empty image/i,
  );
});

test("嚴格備份模式：主要 DOCX 打包失敗時不降級純文字並中止備份", async () => {
  let packCalls = 0;
  await assert.rejects(
    buildProjectBackupZipBlob("camp", "營隊", [], [plan("pack-fail")], [], (p) =>
      exportToDocxBlob(p, undefined, {
        strict: true,
        packDoc: async () => {
          packCalls += 1;
          throw new Error("primary pack boom");
        },
      }),
    ),
    /DOCX export failed for plan pack-fail/,
  );
  assert.equal(packCalls, 1);
});

test("一般模式（非嚴格）：畫布失敗或主打包失敗仍可降級產出非空 Blob", async () => {
  const withCanvas = { ...plan("canvas-fallback"), canvasData: '{"objects":[1]}' };
  const fromCanvasFail = await exportToDocxBlob(withCanvas, undefined, {
    renderCanvas: async () => {
      throw new Error("canvas boom");
    },
  });
  assert.ok(fromCanvasFail.size > 0);

  const fromPackFail = await exportToDocxBlob(plan("pack-fallback"), undefined, {
    packDoc: async () => {
      throw new Error("primary pack boom");
    },
  });
  assert.ok(fromPackFail.size > 0);
});

test("嚴格備份模式：正常教案與有效畫布可成功打包含圖片的有效 DOCX", async () => {
  const withCanvas = { ...plan("ok-canvas"), canvasData: '{"objects":[1]}' };
  const blob = await buildProjectBackupZipBlob("camp", "營隊", [], [withCanvas], [], (p) =>
    exportToDocxBlob(p, undefined, {
      strict: true,
      renderCanvas: async () => VALID_PNG_DATA_URL,
    }),
  );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
  const entries = zip.file(/^教案_Word\/[^/]+\.docx$/i);
  assert.equal(entries.length, 1);
  const innerZip = await JSZip.loadAsync(await entries[0].async("uint8array"), { checkCRC32: true });
  const media = innerZip.file(/^word\/media\/.+\.png$/i);
  assert.equal(media.length, 1);
  assert.deepEqual(parseImageDimensions(await media[0].async("uint8array"), true), {
    width: 1,
    height: 1,
  });
  assert.deepEqual(validateImageBytes(await media[0].async("uint8array"), true), {
    width: 1,
    height: 1,
  });
  const docXml = await innerZip.file("word/document.xml")?.async("text");
  const relsXml = await innerZip.file("word/_rels/document.xml.rels")?.async("text");
  const blipMatch = docXml?.match(/<a:blip[^>]*\br:embed="([^"]+)"/);
  assert.ok(blipMatch, "document.xml 應含 a:blip r:embed 圖片引用");
  const relMatch = relsXml?.match(
    new RegExp(`<Relationship[^>]*\\bId="${blipMatch[1]}"[^>]*\\bTarget="([^"]+)"`),
  );
  assert.ok(relMatch && `word/${relMatch[1].replace(/^\//, "")}` === media[0].name);
});

test("嚴格備份模式：無效畫布圖片與非 JSON canvasData 一律拒收", async () => {
  const fakePng = "data:image/png;base64,QUJD";
  const truncatedPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const isInvalidCanvasError = (err: unknown) =>
    err instanceof Error &&
    /Failed to embed image in docx/.test(err.message) &&
    err.cause instanceof Error &&
    /Invalid canvas image for backup/.test(err.cause.message);
  await assert.rejects(
    exportToDocxBlob({ ...plan("fake-canvas-img"), canvasImage: fakePng }, undefined, { strict: true }),
    isInvalidCanvasError,
  );
  await assert.rejects(
    exportToDocxBlob({ ...plan("truncated-canvas-img"), canvasImage: truncatedPng }, undefined, { strict: true }),
    isInvalidCanvasError,
  );
  await assert.rejects(
    exportToDocxBlob(
      { ...plan("fake-rendered"), canvasData: '{"objects":[1]}' },
      undefined,
      { strict: true, renderCanvas: async () => fakePng },
    ),
    isInvalidCanvasError,
  );
  await assert.rejects(
    exportToDocxBlob(
      { ...plan("truncated-rendered"), canvasData: '{"objects":[1]}' },
      undefined,
      { strict: true, renderCanvas: async () => truncatedPng },
    ),
    isInvalidCanvasError,
  );
  await assert.rejects(
    exportToDocxBlob({ ...plan("broken-canvas-data"), canvasData: "broken" }, undefined, { strict: true }),
    /Invalid canvasData JSON for backup/,
  );
  await assert.rejects(
    exportToDocxBlob(
      { ...plan("broken-with-valid-img"), canvasData: "broken", canvasImage: VALID_PNG_DATA_URL },
      undefined,
      { strict: true },
    ),
    /Invalid canvasData JSON for backup/,
  );
});

test("嚴格備份模式：內嵌圖片無效、截斷或未下載成功時拒收，一般模式維持超連結/替代文字 fallback", async () => {
  const truncatedPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const invalidRich = { ...plan("rich-invalid"), content: '<p><img src="data:image/png;base64,QUJD" alt="bad"></p>' };
  await assert.rejects(
    exportToDocxBlob(invalidRich, undefined, { strict: true }),
    /Failed to embed rich image for backup/,
  );

  const truncatedRich = { ...plan("rich-truncated"), content: `<p><img src="${truncatedPng}" alt="cut"></p>` };
  await assert.rejects(
    exportToDocxBlob(truncatedRich, undefined, { strict: true }),
    /Failed to embed rich image for backup/,
  );

  const remoteRich = { ...plan("rich-remote"), content: '<p><img src="https://example.com/a.png" alt="remote"></p>' };
  await assert.rejects(
    exportToDocxBlob(remoteRich, undefined, { strict: true }),
    /Failed to embed rich image for backup/,
  );

  const fallbackBlob = await exportToDocxBlob(remoteRich);
  assert.ok(fallbackBlob.size > 0);
});

test("validateImageBytes 拒收 CRC 損毀 PNG 與缺少 SOS/EOI 的截斷 JPEG", () => {
  const validPngBytes = Uint8Array.from(atob(VALID_PNG_DATA_URL.split(",")[1]), (c) => c.charCodeAt(0));
  assert.deepEqual(validateImageBytes(validPngBytes, true), { width: 1, height: 1 });
  const badCrcPng = validPngBytes.slice();
  badCrcPng[badCrcPng.length - 1] ^= 0xff;
  assert.equal(validateImageBytes(badCrcPng, true), null);

  // SOI + SOF0 (1x1) without SOS / EOI
  const truncatedJpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  ]);
  assert.equal(validateImageBytes(truncatedJpeg, false), null);
});
