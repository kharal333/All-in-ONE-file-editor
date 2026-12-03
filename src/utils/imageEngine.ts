import heic2any from 'heic2any';
import { removeBackground } from '@imgly/background-removal';

export type TargetImageFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'bmp' | 'ico';

export interface ImageTransformOptions {
  format: TargetImageFormat;
  quality: number; // 0.1 - 1.0
  width: number;
  height: number;
  brightness: number; // 100 = normal
  contrast: number; // 100 = normal
  grayscale: boolean;
}

export async function convertHeicFile(
  file: File,
  targetFormat: 'jpeg' | 'png' | 'webp',
  quality: number,
): Promise<{ blob: Blob; previewUrl: string; width: number; height: number }> {
  const mime = targetFormat === 'png' ? 'image/png' : targetFormat === 'webp' ? 'image/webp' : 'image/jpeg';
  const result = await heic2any({
    blob: file,
    toType: mime,
    quality: Math.max(0.1, Math.min(1, quality)),
  });
  const blob = Array.isArray(result) ? result[0] : result;
  const previewUrl = URL.createObjectURL(blob);
  const dims = await getImageDimensionsFromUrl(previewUrl);
  return { blob, previewUrl, width: dims.width, height: dims.height };
}

export function getImageDimensionsFromUrl(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Unable to decode image dimensions'));
    img.src = url;
  });
}

export async function loadAnyImageToElement(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  let sourceBlob: Blob = file;
  if (/\.heic$/i.test(file.name) || /\.heif$/i.test(file.name) || file.type.includes('heic')) {
    const converted = await heic2any({ blob: file, toType: 'image/png' });
    sourceBlob = Array.isArray(converted) ? converted[0] : converted;
  }

  const objectUrl = URL.createObjectURL(sourceBlob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Failed to decode ${file.name}`));
    el.src = objectUrl;
  });
  return { img, objectUrl };
}

/**
 * Pure TypeScript 32-bit BGRA BMP encoder.
 */
function encodeCanvasToBmp(canvas: HTMLCanvasElement): Blob {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const imgData = ctx.getImageData(0, 0, w, h).data;
  const pixelBytes = w * h * 4;
  const fileSize = 54 + pixelBytes;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true); // pixel data offset

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true);
  view.setInt32(22, -h, true); // top-down
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true); // 32 bpp
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelBytes, true);

  let offset = 54;
  for (let i = 0; i < imgData.length; i += 4) {
    view.setUint8(offset++, imgData[i + 2]); // B
    view.setUint8(offset++, imgData[i + 1]); // G
    view.setUint8(offset++, imgData[i]); // R
    view.setUint8(offset++, imgData[i + 3]); // A
  }

  return new Blob([buf], { type: 'image/bmp' });
}

/**
 * Encodes a PNG canvas into a valid Windows .ICO container (PNG-inside-ICO).
 */
async function encodeCanvasToIco(canvas: HTMLCanvasElement): Promise<Blob> {
  const size = Math.min(256, Math.max(16, Math.min(canvas.width, canvas.height)));
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = size;
  iconCanvas.height = size;
  const ctx = iconCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(canvas, 0, 0, size, size);
  }
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    iconCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('ICO PNG export failed'))), 'image/png');
  });
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

  const headerSize = 6 + 16;
  const out = new ArrayBuffer(headerSize + pngBytes.byteLength);
  const view = new DataView(out);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // icon type
  view.setUint16(4, 1, true); // 1 image

  view.setUint8(6, size === 256 ? 0 : size);
  view.setUint8(7, size === 256 ? 0 : size);
  view.setUint8(8, 0);
  view.setUint8(9, 0);
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, headerSize, true);

  new Uint8Array(out, headerSize).set(pngBytes);
  return new Blob([out], { type: 'image/x-icon' });
}

export async function transformAndExportImage(
  file: File,
  options: ImageTransformOptions,
): Promise<{ blob: Blob; actualFormat: string; width: number; height: number }> {
  const { img, objectUrl } = await loadAnyImageToElement(file);
  try {
    const targetW = Math.max(1, Math.round(options.width || img.naturalWidth || 800));
    const targetH = Math.max(1, Math.round(options.height || img.naturalHeight || 600));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    if (options.format === 'jpeg' || options.format === 'bmp') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    const filterParts: string[] = [];
    if (options.brightness !== 100) filterParts.push(`brightness(${options.brightness}%)`);
    if (options.contrast !== 100) filterParts.push(`contrast(${options.contrast}%)`);
    if (options.grayscale) filterParts.push('grayscale(100%)');
    if (filterParts.length > 0) {
      ctx.filter = filterParts.join(' ');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (options.format === 'bmp') {
      return { blob: encodeCanvasToBmp(canvas), actualFormat: 'bmp', width: targetW, height: targetH };
    }
    if (options.format === 'ico') {
      return { blob: await encodeCanvasToIco(canvas), actualFormat: 'ico', width: targetW, height: targetH };
    }

    const mimeMap: Record<'png' | 'jpeg' | 'webp' | 'avif', string> = {
      png: 'image/png',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      avif: 'image/avif',
    };
    const desiredMime = mimeMap[options.format];
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))),
        desiredMime,
        options.quality,
      );
    });

    // Browsers without AVIF encode support fall back to PNG silently on canvas.toBlob
    const actualFormat =
      options.format === 'avif' && blob.type !== 'image/avif'
        ? blob.type.includes('webp')
          ? 'webp'
          : 'png'
        : options.format;

    return { blob, actualFormat, width: targetW, height: targetH };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function runLocalBackgroundRemoval(
  file: File,
  onProgress?: (label: string, progress: number) => void,
): Promise<{ transparentBlob: Blob; width: number; height: number }> {
  let inputBlob: Blob = file;
  if (/\.heic$/i.test(file.name) || /\.heif$/i.test(file.name) || file.type.includes('heic')) {
    onProgress?.('Decoding Apple HEIC photo…', 10);
    const converted = await heic2any({ blob: file, toType: 'image/png' });
    inputBlob = Array.isArray(converted) ? converted[0] : converted;
  }

  onProgress?.('Running local WebAssembly AI segmentation…', 25);

  const resultBlob = await removeBackground(inputBlob, {
    progress: (key: string, current: number, total: number) => {
      if (total > 0) {
        const pct = Math.min(95, Math.max(25, Math.round((current / total) * 70) + 25));
        onProgress?.(`Processing (${key.split('/').pop() || 'model'})…`, pct);
      }
    },
  });

  const url = URL.createObjectURL(resultBlob);
  const dims = await getImageDimensionsFromUrl(url);
  URL.revokeObjectURL(url);
  onProgress?.('Cutout complete', 100);
  return { transparentBlob: resultBlob, width: dims.width, height: dims.height };
}

export async function compositeCutoutBackdrop(
  transparentBlob: Blob,
  backdrop: { type: 'transparent' | 'solid' | 'gradient'; color1: string; color2?: string },
): Promise<Blob> {
  if (backdrop.type === 'transparent') return transparentBlob;

  const url = URL.createObjectURL(transparentBlob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load cutout preview'));
    el.src = url;
  });
  URL.revokeObjectURL(url);

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 800;
  canvas.height = img.naturalHeight || 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  if (backdrop.type === 'solid') {
    ctx.fillStyle = backdrop.color1;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, backdrop.color1);
    grad.addColorStop(1, backdrop.color2 || '#FAF8F5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.drawImage(img, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Composite failed'))), 'image/png');
  });
}
