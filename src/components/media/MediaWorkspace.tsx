import React, { useEffect, useRef, useState } from 'react';
import { Film, Music, Download, Play, Pause, Scissors } from 'lucide-react';
import type { MediaSubTab, StudioFile } from '../../types/studio';
import { formatBytes } from '../../utils/fileAnalysis';
import { replaceExtension, triggerDownload } from '../../utils/download';
import {
  convertVideoToAnimatedGif,
  decodeMediaAudioTrack,
  exportAudioBufferAsFormat,
  isSharedArrayBufferAvailable,
  transcodeVideoClientSide,
  type AudioOutputFormat,
  type VideoOutputFormat,
  type VideoPresetId,
} from '../../utils/mediaEngine';

interface MediaWorkspaceProps {
  activeTab: MediaSubTab;
  onTabChange: (tab: MediaSubTab) => void;
  studioFiles: StudioFile[];
  onNotify: (kind: 'success' | 'info' | 'error', title: string, detail?: string) => void;
}

export const MediaWorkspace: React.FC<MediaWorkspaceProps> = ({
  activeTab,
  onTabChange,
  studioFiles,
  onNotify,
}) => {
  const videoFiles = studioFiles.filter(
    (f) => ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(f.extension) || f.mimeType.startsWith('video/'),
  );
  const audioCapableFiles = studioFiles.filter(
    (f) =>
      ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'mp4', 'webm', 'mov'].includes(f.extension) ||
      f.mimeType.startsWith('audio/') ||
      f.mimeType.startsWith('video/'),
  );

  // Video state
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoFormat, setVideoFormat] = useState<VideoOutputFormat>('webm');
  const [videoPreset, setVideoPreset] = useState<VideoPresetId>('whatsapp-16');
  const [gifWidth, setGifWidth] = useState(360);
  const [gifFps, setGifFps] = useState(8);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoResult, setVideoResult] = useState<{ blob: Blob; filename: string; engine: string } | null>(null);

  // Audio state
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [audioOutputFmt, setAudioOutputFmt] = useState<AudioOutputFormat>('wav');
  const [audioBusy, setAudioBusy] = useState(false);
  const [decodedAudio, setDecodedAudio] = useState<{
    buffer: AudioBuffer;
    peaks: number[];
    duration: number;
    sampleRate: number;
  } | null>(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeVideoFile = videoFiles.find((f) => f.id === selectedVideoId) || videoFiles[0] || null;
  const activeAudioFile = audioCapableFiles.find((f) => f.id === selectedAudioId) || audioCapableFiles[0] || null;

  useEffect(() => {
    if (!activeVideoFile) {
      setVideoUrl('');
      return;
    }
    const url = URL.createObjectURL(activeVideoFile.file);
    setVideoUrl(url);
    setVideoResult(null);
    return () => URL.revokeObjectURL(url);
  }, [activeVideoFile?.id]);

  // Decode audio peaks for live waveform canvas
  useEffect(() => {
    if (!activeAudioFile) {
      setDecodedAudio(null);
      setAudioUrl('');
      return;
    }
    const url = URL.createObjectURL(activeAudioFile.file);
    setAudioUrl(url);
    setIsPlaying(false);

    let cancelled = false;
    (async () => {
      try {
        const decoded = await decodeMediaAudioTrack(activeAudioFile.file);
        if (!cancelled) {
          setDecodedAudio({
            buffer: decoded.audioBuffer,
            peaks: decoded.peaks,
            duration: decoded.duration,
            sampleRate: decoded.sampleRate,
          });
        }
      } catch {
        if (!cancelled) setDecodedAudio(null);
      }
    })();

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [activeAudioFile?.id]);

  // Render crisp Swiss printmaker waveform bars onto canvas
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, w, h);

    // Center rule
    ctx.strokeStyle = '#E2DCD5';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (!decodedAudio || decodedAudio.peaks.length === 0) return;

    const peaks = decodedAudio.peaks;
    const barW = w / peaks.length;
    peaks.forEach((peak, idx) => {
      const barH = Math.max(4, peak * (h - 20));
      ctx.fillStyle = idx % 2 === 0 ? '#7E22CE' : '#1C1917';
      ctx.fillRect(idx * barW + 1, (h - barH) / 2, Math.max(2, barW - 2), barH);
    });
  }, [decodedAudio]);

  const handleConvertVideo = async () => {
    if (!activeVideoFile) return;
    setVideoBusy(true);
    setVideoProgress(5);
    try {
      if (videoFormat === 'gif') {
        const res = await convertVideoToAnimatedGif(activeVideoFile.file, gifWidth, gifFps, 6, setVideoProgress);
        const filename = replaceExtension(activeVideoFile.name, 'gif');
        setVideoResult({ blob: res.blob, filename, engine: 'GIF89a LZW Local Encoder' });
        onNotify('success', 'Animated GIF Ready', `${res.frameCount} frames (${res.width}×${res.height})`);
      } else {
        const res = await transcodeVideoClientSide(activeVideoFile.file, videoFormat, videoPreset, (pct) =>
          setVideoProgress(pct),
        );
        const filename = replaceExtension(activeVideoFile.name, `${videoPreset}.${res.actualExt}`);
        setVideoResult({ blob: res.blob, filename, engine: res.engineUsed });
        onNotify(
          'success',
          'Video Processed',
          `${formatBytes(activeVideoFile.size)} → ${formatBytes(res.blob.size)}`,
        );
      }
    } catch (err) {
      onNotify('error', 'Video Transcode Failed', err instanceof Error ? err.message : 'Unable to process video');
    } finally {
      setVideoBusy(false);
    }
  };

  const handleExportAudio = async () => {
    if (!activeAudioFile) return;
    setAudioBusy(true);
    try {
      let buf = decodedAudio?.buffer;
      if (!buf) {
        const decoded = await decodeMediaAudioTrack(activeAudioFile.file);
        buf = decoded.audioBuffer;
      }
      const res = await exportAudioBufferAsFormat(buf, audioOutputFmt);
      const outName = replaceExtension(activeAudioFile.name, res.ext);
      triggerDownload(res.blob, outName);
      onNotify('success', 'Audio Exported', `${outName} (${formatBytes(res.blob.size)})`);
    } catch (err) {
      onNotify('error', 'Audio Export Failed', err instanceof Error ? err.message : 'Unable to decode audio track');
    } finally {
      setAudioBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DCD5] pb-4">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Media studio tools">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video'}
            onClick={() => onTabChange('video')}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
              activeTab === 'video'
                ? 'bg-[#7E22CE] text-white border-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
            }`}
          >
            <Film className="w-4 h-4 shrink-0" />
            <span>Video Converter &amp; Compressor</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audio'}
            onClick={() => onTabChange('audio')}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
              activeTab === 'audio'
                ? 'bg-[#7E22CE] text-white border-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
            }`}
          >
            <Music className="w-4 h-4 shrink-0" />
            <span>Audio Extractor &amp; Converter</span>
          </button>
        </div>

        <span className="font-mono-tech text-xs text-[#57534E]">
          Engine: {isSharedArrayBufferAvailable() ? 'FFmpeg WASM + Native Media' : 'Canvas + MediaRecorder + WebAudio'}
        </span>
      </div>

      {/* TAB 1: VIDEO CONVERTER & COMPRESSOR */}
      {activeTab === 'video' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 print-card p-6 space-y-5">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                Video Transcoder &amp; Compression Presets
              </h2>
              <p className="text-sm text-[#57534E] mt-1">
                Convert MP4, WEBM, MOV, or MKV to compact WebM/MP4 or crisp animated GIFs locally.
              </p>
            </div>

            {videoFiles.length > 0 && (
              <div>
                <label htmlFor="video-select" className="block text-xs font-semibold mb-1">
                  Active Video
                </label>
                <select
                  id="video-select"
                  value={activeVideoFile?.id || ''}
                  onChange={(e) => setSelectedVideoId(e.target.value)}
                  className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-xs font-medium"
                >
                  {videoFiles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({formatBytes(f.size)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="video-out-fmt" className="block text-xs font-semibold mb-1">
                Output Format
              </label>
              <select
                id="video-out-fmt"
                value={videoFormat}
                onChange={(e) => setVideoFormat(e.target.value as VideoOutputFormat)}
                className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
              >
                <option value="webm">WEBM (VP9/VP8 Web Video)</option>
                <option value="mp4">MP4 (H.264 / Browser Native)</option>
                <option value="gif">Animated GIF (.gif)</option>
              </select>
            </div>

            {videoFormat !== 'gif' ? (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#1C1917]">1-Click Compression Presets</div>
                <div className="grid grid-cols-1 gap-2">
                  {(
                    [
                      { id: 'whatsapp-16', title: 'WhatsApp Ready (< 16 MB)', desc: '720p adaptive bitrate targeting < 14 MB' },
                      { id: 'discord-10', title: 'Discord Ready (< 10 MB)', desc: '540p compact stream targeting < 8.5 MB' },
                      { id: 'web-720p', title: '720p Web Optimized', desc: 'Balanced 1.5 Mbps web streaming quality' },
                      { id: 'original', title: 'Original Resolution', desc: 'Keep native frame dimensions' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setVideoPreset(p.id)}
                      className={`p-3 text-left border cursor-pointer ${
                        videoPreset === p.id ? 'bg-[#FAF8F5] border-[#1C1917] font-semibold' : 'border-[#E2DCD5]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{p.title}</div>
                      <div className="text-[11px] text-[#57534E]">{p.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gif-w" className="block text-xs font-semibold mb-1">
                    GIF Width ({gifWidth}px)
                  </label>
                  <input
                    id="gif-w"
                    type="range"
                    min={200}
                    max={480}
                    step={20}
                    value={gifWidth}
                    onChange={(e) => setGifWidth(Number(e.target.value))}
                    className="w-full accent-[#7E22CE]"
                  />
                </div>
                <div>
                  <label htmlFor="gif-fps" className="block text-xs font-semibold mb-1">
                    Frame Rate ({gifFps} FPS)
                  </label>
                  <input
                    id="gif-fps"
                    type="range"
                    min={4}
                    max={15}
                    step={1}
                    value={gifFps}
                    onChange={(e) => setGifFps(Number(e.target.value))}
                    className="w-full accent-[#7E22CE]"
                  />
                </div>
              </div>
            )}

            {videoBusy && (
              <div className="space-y-1">
                <div className="text-xs font-mono-tech text-[#57534E]">Transcoding: {videoProgress}%</div>
                <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-3">
                  <div className="bg-[#7E22CE] h-full transition-all" style={{ width: `${videoProgress}%` }} />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!activeVideoFile || videoBusy}
              onClick={handleConvertVideo}
              className="print-btn bg-[#7E22CE] text-white w-full py-2.5 text-sm font-semibold cursor-pointer"
            >
              {videoBusy ? 'Processing Video…' : `Convert to ${videoFormat.toUpperCase()}`}
            </button>
          </div>

          <div className="lg:col-span-7 print-card p-6 space-y-4">
            <div className="flex items-center justify-between text-xs text-[#57534E]">
              <span>Video Stage</span>
              {activeVideoFile && (
                <span className="font-mono-tech tabular-nums">
                  {activeVideoFile.name} · {formatBytes(activeVideoFile.size)}
                </span>
              )}
            </div>

            {videoUrl ? (
              <video
                src={videoUrl}
                controls
                className="w-full max-h-80 bg-[#1C1917] border border-[#1C1917]"
              />
            ) : (
              <div className="h-72 bg-[#FAF8F5] border border-[#E2DCD5] flex items-center justify-center text-sm text-[#57534E]">
                Drop a video file above or click &ldquo;Sample Video&rdquo; to preview &amp; compress.
              </div>
            )}

            {videoResult && activeVideoFile && (
              <div className="bg-[#F3EFEA] border border-[#1C1917] p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-[#15803D]">
                    Ready · {videoResult.filename} ({formatBytes(videoResult.blob.size)})
                  </div>
                  <div className="font-mono-tech text-[#57534E]">Engine: {videoResult.engine}</div>
                </div>
                <button
                  type="button"
                  onClick={() => triggerDownload(videoResult.blob, videoResult.filename)}
                  className="print-btn bg-[#15803D] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Output</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AUDIO EXTRACTOR & CONVERTER */}
      {activeTab === 'audio' && (
        <div className="print-card p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                Audio Extractor, Converter &amp; Waveform Studio
              </h2>
              <p className="text-sm text-[#57534E] mt-1">
                Extract clean audio from any video file or convert between WAV, WEBM, and OGG with real-time waveform inspection.
              </p>
            </div>
            {audioCapableFiles.length > 0 && (
              <select
                aria-label="Active audio or video file"
                value={activeAudioFile?.id || ''}
                onChange={(e) => setSelectedAudioId(e.target.value)}
                className="bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-xs font-medium max-w-[260px]"
              >
                {audioCapableFiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({formatBytes(f.size)})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="border border-[#1C1917] bg-[#FAF8F5] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-[#57534E]">
              <span>Waveform Preview</span>
              {decodedAudio && (
                <span className="font-mono-tech tabular-nums">
                  {decodedAudio.duration.toFixed(2)}s · {decodedAudio.sampleRate} Hz
                </span>
              )}
            </div>
            <canvas
              ref={waveCanvasRef}
              width={900}
              height={130}
              data-testid="audio-waveform-canvas"
              className="w-full h-32 border border-[#E2DCD5]"
            />
            {audioUrl && (
              <div className="flex items-center gap-3">
                <audio
                  ref={audioElRef}
                  src={audioUrl}
                  onEnded={() => setIsPlaying(false)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => {
                    const el = audioElRef.current;
                    if (!el) return;
                    if (isPlaying) {
                      el.pause();
                      setIsPlaying(false);
                    } else {
                      el.play();
                      setIsPlaying(true);
                    }
                  }}
                  className="print-btn bg-[#FFFFFF] text-[#1C1917] px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play Track'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label htmlFor="audio-out-fmt" className="block text-xs font-semibold mb-1">
                Export Audio Format
              </label>
              <select
                id="audio-out-fmt"
                value={audioOutputFmt}
                onChange={(e) => setAudioOutputFmt(e.target.value as AudioOutputFormat)}
                className="bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
              >
                <option value="wav">Uncompressed PCM WAV (.wav)</option>
                <option value="ogg">Ogg Opus (.ogg)</option>
                <option value="webm">WebM Opus (.webm)</option>
              </select>
            </div>
            <button
              type="button"
              disabled={!activeAudioFile || audioBusy}
              onClick={handleExportAudio}
              className="print-btn bg-[#7E22CE] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Scissors className="w-4 h-4" />
              <span>{audioBusy ? 'Extracting…' : `Extract & Export .${audioOutputFmt.toUpperCase()}`}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
