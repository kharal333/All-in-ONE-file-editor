import type { ToolRecommendation, WorkspaceId } from '../types/studio';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function getFileExtension(filename: string): string {
  const clean = filename.trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

/**
 * Parses page range expressions like "1-3, 5, 8-10" into 1-based sorted unique page numbers.
 */
export function parsePageRanges(input: string, maxPages: number): { pages: number[]; error?: string } {
  if (maxPages <= 0) {
    return { pages: [], error: 'Document has no pages.' };
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return { pages: [], error: 'Enter at least one page number or range (e.g. 1-3, 5).' };
  }

  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  const selected = new Set<number>();

  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1 || page > maxPages) {
        return { pages: [], error: `Page ${page} is out of bounds (1–${maxPages}).` };
      }
      selected.add(page);
    } else if (/^\d+\s*-\s*\d+$/.test(part)) {
      const [startStr, endStr] = part.split('-');
      const start = Number(startStr.trim());
      const end = Number(endStr.trim());
      if (start < 1 || end < 1 || start > maxPages || end > maxPages) {
        return { pages: [], error: `Range ${start}-${end} exceeds page bounds (1–${maxPages}).` };
      }
      if (start > end) {
        return { pages: [], error: `Invalid range ${start}-${end}: start must be <= end.` };
      }
      for (let i = start; i <= end; i += 1) {
        selected.add(i);
      }
    } else {
      return { pages: [], error: `Invalid token "${part}". Use numbers or ranges like 1-3, 5.` };
    }
  }

  return { pages: Array.from(selected).sort((a, b) => a - b) };
}

export interface MagicSignatureInfo {
  hexPrefix: string;
  detectedType: string;
  detectedMime: string;
  extensionHint: string;
}

export function detectMagicBytes(bytes: Uint8Array): MagicSignatureInfo {
  const slice = bytes.slice(0, 16);
  const hexParts = Array.from(slice).map((b) => b.toString(16).padStart(2, '0').toUpperCase());
  const hexPrefix = hexParts.slice(0, 8).join(' ');

  const startsWith = (sig: number[], offset = 0): boolean =>
    sig.every((val, idx) => bytes[offset + idx] === val);

  const asciiAt = (offset: number, len: number): string =>
    Array.from(bytes.slice(offset, offset + len))
      .map((b) => String.fromCharCode(b))
      .join('');

  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { hexPrefix, detectedType: 'PDF Document', detectedMime: 'application/pdf', extensionHint: 'pdf' };
  }
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { hexPrefix, detectedType: 'PNG Image', detectedMime: 'image/png', extensionHint: 'png' };
  }
  if (startsWith([0xff, 0xd8, 0xff])) {
    return { hexPrefix, detectedType: 'JPEG Image', detectedMime: 'image/jpeg', extensionHint: 'jpg' };
  }
  if (startsWith([0x47, 0x49, 0x46, 0x38])) {
    return { hexPrefix, detectedType: 'GIF Image', detectedMime: 'image/gif', extensionHint: 'gif' };
  }
  if (asciiAt(0, 4) === 'RIFF' && asciiAt(8, 4) === 'WEBP') {
    return { hexPrefix, detectedType: 'WebP Image', detectedMime: 'image/webp', extensionHint: 'webp' };
  }
  if (asciiAt(0, 4) === 'RIFF' && asciiAt(8, 4) === 'WAVE') {
    return { hexPrefix, detectedType: 'WAV Audio (RIFF)', detectedMime: 'audio/wav', extensionHint: 'wav' };
  }
  if (asciiAt(0, 4) === 'RIFF' && asciiAt(8, 4) === 'AVI ') {
    return { hexPrefix, detectedType: 'AVI Video', detectedMime: 'video/x-msvideo', extensionHint: 'avi' };
  }
  if (asciiAt(4, 4) === 'ftyp') {
    const brand = asciiAt(8, 4);
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand.toLowerCase())) {
      return { hexPrefix, detectedType: `HEIF / HEIC Image (${brand})`, detectedMime: 'image/heic', extensionHint: 'heic' };
    }
    return { hexPrefix, detectedType: `ISO Base Media / MP4 (${brand})`, detectedMime: 'video/mp4', extensionHint: 'mp4' };
  }
  if (startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06])) {
    return { hexPrefix, detectedType: 'ZIP / OpenXML Container (PKZIP)', detectedMime: 'application/zip', extensionHint: 'zip' };
  }
  if (startsWith([0x1a, 0x45, 0xdf, 0xa3])) {
    return { hexPrefix, detectedType: 'Matroska / WebM Video (EBML)', detectedMime: 'video/webm', extensionHint: 'webm' };
  }
  if (startsWith([0x49, 0x44, 0x33]) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
    return { hexPrefix, detectedType: 'MP3 Audio Stream', detectedMime: 'audio/mpeg', extensionHint: 'mp3' };
  }
  if (asciiAt(0, 4) === 'OggS') {
    return { hexPrefix, detectedType: 'Ogg Container', detectedMime: 'audio/ogg', extensionHint: 'ogg' };
  }
  if (asciiAt(0, 4) === 'fLaC') {
    return { hexPrefix, detectedType: 'FLAC Lossless Audio', detectedMime: 'audio/flac', extensionHint: 'flac' };
  }
  if (startsWith([0x4d, 0x5a])) {
    return { hexPrefix, detectedType: 'DOS / Windows Executable (PE/MZ)', detectedMime: 'application/vnd.microsoft.portable-executable', extensionHint: 'exe' };
  }
  if (asciiAt(0, 15) === 'SQLite format 3') {
    return { hexPrefix, detectedType: 'SQLite 3 Database', detectedMime: 'application/vnd.sqlite3', extensionHint: 'sqlite' };
  }
  if (startsWith([0x00, 0x01, 0x00, 0x00])) {
    return { hexPrefix, detectedType: 'TrueType Font (TTF)', detectedMime: 'font/ttf', extensionHint: 'ttf' };
  }
  if (asciiAt(0, 4) === 'OTTO') {
    return { hexPrefix, detectedType: 'OpenType Font (OTF)', detectedMime: 'font/otf', extensionHint: 'otf' };
  }
  if (startsWith([0x42, 0x4d])) {
    return { hexPrefix, detectedType: 'Bitmap Image (BMP)', detectedMime: 'image/bmp', extensionHint: 'bmp' };
  }
  if (startsWith([0x00, 0x00, 0x01, 0x00])) {
    return { hexPrefix, detectedType: 'Windows Icon (ICO)', detectedMime: 'image/x-icon', extensionHint: 'ico' };
  }

  // Check if UTF-8 plain text / JSON / XML / SVG
  const sampleLen = Math.min(bytes.length, 256);
  let printableCount = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126)) {
      printableCount += 1;
    }
  }
  if (sampleLen > 0 && printableCount / sampleLen > 0.9) {
    const textPreview = asciiAt(0, Math.min(bytes.length, 128)).trimStart();
    if (textPreview.startsWith('{') || textPreview.startsWith('[')) {
      return { hexPrefix, detectedType: 'UTF-8 JSON Document', detectedMime: 'application/json', extensionHint: 'json' };
    }
    if (textPreview.startsWith('<svg')) {
      return { hexPrefix, detectedType: 'Scalable Vector Graphics (SVG)', detectedMime: 'image/svg+xml', extensionHint: 'svg' };
    }
    if (textPreview.startsWith('<')) {
      return { hexPrefix, detectedType: 'XML / HTML Markup', detectedMime: 'application/xml', extensionHint: 'xml' };
    }
    return { hexPrefix, detectedType: 'Plain UTF-8 / ASCII Text', detectedMime: 'text/plain', extensionHint: 'txt' };
  }

  return { hexPrefix, detectedType: 'Binary / Custom Format', detectedMime: 'application/octet-stream', extensionHint: 'bin' };
}

export function buildHexDump(bytes: Uint8Array, maxBytes = 512): string {
  const limit = Math.min(bytes.length, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < limit; offset += 16) {
    const chunk = bytes.slice(offset, Math.min(offset + 16, limit));
    const addr = offset.toString(16).padStart(8, '0').toUpperCase();
    const hexParts: string[] = [];
    for (let i = 0; i < 16; i += 1) {
      if (i < chunk.length) {
        hexParts.push(chunk[i].toString(16).padStart(2, '0').toUpperCase());
      } else {
        hexParts.push('  ');
      }
    }
    const hexLeft = hexParts.slice(0, 8).join(' ');
    const hexRight = hexParts.slice(8, 16).join(' ');
    const ascii = Array.from(chunk)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    lines.push(`${addr}  ${hexLeft}  ${hexRight}  |${ascii}|`);
  }
  return lines.join('\n');
}

export function recommendToolsForFile(
  filename: string,
  mimeType = '',
): { workspace: WorkspaceId; defaultTab: string; recommendations: ToolRecommendation[] } {
  const ext = getFileExtension(filename);
  const mime = mimeType.toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') {
    return {
      workspace: 'pdf',
      defaultTab: 'organizer',
      recommendations: [
        { workspace: 'pdf', tab: 'organizer', label: 'Organize & Rotate Pages', description: 'Reorder, rotate, delete, watermark or merge PDFs', accent: 'cobalt' },
        { workspace: 'pdf', tab: 'compressor', label: 'Smart PDF Compressor', description: 'Shrink scanned PDFs under portal size limits', accent: 'terracotta' },
        { workspace: 'pdf', tab: 'splitter', label: 'Split & Extract Pages', description: 'Extract custom ranges or burst pages into ZIP', accent: 'cobalt' },
        { workspace: 'pdf', tab: 'converters', label: 'PDF to DOCX / Images / Text', description: 'Convert pages to Word, PNG/JPG/WEBP or Markdown', accent: 'sage' },
      ],
    };
  }

  if (ext === 'docx' || ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    if (ext === 'csv') {
      return {
        workspace: 'pdf',
        defaultTab: 'converters',
        recommendations: [
          { workspace: 'pdf', tab: 'converters', label: 'Spreadsheet to PDF & JSON', description: 'Render formatted PDF tables or JSON from sheets', accent: 'cobalt' },
          { workspace: 'inspector', tab: 'formatter', label: 'Data Formatter (CSV / JSON / XML)', description: 'Convert, clean, and inspect tabular data', accent: 'sage' },
        ],
      };
    }
    return {
      workspace: 'pdf',
      defaultTab: 'converters',
      recommendations: [
        { workspace: 'pdf', tab: 'converters', label: ext === 'docx' ? 'DOCX to PDF' : 'Spreadsheet to PDF & JSON', description: 'Convert Office documents locally into crisp PDFs', accent: 'cobalt' },
        { workspace: 'inspector', tab: 'xray', label: 'Inspect File X-Ray', description: 'View magic bytes, SHA-256 hash & container details', accent: 'ink' },
      ],
    };
  }

  if (ext === 'heic' || ext === 'heif' || mime.includes('heic') || mime.includes('heif')) {
    return {
      workspace: 'image',
      defaultTab: 'heic',
      recommendations: [
        { workspace: 'image', tab: 'heic', label: 'HEIC Viewer & Converter', description: 'Preview Apple HEIC photos & convert to JPG/PNG/WEBP', accent: 'terracotta' },
        { workspace: 'image', tab: 'bg-remove', label: 'AI Background Remover', description: 'Cut out subjects locally with WebAssembly AI', accent: 'sage' },
      ],
    };
  }

  if (['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'ico', 'svg', 'gif'].includes(ext) || mime.startsWith('image/')) {
    return {
      workspace: 'image',
      defaultTab: 'converter',
      recommendations: [
        { workspace: 'image', tab: 'bg-remove', label: 'AI Background Remover', description: 'Remove background locally & apply studio backdrops', accent: 'sage' },
        { workspace: 'image', tab: 'converter', label: 'Image Converter & Resizer', description: 'Convert PNG/JPG/WEBP/AVIF/BMP/ICO & resize', accent: 'terracotta' },
        { workspace: 'pdf', tab: 'converters', label: 'Images to PDF', description: 'Combine images into an A4 or Letter PDF booklet', accent: 'cobalt' },
      ],
    };
  }

  if (['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return {
      workspace: 'media',
      defaultTab: 'video',
      recommendations: [
        { workspace: 'media', tab: 'video', label: 'Video Converter & Compressor', description: 'Export MP4/WEBM/GIF or compress for WhatsApp/Discord', accent: 'plum' },
        { workspace: 'media', tab: 'audio', label: 'Extract Audio Track', description: 'Rip crisp WAV or MP3 audio from this video', accent: 'plum' },
      ],
    };
  }

  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext) || mime.startsWith('audio/')) {
    return {
      workspace: 'media',
      defaultTab: 'audio',
      recommendations: [
        { workspace: 'media', tab: 'audio', label: 'Audio Converter & Waveform', description: 'Inspect waveform & transcode to WAV, MP3 or OGG', accent: 'plum' },
        { workspace: 'inspector', tab: 'xray', label: 'File X-Ray Inspector', description: 'Verify container headers & SHA-256 digest', accent: 'ink' },
      ],
    };
  }

  if (ext === 'zip' || mime === 'application/zip') {
    return {
      workspace: 'inspector',
      defaultTab: 'zip',
      recommendations: [
        { workspace: 'inspector', tab: 'zip', label: 'ZIP Archive Explorer', description: 'Browse folder tree and extract individual entries', accent: 'ink' },
        { workspace: 'inspector', tab: 'xray', label: 'File X-Ray Inspector', description: 'Verify PKZIP signature & SHA-256 checksum', accent: 'ink' },
      ],
    };
  }

  if (['json', 'xml', 'txt', 'md'].includes(ext)) {
    return {
      workspace: 'inspector',
      defaultTab: 'formatter',
      recommendations: [
        { workspace: 'inspector', tab: 'formatter', label: 'Structured Data Formatter', description: 'Beautify, validate & convert JSON, CSV, XML, TXT', accent: 'sage' },
        { workspace: 'inspector', tab: 'xray', label: 'File X-Ray Inspector', description: 'Inspect raw bytes & cryptographic checksum', accent: 'ink' },
      ],
    };
  }

  return {
    workspace: 'inspector',
    defaultTab: 'xray',
    recommendations: [
      { workspace: 'inspector', tab: 'xray', label: 'Universal File X-Ray Inspector', description: 'Analyze Magic Bytes, MIME, SHA-256 & Hex dump', accent: 'ink' },
      { workspace: 'inspector', tab: 'zip', label: 'Add to ZIP Archive', description: 'Bundle files into a clean compressed .zip', accent: 'sage' },
    ],
  };
}

// Structured Data Conversion Helpers
export function formatJsonString(raw: string): string {
  const parsed = JSON.parse(raw);
  return JSON.stringify(parsed, null, 2);
}

export function jsonToCsvString(raw: string): string {
  const parsed = JSON.parse(raw);
  const rows: Record<string, unknown>[] = Array.isArray(parsed)
    ? parsed.map((item) => (typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : { value: item }))
    : [typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : { value: parsed }];

  if (rows.length === 0) return '';
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));

  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = headers.map(escapeCell).join(',');
  const bodyLines = rows.map((row) => headers.map((h) => escapeCell(row[h])).join(','));
  return [headerLine, ...bodyLines].join('\n');
}

export function csvToJsonString(csv: string): string {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i];
    const next = csv[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return '[]';

  const headers = nonEmpty[0].map((h, idx) => h.trim() || `column_${idx + 1}`);
  const objects = nonEmpty.slice(1).map((row) => {
    const obj: Record<string, string | number | boolean> = {};
    headers.forEach((header, idx) => {
      const rawVal = (row[idx] ?? '').trim();
      if (rawVal === 'true') obj[header] = true;
      else if (rawVal === 'false') obj[header] = false;
      else if (rawVal !== '' && !Number.isNaN(Number(rawVal))) obj[header] = Number(rawVal);
      else obj[header] = rawVal;
    });
    return obj;
  });

  return JSON.stringify(objects, null, 2);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function serializeXmlNode(key: string, value: unknown, indent = '  '): string {
  const safeTag = key.replace(/[^a-zA-Z0-9_-]/g, '_') || 'item';
  if (Array.isArray(value)) {
    return value.map((item) => serializeXmlNode(safeTag, item, indent)).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return `${indent}<${safeTag} />`;
    const children = entries.map(([k, v]) => serializeXmlNode(k, v, `${indent}  `)).join('\n');
    return `${indent}<${safeTag}>\n${children}\n${indent}</${safeTag}>`;
  }
  return `${indent}<${safeTag}>${escapeXml(value === null || value === undefined ? '' : String(value))}</${safeTag}>`;
}

export function jsonToXmlString(raw: string): string {
  const parsed = JSON.parse(raw);
  const body = Array.isArray(parsed)
    ? parsed.map((item) => serializeXmlNode('record', item, '  ')).join('\n')
    : serializeXmlNode('data', parsed, '  ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<root>\n${body}\n</root>`;
}
