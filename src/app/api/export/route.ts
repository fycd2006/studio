import { NextRequest, NextResponse } from "next/server";
import { memberAdmin } from "@/lib/member-admin";
import {
  BodyTooLargeError,
  InvalidBodyError,
  MAX_EXPORT_BODY_BYTES,
  readBoundedJson,
} from "@/lib/bounded-json";
import { MAX_BATCH_PLANS } from "@/lib/export-batch";
import { fitDocxImageDimensions, formatPropRemarks } from "@/lib/docx-format";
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
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) {
    return NextResponse.json({ error: "請重新登入" }, { status: 401 });
  }

  let admin: ReturnType<typeof memberAdmin>;
  try {
    admin = memberAdmin();
  } catch {
    console.error("[export] Firebase Admin credentials unavailable");
    return NextResponse.json({ error: "伺服器的 Firebase 憑證未就緒" }, { status: 503 });
  }

  try {
    await admin.checkCredentials();
  } catch {
    console.error("[export] Firebase Admin credential check failed");
    return NextResponse.json({ error: "伺服器的 Firebase 憑證未就緒" }, { status: 503 });
  }

  const identity = await admin.auth.verifyIdToken(token).catch(() => null);
  if (!identity?.uid) {
    return NextResponse.json({ error: "請重新登入" }, { status: 401 });
  }

  let memberStatus: unknown;
  try {
    const profile = (await admin.db.collection("users").doc(identity.uid).get()).data();
    memberStatus = profile?.status;
  } catch (error) {
    console.error("[export] Failed to verify member profile", error);
    return NextResponse.json({ error: "無法驗證成員權限" }, { status: 503 });
  }

  if (memberStatus !== "active") {
    return NextResponse.json({ error: "帳號無匯出權限" }, { status: 403 });
  }

  try {
    let body: unknown;
    try {
      body = await readBoundedJson(request, MAX_EXPORT_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return NextResponse.json({ error: "Request body too large" }, { status: 413 });
      }
      if (error instanceof InvalidBodyError) {
        return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
      }
      throw error;
    }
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
