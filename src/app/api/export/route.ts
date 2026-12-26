import { NextRequest, NextResponse } from "next/server";
import { MAX_BATCH_PLANS } from "@/lib/export-batch";
import JSZip from "jszip";
import * as docx from "docx";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { LessonPlan } from "@/types/plan";
import { stripHtml } from "@/lib/utils";
import {
  buildContentDispositionHeader,
  buildPlanBaseFileName,
  deduplicateFileName,
  htmlToPlainText,
  resolvePlanMembers,
  stripInvalidXmlChars,
} from "@/lib/export-filename";
import { createRichDocxRenderer } from "@/lib/rich-docx";
import { parseRichBlocks } from "@/lib/rich-export";
import { generatePlanPdfBuffer } from "@/lib/pdf-generator";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME = "application/pdf";
const ZIP_MIME = "application/zip";
const MAX_CANVAS_IMAGE_BASE64_CHARS = 7_000_000;
const EXPORT_CONCURRENCY = 4;

const formatPropRemarks = (prop: {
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

const parseImageDimensions = (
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

const fitDocxImageDimensions = (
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

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sectionTitle = (label: string) =>
  new Paragraph({
    children: [
      new TextRun({
        text: label,
        bold: true,
        size: 30,
        color: "E67E22",
      }),
    ],
    spacing: { before: 260, after: 120 },
    border: {
      bottom: {
        color: "CBD5E1",
        style: BorderStyle.SINGLE,
        size: 4,
      },
    },
  });

const sectionBody = (value?: string) => {
  const content = htmlToPlainText(value) || "無";
  return content.split("\n").map(
    (line) =>
      new Paragraph({
        children: [new TextRun({ text: line || " ", size: 24, color: "1E293B" })],
        spacing: { after: 80 },
      })
  );
};

const buildDocxBuffer = async (plan: LessonPlan) => {
  const rich = createRichDocxRenderer(docx);
  const scheduledName = stripHtml(stripInvalidXmlChars(plan.scheduledName)).trim() || "教案";
  const activityName = stripHtml(stripInvalidXmlChars(plan.activityName)).trim() || "未命名教案";
  const isScriptMode = scheduledName === "劇本";
  const membersText = resolvePlanMembers(plan);

  const propsRows = (plan.props || []).filter(
    (p) => p.name || p.quantity || p.unit || p.remarks || p.isFromClub || p.isToPurchase
  );

  const propsTable =
    propsRows.length > 0
      ? new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "項目名稱", alignment: AlignmentType.CENTER })] }),
                new TableCell({ children: [new Paragraph({ text: "數量", alignment: AlignmentType.CENTER })] }),
                new TableCell({ children: [new Paragraph({ text: "單位", alignment: AlignmentType.CENTER })] }),
                new TableCell({ children: [new Paragraph({ text: "備註", alignment: AlignmentType.CENTER })] }),
              ],
            }),
            ...propsRows.map(
              (item) =>
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph(stripHtml(stripInvalidXmlChars(item.name)))] }),
                    new TableCell({
                      children: [
                        new Paragraph({
                          text: stripHtml(stripInvalidXmlChars(item.quantity)),
                          alignment: AlignmentType.CENTER,
                        }),
                      ],
                    }),
                    new TableCell({
                      children: [
                        new Paragraph({
                          text: item.unit === "custom" ? "" : stripHtml(stripInvalidXmlChars(item.unit)),
                          alignment: AlignmentType.CENTER,
                        }),
                      ],
                    }),
                    new TableCell({ children: [new Paragraph(formatPropRemarks(item))] }),
                  ],
                })
            ),
          ],
        })
      : new Paragraph({ text: "目前無道具資訊" });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      children: [
        new TextRun({
          text: `${scheduledName} - ${activityName}`,
          bold: true,
          size: 36,
        }),
      ],
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
    }),
  ];

  if (!isScriptMode) {
    children.push(
      sectionTitle("【教案成員】"),
      ...sectionBody(membersText),
      sectionTitle("【教案時間】"),
      ...sectionBody(plan.time || "無"),
      sectionTitle("【教案地點】"),
      ...sectionBody(plan.location || "無")
    );
  }

  children.push(sectionTitle("【教案目的】"), ...rich.section(plan.purpose));

  if (!isScriptMode) {
    children.push(sectionTitle("【教案流程】"), ...rich.section(plan.process));
  }

  if (plan.canvasImage && typeof plan.canvasImage === "string") {
    const imgMatch = plan.canvasImage.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
    if (imgMatch?.[2]) {
      const imgBuffer = Buffer.from(imgMatch[2], "base64");
      const imgType = imgMatch[1].toLowerCase() === "png" ? "png" : "jpg";
      const transformation = fitDocxImageDimensions(imgBuffer, imgType === "png");
      children.push(
        sectionTitle("【教案視覺圖表】"),
        new Paragraph({
          children: [
            new ImageRun({
              data: imgBuffer,
              type: imgType,
              transformation,
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 240 },
        })
      );
    }
  }

  children.push(sectionTitle("【教案內容說明】"), ...rich.section(plan.content));

  if (!isScriptMode && parseRichBlocks(plan.divisionOfLabor).length) {
    children.push(sectionTitle("【分工】"), ...rich.section(plan.divisionOfLabor));
  }

  children.push(sectionTitle("【道具表】"), propsTable);

  if (!isScriptMode) {
    children.push(sectionTitle("【開場與結語】"), ...rich.section(plan.openingClosingRemarks));
  }

  children.push(sectionTitle("【備註】"), ...rich.section(plan.remarks));

  const doc = new Document({
    numbering: rich.numbering,
    sections: [
      {
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!isPlainRecord(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const plans = body.plans;
    const plan = body.plan;
    const format = body.format;

    // Let the existing single-document fallback handle oversized canvases.
    // Never return a successful Word file with the canvas silently omitted.
    const tooLarge = (item: unknown) => {
      if (!isPlainRecord(item) || typeof item.canvasImage !== "string") return false;
      const prefix = /^data:image\/(png|jpeg|jpg);base64,/i.exec(item.canvasImage);
      return !!prefix && item.canvasImage.length - prefix[0].length > MAX_CANVAS_IMAGE_BASE64_CHARS;
    };
    if (format === "word" && (Array.isArray(plans) ? plans.some(tooLarge) : tooLarge(plan))) {
      return NextResponse.json({ error: "Canvas image too large" }, { status: 413 });
    }

    if (Array.isArray(plans) && (format === "word" || format === "pdf")) {
      if (plans.length === 0 || plans.length > MAX_BATCH_PLANS) {
        return NextResponse.json({ error: "Batch plan count out of range" }, { status: 400 });
      }
      if (!plans.every(isPlainRecord)) {
        return NextResponse.json({ error: "Invalid plan item in batch" }, { status: 400 });
      }

      const zip = new JSZip();
      const usedNames = new Set<string>();
      const ext = format === "word" ? ".docx" : ".pdf";
      const jobs = (plans as unknown as LessonPlan[]).map((item) => ({
        item,
        entryName: deduplicateFileName(buildPlanBaseFileName(item), ext, usedNames),
      }));

      let cursor = 0;
      const workerCount = Math.min(EXPORT_CONCURRENCY, jobs.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < jobs.length) {
            const job = jobs[cursor++];
            const buffer =
              format === "word"
                ? await buildDocxBuffer(job.item)
                : await generatePlanPdfBuffer(job.item);
            zip.file(job.entryName, buffer);
          }
        })
      );

      const zipBytes = await zip.generateAsync({ type: "uint8array" });
      const zipFileName = `plans_${format}_${Date.now()}.zip`;

      return new NextResponse(new Uint8Array(zipBytes), {
        headers: {
          "Content-Type": ZIP_MIME,
          "Content-Disposition": buildContentDispositionHeader(zipFileName),
          "Cache-Control": "no-store",
        },
      });
    }

    if (!isPlainRecord(plan) || (format !== "word" && format !== "pdf")) {
      return NextResponse.json({ error: "Missing plan or format" }, { status: 400 });
    }

    const typedPlan = plan as unknown as LessonPlan;
    const baseName = buildPlanBaseFileName(typedPlan);

    if (format === "word") {
      const docxBuffer = await buildDocxBuffer(typedPlan);
      const fileName = `${baseName}.docx`;
      return new NextResponse(new Uint8Array(docxBuffer), {
        headers: {
          "Content-Type": DOCX_MIME,
          "Content-Disposition": buildContentDispositionHeader(fileName),
          "Cache-Control": "no-store",
        },
      });
    }

    const pdfBuffer = await generatePlanPdfBuffer(typedPlan);
    const fileName = `${baseName}.pdf`;
    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": PDF_MIME,
        "Content-Disposition": buildContentDispositionHeader(fileName),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Export API failed", error);
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
