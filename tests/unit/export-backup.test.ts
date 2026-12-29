import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { assertBackupDocxCount, buildProjectBackupZipBlob } from "@/lib/export-excel";
import type { LessonPlan } from "@/types/plan";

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
