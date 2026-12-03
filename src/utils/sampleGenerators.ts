import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';

export async function generateSamplePdfFile(): Promise<File> {
  const doc = await PDFDocument.create();
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pagesMeta = [
    {
      num: '01',
      title: 'Kaghaz & Craft — Quarterly Print Ledger',
      subtitle: 'Swiss Paper Stock, Offset Ink & Studio Specimen Report',
      accent: rgb(0.91, 0.34, 0.05),
      lines: [
        'Studio Location: Basel & Lahore Atelier (100% Local Press Proof)',
        'Paper Weight: 120gsm Warm Alabaster Uncoated Cotton Stock',
        'Inspection Status: Cleared for Page Reordering, Splitting & Compression',
        'Notes: All vector shapes, headers, and tabular records are native PDF objects.',
      ],
    },
    {
      num: '02',
      title: 'Production Run & Ink Calibration',
      subtitle: 'CMYK & Spot Terracotta Coverage Breakdown',
      accent: rgb(0.11, 0.31, 0.85),
      lines: [
        'Batch A-14: 2,400 Folio Covers — Vermilion Terracotta (#EA580C)',
        'Batch B-09: 1,850 Archival Inserts — Deep Charcoal (#1C1917)',
        'Batch C-22: 960 Blueprint Foldouts — Cobalt Ink (#1D4ED8)',
        'Tolerance: +/- 0.15mm trim registration across 300 DPI press plates.',
      ],
    },
    {
      num: '03',
      title: 'Archival Verification & Checksum Certificate',
      subtitle: 'Zero-Cloud Local Browser Processing Specimen',
      accent: rgb(0.08, 0.5, 0.24),
      lines: [
        '1. Rotate, delete, or reorder pages visually in the PDF Organizer.',
        '2. Extract page ranges (e.g., 1-2) or burst all pages into a ZIP archive.',
        '3. Compress at Screen 72dpi or Ebook 150dpi to inspect live MB savings.',
        '4. Export directly to Word (.docx), PNG/JPG/WEBP, or clean Markdown.',
      ],
    },
  ];

  for (const meta of pagesMeta) {
    const page = doc.addPage([595.28, 841.89]);
    // Warm alabaster background block
    page.drawRectangle({
      x: 0,
      y: 0,
      width: 595.28,
      height: 841.89,
      color: rgb(0.98, 0.97, 0.96),
    });

    // Top rule & folio number
    page.drawRectangle({
      x: 48,
      y: 748,
      width: 499,
      height: 3,
      color: rgb(0.11, 0.1, 0.09),
    });
    page.drawText(`FOLIO ${meta.num}`, {
      x: 48,
      y: 764,
      size: 11,
      font: sansBold,
      color: meta.accent,
    });
    page.drawText(meta.title, {
      x: 48,
      y: 702,
      size: 22,
      font: serif,
      color: rgb(0.11, 0.1, 0.09),
    });
    page.drawText(meta.subtitle, {
      x: 48,
      y: 676,
      size: 12,
      font: sans,
      color: rgb(0.34, 0.33, 0.31),
    });

    // Geometric printmaker specimen graphic
    page.drawRectangle({
      x: 48,
      y: 470,
      width: 499,
      height: 170,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.11, 0.1, 0.09),
      borderWidth: 1.5,
    });
    page.drawCircle({
      x: 145,
      y: 555,
      size: 52,
      color: meta.accent,
    });
    page.drawRectangle({
      x: 230,
      y: 515,
      width: 280,
      height: 80,
      color: rgb(0.95, 0.94, 0.92),
      borderColor: rgb(0.11, 0.1, 0.09),
      borderWidth: 1,
    });
    page.drawText('SPECIMEN PRINT PLATE', {
      x: 252,
      y: 560,
      size: 12,
      font: sansBold,
      color: rgb(0.11, 0.1, 0.09),
    });
    page.drawText('100% Client-Side Vector PDF', {
      x: 252,
      y: 538,
      size: 10,
      font: sans,
      color: rgb(0.34, 0.33, 0.31),
    });

    // Body lines
    let y = 418;
    for (const line of meta.lines) {
      page.drawText(line, {
        x: 48,
        y,
        size: 12,
        font: sans,
        color: rgb(0.11, 0.1, 0.09),
      });
      y -= 28;
    }

    // Footer
    page.drawText(`Kaghaz & Craft Specimen Document — Page ${meta.num} of 03`, {
      x: 48,
      y: 48,
      size: 9.5,
      font: sans,
      color: rgb(0.45, 0.43, 0.41),
    });
  }

  const bytes = await doc.save();
  return new File([bytes.buffer as ArrayBuffer], 'Kaghaz_Studio_Report.pdf', { type: 'application/pdf' });
}

export async function generateSampleSpreadsheetFile(): Promise<File> {
  const rows = [
    ['Item Code', 'Paper Stock', 'Weight (GSM)', 'Sheets', 'Unit Cost ($)', 'Studio Zone'],
    ['KC-101', 'Alabaster Cotton', 120, 500, 42.5, 'Press Room A'],
    ['KC-102', 'Warm Sand Laid', 160, 250, 38.0, 'Bindery B'],
    ['KC-103', 'Cobalt Blueprint Vellum', 90, 1000, 64.0, 'Drafting Loft'],
    ['KC-104', 'Terracotta Cover', 270, 150, 55.25, 'Finishing Desk'],
    ['KC-105', 'Sage Archival Rag', 200, 300, 71.0, 'Vault Storage'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'PaperInventory');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new File([buf], 'Quarterly_Print_Ledger.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function generateSampleImageFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Clean high-contrast background for background-removal & format-conversion testing
  ctx.fillStyle = '#F3EFEA';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Studio botanical vase / geometric emblem subject centered cleanly
  ctx.fillStyle = '#1C1917';
  ctx.beginPath();
  ctx.roundRect(240, 110, 240, 320, 28);
  ctx.fill();

  ctx.fillStyle = '#EA580C';
  ctx.beginPath();
  ctx.arc(360, 225, 68, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FAF8F5';
  ctx.fillRect(280, 325, 160, 18);
  ctx.fillRect(305, 360, 110, 12);

  ctx.fillStyle = '#15803D';
  ctx.beginPath();
  ctx.arc(445, 145, 22, 0, Math.PI * 2);
  ctx.fill();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Sample image failed'))), 'image/png');
  });
  return new File([blob], 'Studio_Specimen_Card.png', { type: 'image/png' });
}

export async function generateSampleDocxFile(): Promise<File> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: 'Kaghaz & Craft Editorial Brief', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'This sample Microsoft Word (.docx) document was generated directly inside your browser using the docx engine.',
              }),
            ],
          }),
          new Paragraph({ text: 'Production Specifications', heading: HeadingLevel.HEADING_2 }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'You can convert this .docx file immediately into a clean paginated A4 PDF using Mammoth + pdf-lib without uploading a single byte to any server.',
              }),
            ],
          }),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  return new File([blob], 'Editorial_Brief.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function generateSampleZipFile(): Promise<File> {
  const zip = new JSZip();
  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        studio: 'Kaghaz & Craft',
        edition: 'Swiss Paper Press',
        localOnly: true,
        items: ['specimen.svg', 'notes.md'],
      },
      null,
      2,
    ),
  );
  zip.file(
    'notes/studio-notes.md',
    '# Printmaker Notes\n\nAll files inside this archive were generated and compressed locally in the browser.\n',
  );
  zip.file(
    'assets/emblem.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#FAF8F5" stroke="#1C1917" stroke-width="4"/><circle cx="60" cy="60" r="32" fill="#EA580C"/></svg>',
  );
  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'Studio_Press_Kit.zip', { type: 'application/zip' });
}

export async function generateSampleAudioFile(): Promise<File> {
  const sampleRate = 44100;
  const durationSec = 2.4;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length * 2, true);

  // Warm C-major arpeggio chime
  const freqs = [261.63, 329.63, 392.0, 523.25];
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const noteIdx = Math.min(freqs.length - 1, Math.floor(t / 0.6));
    const localT = t - noteIdx * 0.6;
    const env = Math.exp(-localT * 3.5);
    const wave = Math.sin(2 * Math.PI * freqs[noteIdx] * t) * 0.45 * env;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, wave)) * 0x7fff, true);
  }

  return new File([buffer], 'Studio_Chime_Arpeggio.wav', { type: 'audio/wav' });
}

export async function generateSampleVideoFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 800_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
  });

  recorder.start(100);
  const totalFrames = 36; // 1.5s clip
  for (let f = 0; f < totalFrames; f += 1) {
    const progress = f / totalFrames;
    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, 480, 270);

    ctx.strokeStyle = '#1C1917';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 16, 448, 238);

    const x = 90 + progress * 300;
    ctx.fillStyle = '#EA580C';
    ctx.beginPath();
    ctx.arc(x, 135, 36, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1C1917';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Kaghaz & Craft Motion Clip', 105, 62);
    await new Promise((r) => setTimeout(r, 35));
  }
  recorder.stop();
  const blob = await done;
  return new File([blob], 'Motion_Loop_Sample.webm', { type: 'video/webm' });
}
