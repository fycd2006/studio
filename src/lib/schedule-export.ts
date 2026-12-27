import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import * as XLSX from "xlsx";
import type {
  CampSchedule,
  ScheduleDay,
  ScheduleHighlightColor,
  SchedulePhase,
  ScheduleSlot,
} from "@/types/schedule";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const PHASE_LABEL: Record<SchedulePhase, string> = {
  training: "集訓",
  stationing: "駐站",
  camp: "營期",
  other: "其他",
};

const COLOR_FILL: Record<ScheduleHighlightColor, string | undefined> = {
  none: undefined,
  teaching: "DBEAFE",
  activity: "DCFCE7",
  course: "FEE2E2",
  ceremony: "F3E8FF",
};

function formatClock(minutes: number): string {
  const safe = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(safe / 60)).padStart(2, "0");
  const mm = String(safe % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatSlotTimeText(slot: Pick<ScheduleSlot, "startMinutes" | "durationMinutes">): string {
  const start = formatClock(slot.startMinutes);
  if (slot.durationMinutes === null) {
    return `${start}-`;
  }
  const end = formatClock(slot.startMinutes + slot.durationMinutes);
  return `${start}-${end}(${slot.durationMinutes})`;
}

export interface ScheduleExportOptions {
  crew?: boolean;
}

interface CrewExportSlot {
  startMinutes: number;
  durationMinutes: number | null;
  title: string;
  color: ScheduleHighlightColor;
}

interface CrewExportDay {
  phase: SchedulePhase;
  label: string;
  date?: string;
  slots: CrewExportSlot[];
}

/** 先濾掉組員視角不顯示的欄位，確保不會意外落進匯出檔。 */
function toCrewExportDays(schedule: CampSchedule): CrewExportDay[] {
  return schedule.days.map((day) => ({
    phase: day.phase,
    label: day.label,
    date: day.date,
    slots: [...day.slots]
      .sort((a, b) => a.startMinutes - b.startMinutes)
      .map((slot) => ({
        startMinutes: slot.startMinutes,
        durationMinutes: slot.durationMinutes,
        title: slot.title,
        color: slot.color,
      })),
  }));
}

function formatDayBanner(day: ScheduleDay): string {
  const parts = [`[${PHASE_LABEL[day.phase]}] ${day.label}`];
  if (day.date) parts.push(day.date);
  if (day.venue) parts.push(day.venue);
  return parts.join(" · ");
}

function formatCrewDayBanner(day: Pick<CrewExportDay, "phase" | "label" | "date">): string {
  const parts = [`[${PHASE_LABEL[day.phase]}] ${day.label}`];
  if (day.date) parts.push(day.date);
  return parts.join(" · ");
}

function sanitizeFileStem(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "營隊流程表"
  );
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned =
    raw
      .replace(/[\\/:*?[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 31) || "流程表";
  let candidate = cleaned;
  let counter = 2;
  while (used.has(candidate)) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

function textParagraphs(text: string, options?: { bold?: boolean; center?: boolean }): Paragraph[] {
  const lines = (text || "").split(/\r?\n/);
  return lines.map(
    (line) =>
      new Paragraph({
        alignment: options?.center ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 20 },
        children: [
          new TextRun({
            text: line || " ",
            bold: options?.bold,
            size: 20,
          }),
        ],
      })
  );
}

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
  left: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
  right: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
};

function makeCell(
  text: string,
  options?: {
    fill?: string;
    bold?: boolean;
    center?: boolean;
    columnSpan?: number;
    rowSpan?: number;
    widthPct?: number;
  }
): TableCell {
  return new TableCell({
    columnSpan: options?.columnSpan,
    rowSpan: options?.rowSpan,
    width: options?.widthPct
      ? { size: options.widthPct, type: WidthType.PERCENTAGE }
      : undefined,
    verticalAlign: VerticalAlign.CENTER,
    borders: CELL_BORDERS,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    shading: options?.fill
      ? { type: ShadingType.CLEAR, color: "auto", fill: options.fill }
      : undefined,
    children: textParagraphs(text, { bold: options?.bold, center: options?.center }),
  });
}

/**
 * 將營隊流程表匯出為 Word `.docx` Blob（含階段/日期標題列、色票底色、合併時間欄子項目與營期備忘）。
 */
export async function exportScheduleDocx(
  schedule: CampSchedule,
  campName?: string,
  options?: ScheduleExportOptions
): Promise<Blob> {
  const titleText = campName ? `${campName} 流程表` : "營隊流程表";
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: titleText, bold: true, size: 32 })],
    }),
  ];

  if (options?.crew) {
    const crewDays = toCrewExportDays(schedule);
    for (const day of crewDays) {
      const rows: TableRow[] = [
        new TableRow({
          children: [
            makeCell(formatCrewDayBanner(day), {
              fill: "FEF3C7",
              bold: true,
              center: true,
              columnSpan: 2,
            }),
          ],
        }),
        new TableRow({
          tableHeader: true,
          children: [
            makeCell("時間", { fill: "F1F5F9", bold: true, center: true, widthPct: 28 }),
            makeCell("內容", { fill: "F1F5F9", bold: true, center: true, widthPct: 72 }),
          ],
        }),
      ];

      for (const slot of day.slots) {
        const fill = COLOR_FILL[slot.color];
        rows.push(
          new TableRow({
            children: [
              makeCell(formatSlotTimeText(slot), {
                fill,
                center: true,
                widthPct: 28,
              }),
              makeCell(slot.title, { fill, widthPct: 72 }),
            ],
          })
        );
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows,
        }),
        new Paragraph({ spacing: { after: 200 }, children: [] })
      );
    }

    const doc = new Document({
      sections: [{ children }],
    });
    const buffer = await Packer.toArrayBuffer(doc);
    return new Blob([buffer], { type: DOCX_MIME });
  }

  for (const day of schedule.days) {
    const rows: TableRow[] = [
      new TableRow({
        children: [
          makeCell(formatDayBanner(day), {
            fill: "FEF3C7",
            bold: true,
            center: true,
            columnSpan: 5,
          }),
        ],
      }),
      new TableRow({
        tableHeader: true,
        children: [
          makeCell("時間", { fill: "F1F5F9", bold: true, center: true, widthPct: 18 }),
          makeCell("內容", { fill: "F1F5F9", bold: true, center: true, widthPct: 28 }),
          makeCell("負責人", { fill: "F1F5F9", bold: true, center: true, widthPct: 16 }),
          makeCell("地點", { fill: "F1F5F9", bold: true, center: true, widthPct: 16 }),
          makeCell("備註", { fill: "F1F5F9", bold: true, center: true, widthPct: 22 }),
        ],
      }),
    ];

    for (const slot of day.slots) {
      const fill = COLOR_FILL[slot.color];
      const subItems = slot.subItems ?? [];
      const rowSpan = subItems.length > 0 ? 1 + subItems.length : undefined;

      rows.push(
        new TableRow({
          children: [
            makeCell(formatSlotTimeText(slot), {
              fill,
              center: true,
              rowSpan,
              widthPct: 18,
            }),
            makeCell(slot.title, { fill, widthPct: 28 }),
            makeCell(slot.assignee, { fill, widthPct: 16 }),
            makeCell(slot.location, { fill, widthPct: 16 }),
            makeCell(slot.remarks, { fill, widthPct: 22 }),
          ],
        })
      );

      for (const sub of subItems) {
        rows.push(
          new TableRow({
            children: [
              makeCell(sub.title, { fill, widthPct: 28 }),
              makeCell(sub.assignee, { fill, widthPct: 16 }),
              makeCell(sub.location, { fill, widthPct: 16 }),
              makeCell(sub.remarks, { fill, widthPct: 22 }),
            ],
          })
        );
      }
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows,
      }),
      new Paragraph({ spacing: { after: 200 }, children: [] })
    );
  }

  if (schedule.campNotes?.trim()) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [new TextRun({ text: "營期共通備忘", bold: true, size: 24 })],
      }),
      ...textParagraphs(schedule.campNotes)
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });

  const buffer = await Packer.toArrayBuffer(doc);
  return new Blob([buffer], { type: DOCX_MIME });
}

/**
 * 將營隊流程表匯出為 Excel `.xlsx` Blob（每日一張工作表並正確合併子項目時間欄）。
 */
export function exportScheduleXlsx(
  schedule: CampSchedule,
  campName?: string,
  options?: ScheduleExportOptions
): Blob {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  if (options?.crew) {
    const crewDays = toCrewExportDays(schedule);
    if (crewDays.length === 0) {
      const emptySheet = XLSX.utils.aoa_to_sheet([
        [campName ? `${campName} 流程表` : "營隊流程表", ""],
        ["時間", "內容"],
      ]);
      emptySheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
      emptySheet["!cols"] = [{ wch: 20 }, { wch: 44 }];
      XLSX.utils.book_append_sheet(wb, emptySheet, sanitizeSheetName("流程表", usedNames));
    }

    for (const day of crewDays) {
      const aoa: string[][] = [
        [formatCrewDayBanner(day), ""],
        ["時間", "內容"],
      ];
      const merges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];

      for (const slot of day.slots) {
        aoa.push([formatSlotTimeText(slot), slot.title]);
      }

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!merges"] = merges;
      ws["!cols"] = [{ wch: 20 }, { wch: 44 }];
      XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(day.label, usedNames));
    }

    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    return new Blob([out], { type: XLSX_MIME });
  }

  if (schedule.days.length === 0) {
    const emptySheet = XLSX.utils.aoa_to_sheet([
      [campName ? `${campName} 流程表` : "營隊流程表"],
      ["時間", "內容", "負責人", "地點", "備註"],
    ]);
    XLSX.utils.book_append_sheet(wb, emptySheet, sanitizeSheetName("流程表", usedNames));
  }

  for (const day of schedule.days) {
    const aoa: string[][] = [
      [formatDayBanner(day), "", "", "", ""],
      ["時間", "內容", "負責人", "地點", "備註"],
    ];
    const merges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];

    for (const slot of day.slots) {
      const startRow = aoa.length;
      aoa.push([
        formatSlotTimeText(slot),
        slot.title,
        slot.assignee,
        slot.location,
        slot.remarks,
      ]);

      const subItems = slot.subItems ?? [];
      for (const sub of subItems) {
        aoa.push(["", sub.title, sub.assignee, sub.location, sub.remarks]);
      }

      if (subItems.length > 0) {
        merges.push({
          s: { r: startRow, c: 0 },
          e: { r: startRow + subItems.length, c: 0 },
        });
      }
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!merges"] = merges;
    ws["!cols"] = [
      { wch: 18 },
      { wch: 28 },
      { wch: 16 },
      { wch: 16 },
      { wch: 36 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(day.label, usedNames));
  }

  if (schedule.campNotes?.trim()) {
    const noteLines = schedule.campNotes
      .split(/\r?\n/)
      .map((line) => [line]);
    const notesSheet = XLSX.utils.aoa_to_sheet([["營期共通備忘"], ...noteLines]);
    notesSheet["!cols"] = [{ wch: 80 }];
    XLSX.utils.book_append_sheet(wb, notesSheet, sanitizeSheetName("營期備忘", usedNames));
  }

  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([out], { type: XLSX_MIME });
}

async function saveBlob(blob: Blob, fileName: string): Promise<void> {
  const fileSaverModule = await import("file-saver");
  const saveAs = fileSaverModule.saveAs ?? fileSaverModule.default;
  saveAs(blob, fileName);
}

/**
 * 下載 Word `.docx` 流程表檔案。
 */
export async function downloadScheduleDocx(
  schedule: CampSchedule,
  campName?: string,
  options?: ScheduleExportOptions
): Promise<void> {
  const blob = await exportScheduleDocx(schedule, campName, options);
  const fileName = `${sanitizeFileStem(campName ? `${campName}_流程表` : "營隊流程表")}.docx`;
  await saveBlob(blob, fileName);
}

/**
 * 下載 Excel `.xlsx` 流程表檔案。
 */
export function downloadScheduleXlsx(
  schedule: CampSchedule,
  campName?: string,
  options?: ScheduleExportOptions
): void {
  const blob = exportScheduleXlsx(schedule, campName, options);
  const fileName = `${sanitizeFileStem(campName ? `${campName}_流程表` : "營隊流程表")}.xlsx`;
  void saveBlob(blob, fileName);
}
