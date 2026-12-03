import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

export type VideoPresetId = 'original' | 'whatsapp-16' | 'discord-10' | 'web-720p';
export type VideoOutputFormat = 'webm' | 'mp4' | 'gif';
export type AudioOutputFormat = 'wav' | 'webm' | 'ogg';

let ffmpegInstance: FFmpeg | null = null;

export function isSharedArrayBufferAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated === true;
}

/**
 * Pure TypeScript PCM 16-bit RIFF WAV encoder from Web Audio AudioBuffer.
 */
export function encodeAudioBufferToWav(audioBuffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c += 1) {
    channels.push(audioBuffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Pure TypeScript GIF89a animated encoder using 6x6x6 web-safe uniform quantization + LZW compression.
 * Guarantees 100% local video-to-GIF export even without SharedArrayBuffer.
 */
function encodeFramesToGif(
  frames: ImageData[],
  width: number,
  height: number,
  delayCs: number,
): Blob {
  const out: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i += 1) out.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    out.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  // Global Color Table Flag=1, Color Res=7, Sort=0, Size=7 (256 colors) -> 0xF7
  out.push(0xf7, 0, 0);

  // Build 256-color palette (216 6x6x6 color cube + 40 grayscale)
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 6; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        out.push(Math.round((r * 255) / 5), Math.round((g * 255) / 5), Math.round((b * 255) / 5));
      }
    }
  }
  for (let i = 0; i < 40; i += 1) {
    const v = Math.round((i * 255) / 39);
    out.push(v, v, v);
  }

  // Netscape 2.0 looping extension
  out.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const mapRgbToPalette = (r: number, g: number, b: number): number => {
    const ri = Math.round((r * 5) / 255);
    const gi = Math.round((g * 5) / 255);
    const bi = Math.round((b * 5) / 255);
    return ri * 36 + gi * 6 + bi;
  };

  for (const frame of frames) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x00);
    pushU16(delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    out.push(0x00); // No local color table

    // LZW Minimum Code Size = 8
    const minCodeSize = 8;
    out.push(minCodeSize);
    const clearCode = 256;
    const eoiCode = 257;

    const lzwBytes: number[] = [];
    let bitBuffer = 0;
    let bitCount = 0;
    let codeSize = 9;
    let nextCode = 258;
    let dict = new Map<string, number>();

    const writeCode = (code: number) => {
      bitBuffer |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        lzwBytes.push(bitBuffer & 0xff);
        bitBuffer >>= 8;
        bitCount -= 8;
      }
    };

    const resetDict = () => {
      dict = new Map<string, number>();
      codeSize = 9;
      nextCode = 258;
    };

    writeCode(clearCode);
    const data = frame.data;
    const totalPixels = width * height;
    let prefix = String(mapRgbToPalette(data[0], data[1], data[2]));

    for (let p = 1; p < totalPixels; p += 1) {
      const idx = p * 4;
      const colorIdx = mapRgbToPalette(data[idx], data[idx + 1], data[idx + 2]);
      const combined = `${prefix},${colorIdx}`;
      if (dict.has(combined)) {
        prefix = combined;
      } else {
        const outCode = prefix.includes(',') ? dict.get(prefix)! : Number(prefix);
        writeCode(outCode);
        if (nextCode < 4096) {
          dict.set(combined, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize += 1;
          }
        } else {
          writeCode(clearCode);
          resetDict();
        }
        prefix = String(colorIdx);
      }
    }

    const lastCode = prefix.includes(',') ? dict.get(prefix)! : Number(prefix);
    writeCode(lastCode);
    writeCode(eoiCode);
    if (bitCount > 0) lzwBytes.push(bitBuffer & 0xff);

    // Emit sub-blocks (max 255 bytes each)
    for (let i = 0; i < lzwBytes.length; i += 255) {
      const chunk = lzwBytes.slice(i, i + 255);
      out.push(chunk.length);
      for (const b of chunk) out.push(b);
    }
    out.push(0x00); // Block terminator
  }

  out.push(0x3b); // GIF trailer
  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}

export async function convertVideoToAnimatedGif(
  file: File,
  targetWidth = 360,
  fps = 8,
  maxDurationSec = 6,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; frameCount: number; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('Could not decode video metadata'));
  });

  const duration = Math.min(maxDurationSec, Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3);
  const aspect = video.videoHeight > 0 ? video.videoHeight / video.videoWidth : 9 / 16;
  const w = Math.max(120, Math.min(480, targetWidth));
  const h = Math.max(90, Math.round(w * aspect));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const totalFrames = Math.max(2, Math.floor(duration * fps));
  const frames: ImageData[] = [];

  for (let i = 0; i < totalFrames; i += 1) {
    const t = (i / totalFrames) * duration;
    video.currentTime = t;
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
    });
    ctx.drawImage(video, 0, 0, w, h);
    frames.push(ctx.getImageData(0, 0, w, h));
    onProgress?.(Math.round(((i + 1) / totalFrames) * 85));
  }

  URL.revokeObjectURL(url);
  const delayCs = Math.max(4, Math.round(100 / fps));
  const gifBlob = encodeFramesToGif(frames, w, h, delayCs);
  onProgress?.(100);
  return { blob: gifBlob, frameCount: frames.length, width: w, height: h };
}

export async function transcodeVideoClientSide(
  file: File,
  format: 'webm' | 'mp4',
  preset: VideoPresetId,
  onProgress?: (pct: number, engineLabel: string) => void,
): Promise<{ blob: Blob; actualExt: string; engineUsed: string }> {
  // Prefer FFmpeg WASM when SharedArrayBuffer + crossOriginIsolated are available
  if (isSharedArrayBufferAvailable()) {
    try {
      onProgress?.(10, 'FFmpeg WebAssembly');
      if (!ffmpegInstance) {
        ffmpegInstance = new FFmpeg();
        await ffmpegInstance.load();
      }
      const inName = `input_${Date.now()}.${file.name.split('.').pop() || 'mp4'}`;
      const outName = `output_${Date.now()}.${format}`;
      await ffmpegInstance.writeFile(inName, await fetchFile(file));

      const args = ['-i', inName];
      if (preset === 'whatsapp-16') {
        args.push('-vf', 'scale=-2:720', '-b:v', '900k');
      } else if (preset === 'discord-10') {
        args.push('-vf', 'scale=-2:540', '-b:v', '600k');
      } else if (preset === 'web-720p') {
        args.push('-vf', 'scale=-2:720', '-crf', '26');
      }
      args.push(outName);
      onProgress?.(50, 'FFmpeg WebAssembly');
      await ffmpegInstance.exec(args);
      const data = (await ffmpegInstance.readFile(outName)) as Uint8Array;
      onProgress?.(100, 'FFmpeg WebAssembly');
      return {
        blob: new Blob([data.buffer as ArrayBuffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' }),
        actualExt: format,
        engineUsed: 'FFmpeg WebAssembly',
      };
    } catch {
      // Fall through cleanly to native Canvas + MediaRecorder engine
    }
  }

  // Browser-native HTML5 Video + Canvas + MediaRecorder fallback (works inside sandboxed iframes!)
  onProgress?.(15, 'HTML5 Canvas + MediaRecorder');
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('Could not decode video in browser'));
  });

  const maxH = preset === 'discord-10' ? 540 : preset === 'whatsapp-16' || preset === 'web-720p' ? 720 : video.videoHeight || 720;
  const scale = video.videoHeight > maxH ? maxH / video.videoHeight : 1;
  const w = Math.max(160, Math.round((video.videoWidth || 640) * scale));
  const h = Math.max(120, Math.round((video.videoHeight || 360) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, 20) : 3;
  let videoBitsPerSecond = 2_000_000;
  if (preset === 'whatsapp-16') {
    videoBitsPerSecond = Math.min(1_800_000, Math.max(250_000, Math.floor((14 * 8 * 1024 * 1024) / Math.max(duration, 1))));
  } else if (preset === 'discord-10') {
    videoBitsPerSecond = Math.min(1_200_000, Math.max(200_000, Math.floor((8.5 * 8 * 1024 * 1024) / Math.max(duration, 1))));
  } else if (preset === 'web-720p') {
    videoBitsPerSecond = 1_500_000;
  }

  const preferredMime =
    format === 'mp4' && MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, { mimeType: preferredMime, videoBitsPerSecond });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: preferredMime }));
  });

  video.currentTime = 0;
  recorder.start(150);
  await video.play();

  const start = performance.now();
  await new Promise<void>((resolve) => {
    const drawTick = () => {
      if (video.ended || video.paused || (performance.now() - start) / 1000 >= duration) {
        video.pause();
        resolve();
        return;
      }
      ctx.drawImage(video, 0, 0, w, h);
      const pct = Math.min(95, Math.round(((video.currentTime || 0) / duration) * 80) + 15);
      onProgress?.(pct, 'HTML5 Canvas + MediaRecorder');
      requestAnimationFrame(drawTick);
    };
    requestAnimationFrame(drawTick);
  });

  recorder.stop();
  const outBlob = await donePromise;
  URL.revokeObjectURL(url);
  onProgress?.(100, 'HTML5 Canvas + MediaRecorder');

  return {
    blob: outBlob,
    actualExt: preferredMime.includes('mp4') ? 'mp4' : 'webm',
    engineUsed: 'HTML5 Canvas + MediaRecorder',
  };
}

export async function decodeMediaAudioTrack(
  file: File,
): Promise<{ audioBuffer: AudioBuffer; peaks: number[]; duration: number; sampleRate: number }> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const bars = 96;
    const blockSize = Math.max(1, Math.floor(channelData.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i += 1) {
      let max = 0;
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      for (let j = start; j < end; j += 1) {
        const abs = Math.abs(channelData[j]);
        if (abs > max) max = abs;
      }
      peaks.push(max);
    }
    return {
      audioBuffer,
      peaks,
      duration: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
    };
  } finally {
    await ctx.close();
  }
}

export async function exportAudioBufferAsFormat(
  audioBuffer: AudioBuffer,
  format: AudioOutputFormat,
): Promise<{ blob: Blob; ext: string }> {
  if (format === 'wav') {
    return { blob: encodeAudioBufferToWav(audioBuffer), ext: 'wav' };
  }

  // Record Offline/Realtime buffer via MediaStreamDestination for WebM / OGG
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  const dest = ctx.createMediaStreamDestination();
  source.connect(dest);

  const desiredMime =
    format === 'ogg' && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
      ? 'audio/ogg;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';

  const recorder = new MediaRecorder(dest.stream, { mimeType: desiredMime });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const result = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: desiredMime }));
  });

  recorder.start();
  source.start();
  await new Promise<void>((resolve) => {
    source.onended = () => resolve();
    setTimeout(resolve, Math.min(12000, audioBuffer.duration * 1000 + 150));
  });
  recorder.stop();
  const blob = await result;
  await ctx.close();
  return { blob, ext: desiredMime.includes('ogg') ? 'ogg' : 'webm' };
}
