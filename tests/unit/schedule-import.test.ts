import assert from "node:assert/strict";
import { describe, it } from "node:test";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import {
  extractRotationHintsFromRemarks,
  isAllowedGoogleRedirectUrl,
  parseGoogleScheduleUrl,
  parseScheduleDocx,
  parseScheduleXlsx,
  parseTimeRangeInline,
} from "../../src/lib/schedule-import";
import {
  exportScheduleDocx,
  exportScheduleXlsx,
} from "../../src/lib/schedule-export";
import type { CampSchedule } from "../../src/types/schedule";

async function buildSyntheticDocx(bodyXml: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: "uint8array" });
}

function wCell(
  text: string,
  options?: {
    gridSpan?: number;
    vMerge?: "restart" | "continue";
    shdFill?: string;
    highlight?: string;
  }
): string {
  const tcPrParts: string[] = [];
  if (options?.gridSpan) tcPrParts.push(`<w:gridSpan w:val="${options.gridSpan}"/>`);
  if (options?.vMerge === "restart") tcPrParts.push(`<w:vMerge w:val="restart"/>`);
  if (options?.vMerge === "continue") tcPrParts.push(`<w:vMerge/>`);
  if (options?.shdFill) tcPrParts.push(`<w:shd w:fill="${options.shdFill}"/>`);
  const tcPr = tcPrParts.length ? `<w:tcPr>${tcPrParts.join("")}</w:tcPr>` : "";

  const rPr = options?.highlight
    ? `<w:rPr><w:highlight w:val="${options.highlight}"/></w:rPr>`
    : "";

  const lines = text.split("\n");
  const runs = lines
    .map((line, i) => `${i > 0 ? "<w:br/>" : ""}<w:t xml:space="preserve">${line}</w:t>`)
    .join("");

  return `<w:tc>${tcPr}<w:p><w:r>${rPr}${runs}</w:r></w:p></w:tc>`;
}

describe("parseTimeRangeInline", () => {
  it("parses standard ranges, split lines, open-ended times, and full-width symbols", () => {
    assert.deepEqual(parseTimeRangeInline("09:00-09:10(10)"), {
      startMinutes: 540,
      durationMinutes: 10,
      parsedDurationFromText: 10,
      durationMismatch: false,
    });
    assert.deepEqual(parseTimeRangeInline("13:40~14:00(20)"), {
      startMinutes: 820,
      durationMinutes: 20,
      parsedDurationFromText: 20,
      durationMismatch: false,
    });
    assert.deepEqual(parseTimeRangeInline("13:40～14:00（2\n0）"), {
      startMinutes: 820,
      durationMinutes: 20,
      parsedDurationFromText: 20,
      durationMismatch: false,
    });
    assert.deepEqual(parseTimeRangeInline("21:30~"), {
      startMinutes: 1290,
      durationMinutes: null,
    });
    assert.deepEqual(parseTimeRangeInline("15:30-"), {
      startMinutes: 930,
      durationMinutes: null,
    });
  });

  it("flags duration mismatches and auto-corrects to clock diff", () => {
    const res = parseTimeRangeInline("13:00-13:20(10)");
    assert.ok(res);
    assert.equal(res.startMinutes, 780);
    assert.equal(res.durationMinutes, 20);
    assert.equal(res.parsedDurationFromText, 10);
    assert.equal(res.durationMismatch, true);
    assert.match(res.warning ?? "", /10.*20/);
  });
});

describe("extractRotationHintsFromRemarks", () => {
  it("extracts roundMinutes and whistleRule accurately", () => {
    const remarks =
      "第一關(10:40~10:50) 10min\n兩短哨換關；一長哨結束並至廣場集合";
    const hints = extractRotationHintsFromRemarks(remarks);
    assert.equal(hints.roundMinutes, 10);
    assert.equal(hints.whistleRule, "兩短哨換關；一長哨結束並至廣場集合");
    assert.equal(hints.isRotationHint, true);

    const perRound = extractRotationHintsFromRemarks("每輪 15 分鐘，注意安全");
    assert.equal(perRound.roundMinutes, 15);
    assert.equal(perRound.isRotationHint, true);

    const standaloneMin = extractRotationHintsFromRemarks("15 min");
    assert.equal(standaloneMin.roundMinutes, 15);
    assert.equal(standaloneMin.isRotationHint, false);

    const whistleOnly = extractRotationHintsFromRemarks("提醒帶哨子");
    assert.equal(whistleOnly.whistleRule, "提醒帶哨子");
    assert.equal(whistleOnly.isRotationHint, false);

    const transitionMin = extractRotationHintsFromRemarks("換場 5min");
    assert.equal(transitionMin.roundMinutes, 5);
    assert.equal(transitionMin.isRotationHint, false);

    const empty = extractRotationHintsFromRemarks("記得帶水壺");
    assert.equal(empty.roundMinutes, null);
    assert.equal(empty.whistleRule, null);
    assert.equal(empty.isRotationHint, false);

    const mentionOnly = extractRotationHintsFromRemarks("總/副召宣布十分鐘後是科學闖關，公布闖關順序、地點");
    assert.equal(mentionOnly.isRotationHint, false);
    const prepOnly = extractRotationHintsFromRemarks("峪綸/見地提醒總務找教學組前備關 科學闖關");
    assert.equal(prepOnly.isRotationHint, false);
  });

  it("does not misclassify drama, breaks, or standalone science experiments during docx import", async () => {
    const bodyXml = `
      <w:tbl>
        <w:tr>
          ${wCell("第一天 2026/01/25", { gridSpan: 5 })}
        </w:tr>
        <w:tr>
          ${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}
        </w:tr>
        <w:tr>
          ${wCell("10:20~10:30(10)")}${wCell("戲劇")}${wCell("活動組")}${wCell("活動中心")}${wCell("提醒總務找教學組前備關 科學闖關")}
        </w:tr>
        <w:tr>
          ${wCell("10:30~10:40(10)")}${wCell("休息時間")}${wCell("總召")}${wCell("活動中心")}${wCell("第一關(10:40~10:50) 10min")}
        </w:tr>
        <w:tr>
          ${wCell("10:40~11:40(60)")}${wCell("科學闖關*4關")}${wCell("教學組")}${wCell("中廊")}${wCell("第一關(10:40~10:50) 10min")}
        </w:tr>
        <w:tr>
          ${wCell("11:40~12:20(40)")}${wCell("科學實驗")}${wCell("教學組")}${wCell("自然教室")}${wCell("氣壓火箭實作")}
        </w:tr>
      </w:tbl>
    `;
    const parsed = await parseScheduleDocx(await buildSyntheticDocx(bodyXml));
    const slots = parsed.days[0].slots;
    assert.equal(slots[0].rotation, undefined);
    assert.equal(slots[1].rotation, undefined);
    assert.equal(slots[2].rotation?.isRotation, true);
    assert.equal(slots[2].rotation?.roundMinutes, 10);
    assert.equal(slots[3].rotation, undefined);
  });
});

describe("parseScheduleDocx", () => {
  it("parses banners, vMerge Walk subItems, highlight colors, duration warnings, campNotes, and skips division-of-labor table", async () => {
    const remarksText = "第一關(10:40~10:50) 10min\n兩短哨換關";
    const bodyXml = `
      <w:p><w:r><w:t>領隊旗與點數規則：準時集合加 1 分。</w:t></w:r></w:p>
      <w:p><w:r><w:t>行前集訓 2026/07/08</w:t></w:r></w:p>
      <w:tbl>
        <w:tr>
          ${wCell("時間")}
          ${wCell("內容")}
          ${wCell("負責人")}
          ${wCell("地點")}
          ${wCell("備註")}
        </w:tr>
        <w:tr>
          ${wCell("09:00-09:30(30)", { highlight: "cyan" })}
          ${wCell("教案演練")}
          ${wCell("小明")}
          ${wCell("201")}
          ${wCell("帶投影筆")}
        </w:tr>
      </w:tbl>
      <w:tbl>
        <w:tr>
          ${wCell("第一天 2026/07/10", { gridSpan: 5, shdFill: "FEF3C7" })}
        </w:tr>
        <w:tr>
          ${wCell("時間")}
          ${wCell("內容")}
          ${wCell("負責人")}
          ${wCell("地點")}
          ${wCell("備註")}
        </w:tr>
        <w:tr>
          ${wCell("10:40~11:30(50)", { vMerge: "restart", shdFill: "DCFCE7" })}
          ${wCell("大地闖關")}
          ${wCell("關主組")}
          ${wCell("操場")}
          ${wCell(remarksText)}
        </w:tr>
        <w:tr>
          ${wCell("", { vMerge: "continue" })}
          ${wCell("Walk")}
          ${wCell("隊輔")}
          ${wCell("走廊")}
          ${wCell("帶隊洗手")}
        </w:tr>
        <w:tr>
          ${wCell("13:00-13:20(10)", { highlight: "red" })}
          ${wCell("4Q 課程")}
          ${wCell("講師")}
          ${wCell("禮堂")}
          ${wCell("")}
        </w:tr>
        <w:tr>
          ${wCell("15:30~", { highlight: "magenta" })}
          ${wCell("閉幕典禮")}
          ${wCell("總召")}
          ${wCell("禮堂")}
          ${wCell("")}
        </w:tr>
      </w:tbl>
      <w:tbl>
        <w:tr>
          ${wCell("組別")}
          ${wCell("內容")}
          ${wCell("負責人")}
          ${wCell("備註")}
        </w:tr>
        <w:tr>
          ${wCell("器材組")}
          ${wCell("搬運桌椅")}
          ${wCell("阿華")}
          ${wCell("早到")}
        </w:tr>
      </w:tbl>
    `;

    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes);

    assert.equal(result.sourceKind, "docx");
    assert.match(result.campNotes, /領隊旗與點數規則/);
    assert.equal(result.days.length, 2);

    // Training day
    assert.equal(result.days[0].phase, "training");
    assert.equal(result.days[0].date, "2026-07-08");
    assert.equal(result.days[0].slots[0].color, "teaching");

    // Camp day 1
    const day1 = result.days[1];
    assert.equal(day1.phase, "camp");
    assert.equal(day1.campDayKey, "Day 1");
    assert.equal(day1.date, "2026-07-10");
    assert.equal(day1.slots.length, 3);

    // Slot 0: rotation + vMerge Walk sub-item + remarks preserved verbatim
    const rotSlot = day1.slots[0];
    assert.equal(rotSlot.title, "大地闖關");
    assert.equal(rotSlot.color, "activity");
    assert.equal(rotSlot.remarks, remarksText);
    assert.equal(rotSlot.rotation?.isRotation, true);
    assert.equal(rotSlot.rotation?.roundMinutes, 10);
    assert.equal(rotSlot.rotation?.whistleRule, "兩短哨換關");
    assert.equal(rotSlot.subItems?.length, 1);
    assert.equal(rotSlot.subItems?.[0].title, "Walk");
    assert.equal(rotSlot.subItems?.[0].remarks, "帶隊洗手");

    // Slot 1: duration mismatch corrected & warned
    assert.equal(day1.slots[1].durationMinutes, 20);
    assert.equal(day1.slots[1].color, "course");

    // Slot 2: open-ended time & ceremony color
    assert.equal(day1.slots[2].durationMinutes, null);
    assert.equal(day1.slots[2].color, "ceremony");

    // Warnings include mismatch AND skipped division-of-labor table
    assert.ok(result.warnings.some((w) => w.message.includes("自動依起訖修正")));
    assert.ok(result.warnings.some((w) => w.message.includes("已略過分工表")));
  });

  it("reads tables wrapped inside w:sdt/w:sdtContent (Google Docs content controls)", async () => {
    const bodyXml = `
      <w:tbl>
        <w:tr>${wCell("01/26第二天", { gridSpan: 5, shdFill: "A6A6A6" })}</w:tr>
        <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
        <w:tr>${wCell("09:00-09:30(30)")}${wCell("早操")}${wCell("教學組")}${wCell("活動中心")}${wCell("")}</w:tr>
      </w:tbl>
      <w:sdt>
        <w:sdtPr><w:lock w:val="contentLocked"/></w:sdtPr>
        <w:sdtContent>
          <w:tbl>
            <w:tr>${wCell("01/27第三天", { gridSpan: 5, shdFill: "A6A6A6" })}</w:tr>
            <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
            <w:tr>${wCell("14:40-15:20(40)")}${wCell("結業式")}${wCell("總召")}${wCell("禮堂")}${wCell("")}</w:tr>
          </w:tbl>
        </w:sdtContent>
      </w:sdt>
    `;
    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes, { referenceDate: "2026-01-25" });

    assert.equal(result.days.length, 2);
    assert.equal(result.days[0].campDayKey, "Day 2");
    assert.equal(result.days[0].date, "2026-01-26");
    assert.equal(result.days[1].campDayKey, "Day 3");
    assert.equal(result.days[1].date, "2026-01-27");
    assert.equal(result.days[1].slots[0].title, "結業式");
  });

  it("never misclassifies data rows with 時間/地點/教室 as table headers", async () => {
    const bodyXml = `
      <w:tbl>
        <w:tr>${wCell("01/25第一天", { gridSpan: 5, shdFill: "A6A6A6" })}</w:tr>
        <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
        <w:tr>${wCell("10:30-10:40(10)")}${wCell("休息時間")}${wCell("總召")}${wCell("活動中心")}${wCell("宣布闖關地點")}</w:tr>
        <w:tr>${wCell("13:10-13:30(20)")}${wCell("小隊時間")}${wCell("隊輔")}${wCell("活動中心")}${wCell("帶隊回教室")}</w:tr>
        <w:tr>${wCell("19:30~21:30(120)")}${wCell("晚會")}${wCell("裕喆")}${wCell("英文教室")}${wCell("發卡片")}</w:tr>
      </w:tbl>
    `;
    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes);

    assert.equal(result.days[0].slots.length, 3);
    assert.equal(result.days[0].slots[0].title, "休息時間");
    assert.equal(result.days[0].slots[0].location, "活動中心");
    assert.equal(result.days[0].slots[1].title, "小隊時間");
    assert.equal(result.days[0].slots[2].title, "晚會");
    assert.equal(result.days[0].slots[2].assignee, "裕喆");
    assert.equal(result.days[0].slots[2].location, "英文教室");
    assert.equal(result.days[0].slots[2].remarks, "發卡片");
  });

  it("inherits non-time vMerge cells, preserves remarks after horizontal gridSpan, and skips empty spacer rows", async () => {
    const bodyXml = `
      <w:tbl>
        <w:tr>${wCell("01/24 Day 00 (駐站)", { gridSpan: 5, shdFill: "B7B7B7" })}</w:tr>
        <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
        <w:tr>${wCell("09:00-09:10(10)")}${wCell("簽到")}${wCell("淑玲")}${wCell("204", { vMerge: "restart" })}${wCell("訂便當")}</w:tr>
        <w:tr>${wCell("09:10-09:30(20)")}${wCell("相見歡")}${wCell("庭逸")}${wCell("", { vMerge: "continue" })}${wCell("破冰")}</w:tr>
        <w:tr>${wCell("09:30-10:00(30)")}${wCell("說明會")}${wCell("召組")}${wCell("", { vMerge: "continue" })}${wCell("注意事項")}</w:tr>
        <w:tr>${wCell("16:00~19:00(180)", { vMerge: "restart" })}${wCell("宣布吃晚餐時間", { gridSpan: 3, vMerge: "restart" })}${wCell("教室18:30上鎖", { vMerge: "restart" })}</w:tr>
        <w:tr>${wCell("", { vMerge: "continue" })}${wCell("", { gridSpan: 3, vMerge: "continue" })}${wCell("", { vMerge: "continue" })}</w:tr>
        <w:tr>${wCell("", { vMerge: "continue" })}${wCell("", { gridSpan: 3, vMerge: "continue" })}${wCell("", { vMerge: "continue" })}</w:tr>
        <w:tr>${wCell("19:00-20:00(60)")}${wCell("晚會")}${wCell("裕喆")}${wCell("")}${wCell("")}</w:tr>
      </w:tbl>
    `;
    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes);

    assert.equal(result.days.length, 1);
    const slots = result.days[0].slots;
    assert.equal(slots.length, 5);
    assert.equal(slots[0].location, "204");
    assert.equal(slots[1].location, "204");
    assert.equal(slots[2].location, "204");

    assert.equal(slots[3].title, "宣布吃晚餐時間");
    assert.equal(slots[3].assignee, "");
    assert.equal(slots[3].location, "");
    assert.equal(slots[3].remarks, "教室18:30上鎖");
    assert.equal(slots[3].subItems, undefined);

    assert.equal(slots[4].title, "晚會");
    assert.equal(slots[4].assignee, "裕喆");
  });

  it("classifies Day 01..03 under 集訓 heading as training phase with cross-year referenceDate inference", async () => {
    const bodyXml = `
      <w:p><w:r><w:t>集訓：</w:t></w:r></w:p>
      <w:tbl>
        <w:tr>${wCell("01/21 Day 01 北科四教", { gridSpan: 5, shdFill: "FFFF00" })}</w:tr>
        <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
        <w:tr>${wCell("09:00-09:10(10)")}${wCell("簽到")}${wCell("淑玲")}${wCell("204")}${wCell("")}</w:tr>
      </w:tbl>
      <w:tbl>
        <w:tr>${wCell("01/22 Day 02 北科四教", { gridSpan: 5, shdFill: "FFFF00" })}</w:tr>
        <w:tr>${wCell("09:00-09:10(10)")}${wCell("簽到")}${wCell("淑玲")}${wCell("204")}${wCell("")}</w:tr>
      </w:tbl>
      <w:tbl>
        <w:tr>${wCell("01/25第一天", { gridSpan: 5, shdFill: "A6A6A6" })}</w:tr>
        <w:tr>${wCell("09:00-09:20(20)")}${wCell("相見歡")}${wCell("庭逸")}${wCell("操場")}${wCell("")}</w:tr>
      </w:tbl>
    `;
    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes, { referenceDate: "2025-12-30" });

    assert.equal(result.days.length, 3);
    assert.equal(result.days[0].phase, "training");
    assert.equal(result.days[0].campDayKey, undefined);
    assert.equal(result.days[0].date, "2026-01-21");
    assert.equal(result.days[1].phase, "training");
    assert.equal(result.days[1].campDayKey, undefined);
    assert.equal(result.days[1].date, "2026-01-22");
    assert.equal(result.days[2].phase, "camp");
    assert.equal(result.days[2].campDayKey, "Day 1");
    assert.equal(result.days[2].date, "2026-01-25");
  });

  it("promotes actual activity over leading Walk in vertically merged time slots", async () => {
    const bodyXml = `
      <w:tbl>
        <w:tr>${wCell("01/25第一天", { gridSpan: 5, shdFill: "A6A6A6" })}</w:tr>
        <w:tr>${wCell("時間")}${wCell("內容")}${wCell("負責人")}${wCell("地點")}${wCell("備註")}</w:tr>
        <w:tr>${wCell("15:10-15:20(10)", { vMerge: "restart" })}${wCell("Walk")}${wCell("")}${wCell("")}${wCell("隊輔帶隊前往放學地點")}</w:tr>
        <w:tr>${wCell("", { vMerge: "continue" })}${wCell("老鷹抓小雞")}${wCell("庭逸/見地")}${wCell("戶外")}${wCell("先拿書包找空地玩遊戲")}</w:tr>
      </w:tbl>
    `;
    const bytes = await buildSyntheticDocx(bodyXml);
    const result = await parseScheduleDocx(bytes);

    assert.equal(result.days[0].slots.length, 1);
    const slot = result.days[0].slots[0];
    assert.equal(slot.title, "老鷹抓小雞");
    assert.equal(slot.assignee, "庭逸/見地");
    assert.equal(slot.location, "戶外");
    assert.equal(slot.remarks, "先拿書包找空地玩遊戲");
    assert.equal(slot.subItems?.length, 1);
    assert.equal(slot.subItems?.[0].title, "Walk");
    assert.equal(slot.subItems?.[0].remarks, "隊輔帶隊前往放學地點");
  });
});

describe("parseScheduleXlsx", () => {
  it("parses merged day banners and vertically merged subItems", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["駐站 2026/07/09", "", "", "", ""],
      ["時間", "內容", "負責人", "地點", "備註"],
      ["09:00-10:00(60)", "場佈", "全體", "國小", "先搬桌子"],
      ["", "Walk", "隊輔", "穿堂", "確認動線"],
      ["第二天 2026/07/11", "", "", "", ""],
      ["時間", "內容", "負責人", "地點", "備註"],
      ["13:40~14:00(20)", "午休", "隊輔", "教室", ""],
    ]);
    ws["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 4 } },
      { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
      { s: { r: 4, c: 0 }, e: { r: 4, c: 4 } },
    ];
    XLSX.utils.book_append_sheet(wb, ws, "總流程");

    const notesWs = XLSX.utils.aoa_to_sheet([["請記得準時點名"]]);
    XLSX.utils.book_append_sheet(wb, notesWs, "備註");

    const bytes = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    const result = parseScheduleXlsx(bytes);

    assert.equal(result.sourceKind, "xlsx");
    assert.equal(result.campNotes, "請記得準時點名");
    assert.equal(result.days.length, 2);
    assert.equal(result.days[0].phase, "stationing");
    assert.equal(result.days[0].slots[0].subItems?.length, 1);
    assert.equal(result.days[0].slots[0].subItems?.[0].title, "Walk");
    assert.equal(result.days[1].phase, "camp");
    assert.equal(result.days[1].campDayKey, "Day 2");
    assert.equal(result.days[1].slots[0].durationMinutes, 20);
  });

  it("inherits vertically merged non-time cells, preserves remarks after 2D merges, and skips spacer rows", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["01/25第一天", "", "", "", ""],
      ["時間", "內容", "負責人", "地點", "備註"],
      ["09:00-09:10(10)", "簽到", "淑玲", "204", "點名"],
      ["09:10-09:30(20)", "相見歡", "庭逸", "", "破冰"],
      ["16:00~19:00(180)", "晚餐時間", "", "", "18:30上鎖"],
      ["", "", "", "", ""],
      ["19:00-20:00(60)", "晚會", "裕喆", "英文教室", ""],
    ]);
    ws["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 4 } },
      { s: { r: 2, c: 3 }, e: { r: 3, c: 3 } },
      { s: { r: 4, c: 0 }, e: { r: 5, c: 0 } },
      { s: { r: 4, c: 1 }, e: { r: 5, c: 3 } },
      { s: { r: 4, c: 4 }, e: { r: 5, c: 4 } },
    ];
    XLSX.utils.book_append_sheet(wb, ws, "總流程");

    const bytes = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    const result = parseScheduleXlsx(bytes, { referenceDate: "2026-01-25" });

    assert.equal(result.days.length, 1);
    assert.equal(result.days[0].date, "2026-01-25");
    const slots = result.days[0].slots;
    assert.equal(slots.length, 4);
    assert.equal(slots[0].location, "204");
    assert.equal(slots[1].location, "204");
    assert.equal(slots[2].title, "晚餐時間");
    assert.equal(slots[2].remarks, "18:30上鎖");
    assert.equal(slots[2].subItems, undefined);
    assert.equal(slots[3].title, "晚會");
    assert.equal(slots[3].assignee, "裕喆");
    assert.equal(slots[3].location, "英文教室");
  });
});

describe("Google URL SSRF allowlist validation", () => {
  it("accepts valid Google Docs and Sheets HTTPS URLs and rebuilds exportUrl", () => {
    const docTarget = parseGoogleScheduleUrl(
      "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/edit?usp=sharing"
    );
    assert.deepEqual(docTarget, {
      kind: "google-docs",
      docId: "1AbCdEfGhIjKlMnOpQrStUvWxYz12345",
      exportUrl: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/export?format=docx",
    });

    const sheetTarget = parseGoogleScheduleUrl(
      "https://docs.google.com/spreadsheets/d/1234567890abcdef_GHIJ/view#gid=0"
    );
    assert.deepEqual(sheetTarget, {
      kind: "google-sheets",
      docId: "1234567890abcdef_GHIJ",
      exportUrl: "https://docs.google.com/spreadsheets/d/1234567890abcdef_GHIJ/export?format=xlsx",
    });
  });

  it("rejects evil hosts, http://, credentials, ports, non-export paths, and IP literals", () => {
    const invalidUrls = [
      "http://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://evil.example.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://docs.google.com.evil.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://user:pass@docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://docs.google.com:8443/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://docs.google.com/uc?id=1AbCdEfGhIjKlMnOpQrStUvWxYz",
      "https://127.0.0.1/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      "https://169.254.169.254/latest/meta-data/",
      "file:///etc/passwd",
      "not-a-url",
    ];
    for (const url of invalidUrls) {
      assert.equal(parseGoogleScheduleUrl(url), null, `should reject ${url}`);
    }
  });

  it("validates redirect targets stay on *.google.com or *.googleusercontent.com", () => {
    assert.equal(isAllowedGoogleRedirectUrl("https://doc-0g-12-docs.googleusercontent.com/export/abc"), true);
    assert.equal(isAllowedGoogleRedirectUrl("https://accounts.google.com/ServiceLogin"), true);
    assert.equal(isAllowedGoogleRedirectUrl("https://evil-google.com/export"), false);
    assert.equal(isAllowedGoogleRedirectUrl("http://doc-0g.googleusercontent.com/export"), false);
  });
});

describe("schedule-export smoke & roundtrip", () => {
  const sampleSchedule: CampSchedule = {
    campId: "camp-2026",
    ownerId: "owner-1",
    campNotes: "請全體隊輔提前 10 分鐘集合。",
    updatedAt: 1700000000000,
    days: [
      {
        id: "d1",
        phase: "camp",
        campDayKey: "Day 1",
        label: "第一天",
        date: "2026-07-10",
        venue: "大禮堂",
        slots: [
          {
            id: "s1",
            startMinutes: 540,
            durationMinutes: 50,
            title: "大地闖關",
            assignee: "關主組",
            location: "操場",
            remarks: "每輪 10 分；兩短哨換關",
            color: "activity",
            subItems: [
              {
                id: "sub1",
                title: "Walk",
                assignee: "隊輔",
                location: "走廊",
                remarks: "帶隊回教室",
              },
            ],
          },
          {
            id: "s2",
            startMinutes: 1290,
            durationMinutes: null,
            title: "就寢",
            assignee: "總召",
            location: "宿營區",
            remarks: "",
            color: "ceremony",
          },
        ],
      },
    ],
  };

  it("exports non-empty xlsx blob and roundtrips via parseScheduleXlsx", async () => {
    const blob = exportScheduleXlsx(sampleSchedule, "2026 崇德營");
    assert.ok(blob.size > 0);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parsed = parseScheduleXlsx(bytes);
    assert.equal(parsed.days.length, 1);
    assert.equal(parsed.days[0].campDayKey, "Day 1");
    assert.equal(parsed.days[0].slots.length, 2);
    assert.equal(parsed.days[0].slots[0].subItems?.length, 1);
    assert.equal(parsed.days[0].slots[0].subItems?.[0].title, "Walk");
    assert.match(parsed.campNotes, /提前 10 分鐘集合/);
  });

  it("exports non-empty docx blob and roundtrips via parseScheduleDocx", async () => {
    const blob = await exportScheduleDocx(sampleSchedule, "2026 崇德營");
    assert.ok(blob.size > 0);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parsed = await parseScheduleDocx(bytes);
    assert.equal(parsed.days.length, 1);
    assert.equal(parsed.days[0].campDayKey, "Day 1");
    assert.equal(parsed.days[0].slots.length, 2);
    assert.equal(parsed.days[0].slots[0].color, "activity");
    assert.equal(parsed.days[0].slots[0].subItems?.length, 1);
    assert.equal(parsed.days[0].slots[0].subItems?.[0].title, "Walk");
    assert.equal(parsed.days[0].slots[1].durationMinutes, null);
    assert.match(parsed.campNotes, /提前 10 分鐘集合/);
  });
});
