import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth/mammoth.browser.js';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import heic2any from 'heic2any';
import { parsePageRanges } from './fileAnalysis';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfThumbnailPage {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  sourcePageIndex: number; // 0-based in source file
  rotation: number; // 0, 90, 180, 270
  width: number;
  height: number;
  dataUrl: string;
  textPreview: string;
}

export interface PdfSourceEntry {
  id: string;
  file: File;
  bytes: Uint8Array;
}

export async function loadPdfThumbnails(
  file: File,
  sourceFileId: string,
  scale = 0.45,
): Promise<{ pages: PdfThumbnailPage[]; bytes: Uint8Array; pageCount: number }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pages: PdfThumbnailPage[] = [];

  for (let i = 1; i <= pageCount; i += 1) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }

    let textPreview = '';
    try {
      const textContent = await page.getTextContent();
      textPreview = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      textPreview = '';
    }

    pages.push({
      id: `${sourceFileId}-p-${i}-${Math.random().toString(36).slice(2, 7)}`,
      sourceFileId,
      sourceFileName: file.name,
      sourcePageIndex: i - 1,
      rotation: 0,
      width: Math.round(viewport.width / scale),
      height: Math.round(viewport.height / scale),
      dataUrl: canvas.toDataURL('image/png'),
      textPreview,
    });
  }

  await loadingTask.destroy();
  return { pages, bytes, pageCount };
}

export interface WatermarkOptions {
  text: string;
  opacity: number;
  fontSize: number;
  position: 'diagonal' | 'footer';
}

export async function buildOrganizedPdf(
  sources: Map<string, Uint8Array>,
  orderedPages: PdfThumbnailPage[],
  watermark?: WatermarkOptions,
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const loadedSources = new Map<string, PDFDocument>();

  for (const pageItem of orderedPages) {
    let srcDoc = loadedSources.get(pageItem.sourceFileId);
    if (!srcDoc) {
      const rawBytes = sources.get(pageItem.sourceFileId);
      if (!rawBytes) {
        throw new Error(`Missing source PDF bytes for ${pageItem.sourceFileName}`);
      }
      srcDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
      loadedSources.set(pageItem.sourceFileId, srcDoc);
    }

    const [copiedPage] = await outDoc.copyPages(srcDoc, [pageItem.sourcePageIndex]);
    const currentRotation = copiedPage.getRotation().angle;
    const totalRotation = (currentRotation + pageItem.rotation) % 360;
    copiedPage.setRotation(degrees(totalRotation));
    outDoc.addPage(copiedPage);
  }

  if (watermark && watermark.text.trim()) {
    const font = await outDoc.embedFont(StandardFonts.HelveticaBold);
    const pages = outDoc.getPages();
    const label = watermark.text.trim();
    for (const p of pages) {
      const { width, height } = p.getSize();
      const textWidth = font.widthOfTextAtSize(label, watermark.fontSize);
      if (watermark.position === 'diagonal') {
        p.drawText(label, {
          x: Math.max(24, (width - textWidth * 0.7) / 2),
          y: height / 2,
          size: watermark.fontSize,
          font,
          color: rgb(0.91, 0.34, 0.05),
          opacity: watermark.opacity,
          rotate: degrees(-32),
        });
      } else {
        p.drawText(label, {
          x: Math.max(24, (width - textWidth) / 2),
          y: 24,
          size: Math.min(watermark.fontSize, 16),
          font,
          color: rgb(0.11, 0.1, 0.09),
          opacity: watermark.opacity,
        });
      }
    }
  }

  return outDoc.save();
}

export async function splitPdfRanges(
  file: File,
  rangeExpression: string,
): Promise<{ blob: Blob; filename: string; extractedPages: number[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const parsed = parsePageRanges(rangeExpression, total);
  if (parsed.error) {
    throw new Error(parsed.error);
  }

  const outDoc = await PDFDocument.create();
  const indices = parsed.pages.map((p) => p - 1);
  const copied = await outDoc.copyPages(srcDoc, indices);
  copied.forEach((p) => outDoc.addPage(p));
  const outBytes = await outDoc.save();
  const baseName = file.name.replace(/\.pdf$/i, '');

  return {
    blob: new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    filename: `${baseName}_pages_${parsed.pages[0]}-${parsed.pages[parsed.pages.length - 1]}.pdf`,
    extractedPages: parsed.pages,
  };
}

export async function burstPdfToZip(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const zip = new JSZip();
  const baseName = file.name.replace(/\.pdf$/i, '');

  for (let i = 0; i < total; i += 1) {
    const single = await PDFDocument.create();
    const [copied] = await single.copyPages(srcDoc, [i]);
    single.addPage(copied);
    const singleBytes = await single.save();
    const num = String(i + 1).padStart(3, '0');
    zip.file(`${baseName}_page_${num}.pdf`, singleBytes);
    onProgress?.(Math.round(((i + 1) / total) * 100));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${baseName}_split_pages.zip`,
    pageCount: total,
  };
}

export type CompressionDpiPreset = 'screen' | 'ebook' | 'print';

export async function compressPdfSmart(
  file: File,
  dpiPreset: CompressionDpiPreset,
  jpegQuality: number,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; originalSize: number; compressedSize: number }> {
  const scaleMap: Record<CompressionDpiPreset, number> = {
    screen: 1.0, // ~72 dpi
    ebook: 1.8, // ~130-150 dpi
    print: 2.8, // ~200+ dpi
  };
  const scale = scaleMap[dpiPreset];
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const originalSize = rawBytes.byteLength;

  const loadingTask = pdfjsLib.getDocument({ data: rawBytes.slice() });
  const pdfDoc = await loadingTask.promise;
  const total = pdfDoc.numPages;
  const outDoc = await PDFDocument.create();

  for (let i = 1; i <= total; i += 1) {
    const page = await pdfDoc.getPage(i);
    const origViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
    }

    const jpegDataUrl = canvas.toDataURL('image/jpeg', Math.max(0.15, Math.min(0.95, jpegQuality)));
    const jpegBytes = await fetch(jpegDataUrl).then((r) => r.arrayBuffer());
    const embeddedImage = await outDoc.embedJpg(jpegBytes);
    const newPage = outDoc.addPage([origViewport.width, origViewport.height]);
    newPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: origViewport.width,
      height: origViewport.height,
    });
    onProgress?.(Math.round((i / total) * 100));
  }

  await loadingTask.destroy();
  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    originalSize,
    compressedSize: outBytes.byteLength,
  };
}

export async function extractPdfPagesText(
  file: File,
): Promise<Array<{ page: number; text: string }>> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdfDoc = await loadingTask.promise;
  const results: Array<{ page: number; text: string }> = [];

  for (let i = 1; i <= pdfDoc.numPages; i += 1) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const strings: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items) {
      if ('str' in item) {
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          strings.push('\n');
        }
        strings.push(item.str);
        lastY = y;
      }
    }
    const cleaned = strings
      .join(' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    results.push({ page: i, text: cleaned });
  }

  await loadingTask.destroy();
  return results;
}

export async function convertPdfToDocx(file: File): Promise<Blob> {
  const pages = await extractPdfPagesText(file);
  const children: Paragraph[] = [
    new Paragraph({
      text: file.name.replace(/\.pdf$/i, ''),
      heading: HeadingLevel.HEADING_1,
    }),
  ];

  for (const page of pages) {
    children.push(
      new Paragraph({
        text: `Page ${page.page}`,
        heading: HeadingLevel.HEADING_2,
      }),
    );
    const lines = page.text ? page.text.split('\n') : ['(No selectable text found on this page)'];
    for (const line of lines) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line })],
        }),
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });
  return Packer.toBlob(doc);
}

export async function convertDocxToPdf(file: File): Promise<{ blob: Blob; htmlPreview: string }> {
  const buffer = await file.arrayBuffer();
  const htmlResult = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const rawResult = await mammoth.extractRawText({ arrayBuffer: buffer });

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 pt
  const pageHeight = 841.89;
  const margin = 52;
  const maxWidth = pageWidth - margin * 2;
  const lineHeight = 16;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;

  // Title
  const title = file.name.replace(/\.docx?$/i, '');
  page.drawText(title, {
    x: margin,
    y: cursorY,
    size: 18,
    font: boldFont,
    color: rgb(0.11, 0.1, 0.09),
  });
  cursorY -= 30;

  const paragraphs = (rawResult.value || 'Empty document').split(/\r?\n/);

  const wrapLine = (text: string, fontSize: number): string[] => {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  for (const para of paragraphs) {
    const wrapped = wrapLine(para, 11);
    for (const line of wrapped) {
      if (cursorY < margin + 20) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - margin;
      }
      if (line) {
        // Strip non-WinAnsi characters safely so pdf-lib never throws on exotic glyphs
        const safeLine = line.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
        page.drawText(safeLine, {
          x: margin,
          y: cursorY,
          size: 11,
          font,
          color: rgb(0.11, 0.1, 0.09),
        });
      }
      cursorY -= lineHeight;
    }
    cursorY -= 4;
  }

  const pdfBytes = await pdfDoc.save();
  return {
    blob: new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    htmlPreview: htmlResult.value,
  };
}

export interface SpreadsheetParsedResult {
  sheetNames: string[];
  rows: string[][];
  jsonObjects: Record<string, unknown>[];
  csvText: string;
  htmlTable: string;
  pdfBlob: Blob;
}

export async function convertSpreadsheetToPdfAndData(file: File): Promise<SpreadsheetParsedResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];

  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' }).map((r) =>
    r.map((cell) => String(cell ?? '')),
  );
  const jsonObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const csvText = XLSX.utils.sheet_to_csv(sheet);
  const htmlTable = XLSX.utils.sheet_to_html(sheet);

  // Build formatted landscape A4 PDF table
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const margin = 36;
  const usableWidth = pageWidth - margin * 2;
  const colCount = Math.max(1, Math.min(8, rows[0]?.length || 1));
  const colWidth = usableWidth / colCount;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;

  page.drawText(`${file.name} — Sheet: ${firstSheetName}`, {
    x: margin,
    y: cursorY,
    size: 14,
    font: boldFont,
    color: rgb(0.11, 0.1, 0.09),
  });
  cursorY -= 26;

  rows.slice(0, 500).forEach((row, rowIndex) => {
    if (cursorY < margin + 24) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - margin;
    }
    const isHeader = rowIndex === 0;
    if (isHeader) {
      page.drawRectangle({
        x: margin,
        y: cursorY - 5,
        width: usableWidth,
        height: 20,
        color: rgb(0.95, 0.94, 0.92),
      });
    }
    for (let c = 0; c < colCount; c += 1) {
      const raw = String(row[c] ?? '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
      const truncated = raw.length > 22 ? `${raw.slice(0, 20)}…` : raw;
      page.drawText(truncated, {
        x: margin + c * colWidth + 4,
        y: cursorY,
        size: isHeader ? 9.5 : 9,
        font: isHeader ? boldFont : font,
        color: rgb(0.11, 0.1, 0.09),
      });
    }
    page.drawLine({
      start: { x: margin, y: cursorY - 5 },
      end: { x: margin + usableWidth, y: cursorY - 5 },
      thickness: 0.5,
      color: rgb(0.88, 0.86, 0.84),
    });
    cursorY -= 20;
  });

  const pdfBytes = await pdfDoc.save();
  return {
    sheetNames: workbook.SheetNames,
    rows,
    jsonObjects,
    csvText,
    htmlTable,
    pdfBlob: new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
  };
}

export async function exportJsonToXlsx(jsonObjects: Record<string, unknown>[], sheetName = 'Export'): Promise<Blob> {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(jsonObjects);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export type ImageToPdfPageSize = 'a4' | 'letter' | 'original';

export async function convertImagesToPdf(
  files: File[],
  pageSize: ImageToPdfPageSize,
  marginPt: number,
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();

  for (const rawFile of files) {
    let workingBlob: Blob = rawFile;
    if (/\.heic$/i.test(rawFile.name) || /\.heif$/i.test(rawFile.name) || rawFile.type.includes('heic')) {
      const converted = await heic2any({ blob: rawFile, toType: 'image/jpeg', quality: 0.92 });
      workingBlob = Array.isArray(converted) ? converted[0] : converted;
    }

    // Normalize any image (webp/avif/bmp/svg/png/jpg) via canvas to PNG or JPG
    const imgUrl = URL.createObjectURL(workingBlob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image ${rawFile.name}`));
      el.src = imgUrl;
    });
    URL.revokeObjectURL(imgUrl);

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 800;
    canvas.height = img.naturalHeight || 600;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0);
    }
    const pngBytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (!b) reject(new Error('Canvas encoding failed'));
        else b.arrayBuffer().then(resolve, reject);
      }, 'image/png');
    });

    const embedded = await pdfDoc.embedPng(pngBytes);
    const imgW = embedded.width;
    const imgH = embedded.height;

    let targetW = imgW + marginPt * 2;
    let targetH = imgH + marginPt * 2;

    if (pageSize === 'a4') {
      targetW = 595.28;
      targetH = 841.89;
    } else if (pageSize === 'letter') {
      targetW = 612;
      targetH = 792;
    }

    const page = pdfDoc.addPage([targetW, targetH]);
    const availW = Math.max(20, targetW - marginPt * 2);
    const availH = Math.max(20, targetH - marginPt * 2);
    const ratio = Math.min(availW / imgW, availH / imgH);
    const drawW = imgW * ratio;
    const drawH = imgH * ratio;

    page.drawImage(embedded, {
      x: (targetW - drawW) / 2,
      y: (targetH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function exportPdfToImagesZip(
  file: File,
  format: 'png' | 'jpeg' | 'webp',
  scale: number,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: rawBytes });
  const pdfDoc = await loadingTask.promise;
  const total = pdfDoc.numPages;
  const zip = new JSZip();
  const baseName = file.name.replace(/\.pdf$/i, '');
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  const ext = format === 'jpeg' ? 'jpg' : format;

  for (let i = 1; i <= total; i += 1) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (format === 'jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }

    const imgBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image export failed'))),
        mime,
        0.92,
      );
    });
    const num = String(i).padStart(3, '0');
    zip.file(`${baseName}_page_${num}.${ext}`, imgBlob);
    onProgress?.(Math.round((i / total) * 100));
  }

  await loadingTask.destroy();
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${baseName}_${ext}_pages.zip`,
    pageCount: total,
  };
}
