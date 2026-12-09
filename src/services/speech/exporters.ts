import fontkit from '@pdf-lib/fontkit';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import {PDFDocument, type PDFFont, rgb} from 'pdf-lib';
import type {
  BlockKind,
  ParagraphSpacing,
  TextAlignment,
  VoiceDocument,
} from '../../types/voice';

export const LATIN_FONT_URL = '/fonts/NotoSans.ttf';
export const DEVANAGARI_FONT_URL = '/fonts/NotoSansDevanagari.ttf';

export interface FontAssetLoader {
  loadLatinFont: () => Promise<Uint8Array>;
  loadDevanagariFont: () => Promise<Uint8Array>;
}

let cachedLatinBytes: Uint8Array | null = null;
let cachedDevaBytes: Uint8Array | null = null;

/**
 * Provides the minimal synchronous generator runtime needed by `@pdf-lib/fontkit`'s
 * bundled OpenType Indic syllable state machine when running under ESM/Vite.
 */
export function ensureFontkitRegeneratorRuntime(): void {
  const g = globalThis as unknown as {
    regeneratorRuntime?: {
      mark: (fn: unknown) => unknown;
      wrap: (innerFn: (ctx: Record<string, unknown>) => unknown) => unknown;
    };
  };
  if (g.regeneratorRuntime) return;

  const DONE = Symbol('regenerator-done');
  g.regeneratorRuntime = {
    mark: (fn: unknown) => fn,
    wrap: (innerFn) => {
      const ctx: Record<string, unknown> = {
        prev: 0,
        next: 0,
        sent: undefined,
        abrupt: (type: unknown, arg: unknown) => ({type, arg}),
        stop: () => DONE,
      };
      const iterator = {
        [Symbol.iterator]() {
          return this;
        },
        next() {
          const val = innerFn(ctx);
          if (val === DONE || ctx.next === 'end') {
            return {value: undefined, done: true};
          }
          return {value: val, done: false};
        },
      };
      return iterator;
    },
  };
}

async function fetchFontBinary(url: string): Promise<Uint8Array> {
  const res = await fetch(url, {credentials: 'same-origin'});
  if (!res.ok) {
    throw new Error(`Failed to load embedded PDF font from ${url} (${res.status}).`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength < 1024) {
    throw new Error(`Invalid font binary served from ${url}.`);
  }
  return bytes;
}

const defaultFontLoader: FontAssetLoader = {
  loadLatinFont: async () => {
    if (!cachedLatinBytes) {
      cachedLatinBytes = await fetchFontBinary(LATIN_FONT_URL);
    }
    return cachedLatinBytes;
  },
  loadDevanagariFont: async () => {
    if (!cachedDevaBytes) {
      cachedDevaBytes = await fetchFontBinary(DEVANAGARI_FONT_URL);
    }
    return cachedDevaBytes;
  },
};

export function sanitizeExportFilename(title: string, ext: 'txt' | 'docx' | 'pdf'): string {
  const base =
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'masti-majja-hub_document';
  const normalized = base.replace(/\.(txt|docx|pdf)$/i, '');
  return `${normalized}.${ext}`;
}

export function buildPlainTextDocument(doc: VoiceDocument): string {
  const lines: string[] = [];
  if (doc.title.trim()) {
    lines.push(doc.title.trim());
    lines.push('');
  }

  let numberedCounter = 1;
  for (const block of doc.blocks) {
    const txt = block.text.trimEnd();
    if (block.kind === 'numbered') {
      lines.push(`${numberedCounter}. ${txt}`);
      numberedCounter += 1;
    } else {
      numberedCounter = 1;
      if (block.kind === 'bullet') {
        lines.push(`• ${txt}`);
      } else if (block.kind === 'h1') {
        lines.push(txt);
        lines.push('='.repeat(Math.min(48, Math.max(4, txt.length))));
      } else if (block.kind === 'h2') {
        lines.push(`## ${txt}`);
      } else if (block.kind === 'h3') {
        lines.push(`### ${txt}`);
      } else {
        lines.push(txt);
      }
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}

export function createTxtBlob(doc: VoiceDocument): Blob {
  const text = buildPlainTextDocument(doc);
  return new Blob(['\uFEFF' + text], {type: 'text/plain;charset=utf-8'});
}

function mapDocxAlignment(align?: TextAlignment) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function getDocxSpacingAfter(spacing: ParagraphSpacing, kind: BlockKind): number {
  const mult = spacing === 'compact' ? 0.65 : spacing === 'relaxed' ? 1.5 : 1;
  const base = kind.startsWith('h') ? 160 : 120;
  return Math.round(base * mult);
}

function getHeadingSizeHalfPoints(kind: BlockKind): number {
  switch (kind) {
    case 'h1':
      return 36; // 18pt
    case 'h2':
      return 28; // 14pt
    case 'h3':
      return 24; // 12pt
    default:
      return 22; // 11pt
  }
}

export async function createDocxBlob(doc: VoiceDocument): Promise<Blob> {
  const paragraphs: Paragraph[] = [];

  if (doc.title.trim()) {
    paragraphs.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: {after: 220},
        children: [
          new TextRun({
            text: doc.title.trim(),
            bold: true,
            size: 40,
            font: 'Noto Sans',
          }),
        ],
      }),
    );
  }

  let numberedIndex = 1;
  for (const block of doc.blocks) {
    const isNumbered = block.kind === 'numbered';
    const prefix = isNumbered
      ? `${numberedIndex++}. `
      : block.kind === 'bullet'
        ? '• '
        : '';
    if (!isNumbered) {
      numberedIndex = 1;
    }

    const heading =
      block.kind === 'h1'
        ? HeadingLevel.HEADING_1
        : block.kind === 'h2'
          ? HeadingLevel.HEADING_2
          : block.kind === 'h3'
            ? HeadingLevel.HEADING_3
            : undefined;

    paragraphs.push(
      new Paragraph({
        heading,
        alignment: mapDocxAlignment(block.align),
        spacing: {
          after: getDocxSpacingAfter(doc.paragraphSpacing, block.kind),
          line: 276,
        },
        indent:
          block.kind === 'bullet' || block.kind === 'numbered'
            ? {left: 360}
            : undefined,
        children: [
          new TextRun({
            text: `${prefix}${block.text}`,
            bold: Boolean(block.bold || heading),
            italics: Boolean(block.italic),
            underline: block.underline ? {} : undefined,
            size: getHeadingSizeHalfPoints(block.kind),
            font: 'Noto Sans',
          }),
        ],
      }),
    );
  }

  const wordDoc = new Document({
    title: doc.title.trim() || 'Masti मज्जा HUB Document',
    sections: [{children: paragraphs}],
  });

  return Packer.toBlob(wordDoc);
}

interface TextScriptSegment {
  text: string;
  isDevanagari: boolean;
}

/**
 * Splits a string into contiguous Devanagari vs Latin/punctuation runs so
 * mixed sentences like "आज मी React project वर काम करत आहे." render cleanly
 * with embedded Devanagari and Latin TrueType fonts.
 */
export function segmentTextByScript(text: string): TextScriptSegment[] {
  if (!text) return [];
  const segments: TextScriptSegment[] = [];
  let current = '';
  let currentDeva = /[\u0900-\u097F]/.test(text[0]);

  for (const ch of text) {
    const isDeva = /[\u0900-\u097F\u200C\u200D]/.test(ch);
    if (isDeva === currentDeva) {
      current += ch;
    } else {
      if (current) segments.push({text: current, isDevanagari: currentDeva});
      current = ch;
      currentDeva = isDeva;
    }
  }
  if (current) {
    segments.push({text: current, isDevanagari: currentDeva});
  }
  return segments;
}

function measureMixedWidth(
  text: string,
  size: number,
  latinFont: PDFFont,
  devaFont: PDFFont,
): number {
  let width = 0;
  for (const seg of segmentTextByScript(text)) {
    const font = seg.isDevanagari ? devaFont : latinFont;
    width += font.widthOfTextAtSize(seg.text, size);
  }
  return width;
}

function wrapMixedLine(
  line: string,
  maxWidth: number,
  size: number,
  latinFont: PDFFont,
  devaFont: PDFFont,
): string[] {
  if (!line.trim()) return [''];
  const words = line.split(/(\s+)/);
  const lines: string[] = [];
  let current = '';

  for (const token of words) {
    const candidate = current + token;
    if (!current.trim() && token.trim() === '') {
      continue;
    }
    const w = measureMixedWidth(candidate, size, latinFont, devaFont);
    if (w <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current.trimEnd());
      current = token.trimStart();
    }
  }
  if (current.trimEnd()) {
    lines.push(current.trimEnd());
  }
  return lines.length > 0 ? lines : [''];
}

export async function createPdfBlob(
  doc: VoiceDocument,
  fontLoader: FontAssetLoader = defaultFontLoader,
): Promise<Blob> {
  ensureFontkitRegeneratorRuntime();

  const [latinBytes, devaBytes] = await Promise.all([
    fontLoader.loadLatinFont(),
    fontLoader.loadDevanagariFont(),
  ]);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(doc.title.trim() || 'Masti मज्जा HUB Document');

  const latinFont = await pdfDoc.embedFont(latinBytes, {subset: true});
  const devaFont = await pdfDoc.embedFont(devaBytes, {subset: true});

  const pageW = 595.28; // A4 portrait
  const pageH = 841.89;
  const marginX = 52;
  const marginTop = 56;
  const marginBottom = 56;
  const maxContentW = pageW - marginX * 2;
  const spacingScale =
    doc.paragraphSpacing === 'compact'
      ? 0.72
      : doc.paragraphSpacing === 'relaxed'
        ? 1.4
        : 1;

  let page = pdfDoc.addPage([pageW, pageH]);
  let cursorY = pageH - marginTop;

  const ensureRoom = (neededHeight: number) => {
    if (cursorY - neededHeight < marginBottom) {
      page = pdfDoc.addPage([pageW, pageH]);
      cursorY = pageH - marginTop;
    }
  };

  const drawMixedLine = (
    text: string,
    x: number,
    y: number,
    size: number,
    color = rgb(0.08, 0.09, 0.11),
    underline = false,
  ) => {
    let drawX = x;
    const totalW = measureMixedWidth(text, size, latinFont, devaFont);
    for (const seg of segmentTextByScript(text)) {
      const font = seg.isDevanagari ? devaFont : latinFont;
      page.drawText(seg.text, {
        x: drawX,
        y,
        size,
        font,
        color,
      });
      drawX += font.widthOfTextAtSize(seg.text, size);
    }
    if (underline && totalW > 0) {
      page.drawLine({
        start: {x, y: y - 2},
        end: {x: x + totalW, y: y - 2},
        thickness: Math.max(0.6, size * 0.06),
        color,
      });
    }
  };

  // Document Title Header
  if (doc.title.trim()) {
    const titleSize = 20;
    const titleLines = wrapMixedLine(
      doc.title.trim(),
      maxContentW,
      titleSize,
      latinFont,
      devaFont,
    );
    for (const line of titleLines) {
      ensureRoom(titleSize * 1.4);
      drawMixedLine(line, marginX, cursorY, titleSize, rgb(0.07, 0.08, 0.1));
      cursorY -= titleSize * 1.35;
    }
    cursorY -= 8;
    page.drawLine({
      start: {x: marginX, y: cursorY},
      end: {x: pageW - marginX, y: cursorY},
      thickness: 0.75,
      color: rgb(0.82, 0.83, 0.85),
    });
    cursorY -= 16;
  }

  let numberedCounter = 1;
  for (const block of doc.blocks) {
    const size =
      block.kind === 'h1'
        ? 17
        : block.kind === 'h2'
          ? 14
          : block.kind === 'h3'
            ? 12.5
            : 11.2;

    const lineHeight = size * 1.48;
    const indent =
      block.kind === 'bullet' || block.kind === 'numbered' ? 18 : 0;

    let displayText = block.text;
    if (block.kind === 'numbered') {
      displayText = `${numberedCounter++}. ${block.text}`;
    } else {
      numberedCounter = 1;
      if (block.kind === 'bullet') {
        displayText = `• ${block.text}`;
      }
    }

    const wrapped = wrapMixedLine(
      displayText,
      maxContentW - indent,
      size,
      latinFont,
      devaFont,
    );

    for (const line of wrapped) {
      ensureRoom(lineHeight);
      const lineW = measureMixedWidth(line, size, latinFont, devaFont);
      let lineX = marginX + indent;
      if (block.align === 'center') {
        lineX = marginX + Math.max(0, (maxContentW - lineW) * 0.5);
      } else if (block.align === 'right') {
        lineX = marginX + Math.max(0, maxContentW - lineW);
      }
      drawMixedLine(
        line,
        lineX,
        cursorY,
        size,
        rgb(0.1, 0.11, 0.13),
        Boolean(block.underline),
      );
      cursorY -= lineHeight;
    }

    cursorY -= (block.kind.startsWith('h') ? 9 : 6) * spacingScale;
  }

  // Footer page numbering
  const totalPages = pdfDoc.getPageCount();
  for (let i = 0; i < totalPages; i += 1) {
    const p = pdfDoc.getPage(i);
    const label = `Page ${i + 1} of ${totalPages}`;
    const labelW = latinFont.widthOfTextAtSize(label, 9);
    p.drawText(label, {
      x: pageW - marginX - labelW,
      y: 26,
      size: 9,
      font: latinFont,
      color: rgb(0.45, 0.46, 0.5),
    });
  }

  const pdfBytes = await pdfDoc.save();
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  return new Blob([copy], {type: 'application/pdf'});
}

export async function generateExportBlob(
  doc: VoiceDocument,
  format: 'txt' | 'docx' | 'pdf',
  fontLoader?: FontAssetLoader,
): Promise<Blob> {
  if (format === 'txt') return createTxtBlob(doc);
  if (format === 'docx') return createDocxBlob(doc);
  return createPdfBlob(doc, fontLoader);
}

export function triggerBlobDownload(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}
