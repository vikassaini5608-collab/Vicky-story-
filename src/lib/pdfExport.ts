import { jsPDF } from "jspdf";
import {
  countWords,
  detectTextLanguage,
  estimateListeningMinutes,
} from "./chunker.ts";
import type { StoryDocument } from "../types/story.ts";

// A4 logical canvas dimensions (96 DPI CSS reference, rendered at 2x for sharp 192 DPI print ink)
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const RENDER_SCALE = 2;

const MARGIN_X = 76;
const MARGIN_TOP = 84;
const MARGIN_BOTTOM = 78;
const CONTENT_WIDTH = PAGE_WIDTH_PX - MARGIN_X * 2;

const TITLE_FONT = '600 26px "Source Serif 4", "Noto Serif Devanagari", Georgia, serif';
const TITLE_LINE_HEIGHT = 36;
const META_FONT = '400 11.5px "Plus Jakarta Sans", "Noto Sans Devanagari", system-ui, sans-serif';
const HEADER_FONT = '500 10.5px "Plus Jakarta Sans", "Noto Sans Devanagari", system-ui, sans-serif';
const BODY_FONT = '400 14.5px "Source Serif 4", "Noto Serif Devanagari", Georgia, serif';
const BODY_LINE_HEIGHT = 25;
const PARAGRAPH_GAP = 13;

export interface ManuscriptBlock {
  text: string;
  isParagraphEnd: boolean;
}

export function sanitizePdfFilename(title: string): string {
  const cleaned = (title || "")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  return `${cleaned || "story-manuscript"}.pdf`;
}

/**
 * Wraps a single line of text to fit maxWidth without altering or omitting characters.
 */
export function wrapLineToWidth(
  line: string,
  maxWidth: number,
  measureWidth: (value: string) => number
): string[] {
  if (!line) return [""];
  if (measureWidth(line) <= maxWidth) return [line];

  const words = line.split(/(\s+)/);
  const wrapped: string[] = [];
  let current = "";

  for (const token of words) {
    if (!token) continue;
    const candidate = current + token;

    if (measureWidth(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current.trim().length > 0) {
      wrapped.push(current.trimEnd());
      const trimmedToken = token.trimStart();
      if (!trimmedToken) {
        current = "";
        continue;
      }

      if (measureWidth(trimmedToken) <= maxWidth) {
        current = trimmedToken;
        continue;
      }

      // Break single oversized token character-by-character so nothing overflows or drops
      let slice = "";
      for (const ch of Array.from(trimmedToken)) {
        if (slice && measureWidth(slice + ch) > maxWidth) {
          wrapped.push(slice);
          slice = ch;
        } else {
          slice += ch;
        }
      }
      current = slice;
    } else {
      // First token on line already exceeds maxWidth
      let slice = "";
      for (const ch of Array.from(token.trimStart())) {
        if (slice && measureWidth(slice + ch) > maxWidth) {
          wrapped.push(slice);
          slice = ch;
        } else {
          slice += ch;
        }
      }
      current = slice;
    }
  }

  if (current.trimEnd().length > 0) {
    wrapped.push(current.trimEnd());
  }

  return wrapped.length > 0 ? wrapped : [""];
}

/**
 * Wraps full manuscript text into ordered visual lines while preserving
 * paragraphs and blank lines verbatim.
 */
export function buildManuscriptLines(
  content: string,
  maxWidth: number,
  measureWidth: (value: string) => number
): ManuscriptBlock[] {
  const normalized = content.replace(/\r\n?/g, "\n");
  const rawParagraphs = normalized.split(/\n\s*\n/);
  const blocks: ManuscriptBlock[] = [];

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const rawPara = rawParagraphs[pIdx];
    const singleLines = rawPara.split("\n");

    for (let lIdx = 0; lIdx < singleLines.length; lIdx++) {
      const wrapped = wrapLineToWidth(singleLines[lIdx], maxWidth, measureWidth);
      for (let wIdx = 0; wIdx < wrapped.length; wIdx++) {
        const isLastLineOfParagraph =
          lIdx === singleLines.length - 1 &&
          wIdx === wrapped.length - 1 &&
          pIdx < rawParagraphs.length - 1;
        blocks.push({
          text: wrapped[wIdx],
          isParagraphEnd: isLastLineOfParagraph,
        });
      }
    }
  }

  return blocks;
}

/**
 * Splits wrapped manuscript lines into pages accounting for Page 1's larger title header.
 */
export function paginateManuscriptLines(
  lines: ManuscriptBlock[],
  firstPageBodyHeight: number,
  subsequentPageBodyHeight: number,
  lineHeight = BODY_LINE_HEIGHT,
  paragraphGap = PARAGRAPH_GAP
): ManuscriptBlock[][] {
  const pages: ManuscriptBlock[][] = [];
  let currentPage: ManuscriptBlock[] = [];
  let usedHeight = 0;
  let availableHeight = Math.max(lineHeight, firstPageBodyHeight);

  for (const block of lines) {
    const step = lineHeight + (block.isParagraphEnd ? paragraphGap : 0);

    if (currentPage.length > 0 && usedHeight + lineHeight > availableHeight) {
      pages.push(currentPage);
      currentPage = [];
      usedHeight = 0;
      availableHeight = Math.max(lineHeight, subsequentPageBodyHeight);
    }

    currentPage.push(block);
    usedHeight += step;
  }

  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }

  return pages;
}

/**
 * Generates and downloads a clean, book-formatted A4 PDF manuscript preserving
 * Hindi Devanagari shaping and English serif typography verbatim.
 */
export async function exportStoryAsPdf(
  doc: Pick<StoryDocument, "title" | "content" | "playbackSpeed" | "updatedAt">
): Promise<{ filename: string; pageCount: number }> {
  if (typeof document === "undefined") {
    throw new Error("PDF export is only available in the browser.");
  }

  // Ensure Devanagari & serif web fonts are ready before measuring and rendering
  if ("fonts" in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue with fallback serif fonts if font loading settles with an error
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = PAGE_WIDTH_PX * RENDER_SCALE;
  canvas.height = PAGE_HEIGHT_PX * RENDER_SCALE;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Unable to initialize canvas rendering context for PDF generation.");
  }

  const displayTitle = doc.title.trim() || "Untitled Story";
  const wordCount = countWords(doc.content);
  const language = detectTextLanguage(doc.content);
  const estMinutes = estimateListeningMinutes(wordCount, doc.playbackSpeed);
  const formattedDate = new Date(doc.updatedAt || Date.now()).toLocaleDateString(
    undefined,
    { year: "numeric", month: "long", day: "numeric" }
  );

  const metaLine = [
    `${wordCount.toLocaleString()} words`,
    language !== "Empty" ? language : null,
    estMinutes > 0 ? `~${estMinutes} min narration` : null,
    formattedDate,
  ]
    .filter(Boolean)
    .join("  ·  ");

  // Measure title lines on Page 1
  ctx.font = TITLE_FONT;
  const titleLines = wrapLineToWidth(displayTitle, CONTENT_WIDTH, (s) =>
    ctx.measureText(s).width
  );
  const titleBlockHeight = titleLines.length * TITLE_LINE_HEIGHT + 44;

  // Measure body lines
  ctx.font = BODY_FONT;
  const manuscriptLines = buildManuscriptLines(
    doc.content,
    CONTENT_WIDTH,
    (s) => ctx.measureText(s).width
  );

  const firstPageTopY = MARGIN_TOP + titleBlockHeight;
  const subsequentPageTopY = MARGIN_TOP + 26;
  const maxBodyBottomY = PAGE_HEIGHT_PX - MARGIN_BOTTOM;

  const pages = paginateManuscriptLines(
    manuscriptLines,
    maxBodyBottomY - firstPageTopY,
    maxBodyBottomY - subsequentPageTopY
  );

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  pdf.setProperties({
    title: displayTitle,
    creator: "AI Storyteller",
    subject: "Formatted Printable Manuscript",
  });

  const totalPages = pages.length;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    if (pageIdx > 0) {
      pdf.addPage("a4", "portrait");
    }

    ctx.save();
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);

    // Crisp white archival manuscript paper
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, PAGE_WIDTH_PX, PAGE_HEIGHT_PX);

    ctx.textBaseline = "alphabetic";

    let cursorY = MARGIN_TOP;

    if (pageIdx === 0) {
      // Page 1 Editorial Manuscript Title Block
      ctx.font = TITLE_FONT;
      ctx.fillStyle = "#0F172A";
      for (const tLine of titleLines) {
        ctx.fillText(tLine, MARGIN_X, cursorY);
        cursorY += TITLE_LINE_HEIGHT;
      }

      ctx.font = META_FONT;
      ctx.fillStyle = "#64748B";
      ctx.fillText(metaLine, MARGIN_X, cursorY + 2);

      // Subtle hairline divider
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, cursorY + 18);
      ctx.lineTo(PAGE_WIDTH_PX - MARGIN_X, cursorY + 18);
      ctx.stroke();

      cursorY = firstPageTopY;
    } else {
      // Subtle running header on Pages 2+
      ctx.font = HEADER_FONT;
      ctx.fillStyle = "#64748B";
      const runningTitle =
        displayTitle.length > 68 ? `${displayTitle.slice(0, 67)}…` : displayTitle;
      ctx.fillText(runningTitle, MARGIN_X, MARGIN_TOP - 22);

      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, MARGIN_TOP - 10);
      ctx.lineTo(PAGE_WIDTH_PX - MARGIN_X, MARGIN_TOP - 10);
      ctx.stroke();

      cursorY = subsequentPageTopY;
    }

    // Manuscript Body Prose
    ctx.font = BODY_FONT;
    ctx.fillStyle = "#111827";
    for (const block of pages[pageIdx]) {
      if (block.text) {
        ctx.fillText(block.text, MARGIN_X, cursorY);
      }
      cursorY += BODY_LINE_HEIGHT + (block.isParagraphEnd ? PARAGRAPH_GAP : 0);
    }

    // Centered Page Number Footer
    ctx.font = HEADER_FONT;
    ctx.fillStyle = "#64748B";
    const footerLabel = `Page ${pageIdx + 1} of ${totalPages}`;
    const footerWidth = ctx.measureText(footerLabel).width;
    ctx.fillText(
      footerLabel,
      (PAGE_WIDTH_PX - footerWidth) / 2,
      PAGE_HEIGHT_PX - 38
    );

    ctx.restore();

    // PNG keeps monochrome book ink razor-sharp with zero JPEG mosquito noise
    const pageImageData = canvas.toDataURL("image/png");
    pdf.addImage(pageImageData, "PNG", 0, 0, 210, 297, undefined, "FAST");
  }

  const filename = sanitizePdfFilename(displayTitle);
  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { filename, pageCount: totalPages };
}
