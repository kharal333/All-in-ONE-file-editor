import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  Camera,
  Scissors,
  Sliders,
  Download,
  FolderArchive,
  Lock,
  Unlock,
  Sparkles,
} from 'lucide-react';
import type { ImageSubTab, StudioFile } from '../../types/studio';
import { formatBytes } from '../../utils/fileAnalysis';
import { replaceExtension, triggerDownload } from '../../utils/download';
import {
  compositeCutoutBackdrop,
  convertHeicFile,
  loadAnyImageToElement,
  runLocalBackgroundRemoval,
  transformAndExportImage,
  type TargetImageFormat,
} from '../../utils/imageEngine';

interface ImageWorkspaceProps {
  activeTab: ImageSubTab;
  onTabChange: (tab: ImageSubTab) => void;
  studioFiles: StudioFile[];
  onNotify: (kind: 'success' | 'info' | 'error', title: string, detail?: string) => void;
}

const BACKDROPS = [
  { id: 'transparent', label: 'Transparent', type: 'transparent' as const, color1: 'transparent', color2: '' },
  { id: 'alabaster', label: 'Warm Paper', type: 'solid' as const, color1: '#FAF8F5', color2: '' },
  { id: 'white', label: 'Studio White', type: 'solid' as const, color1: '#FFFFFF', color2: '' },
  { id: 'charcoal', label: 'Charcoal Ink', type: 'solid' as const, color1: '#1C1917', color2: '' },
  { id: 'terracotta', label: 'Terracotta', type: 'solid' as const, color1: '#EA580C', color2: '' },
  { id: 'sage', label: 'Botanical Sage', type: 'solid' as const, color1: '#15803D', color2: '' },
  { id: 'grad-warm', label: 'Warm Studio Gradient', type: 'gradient' as const, color1: '#FDE68A', color2: '#EA580C' },
  { id: 'grad-cobalt', label: 'Blueprint Gradient', type: 'gradient' as const, color1: '#DBEAFE', color2: '#1D4ED8' },
];

export const ImageWorkspace: React.FC<ImageWorkspaceProps> = ({
  activeTab,
  onTabChange,
  studioFiles,
  onNotify,
}) => {
  const heicFiles = studioFiles.filter(
    (f) => f.extension === 'heic' || f.extension === 'heif' || f.mimeType.includes('heic'),
  );
  const allImageFiles = studioFiles.filter(
    (f) =>
      ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'ico', 'svg', 'gif', 'heic', 'heif'].includes(f.extension) ||
      f.mimeType.startsWith('image/'),
  );

  // HEIC state
  const [heicTargetFmt, setHeicTargetFmt] = useState<'jpeg' | 'png' | 'webp'>('jpeg');
  const [heicQuality, setHeicQuality] = useState(0.9);
  const [heicBusy, setHeicBusy] = useState(false);
  const [heicPreviews, setHeicPreviews] = useState<
    Array<{ id: string; name: string; previewUrl: string; blob: Blob; width: number; height: number; origSize: number }>
  >([]);

  // AI Background removal state
  const [selectedBgFileId, setSelectedBgFileId] = useState<string>('');
  const [bgOrigUrl, setBgOrigUrl] = useState<string>('');
  const [bgCutoutBlob, setBgCutoutBlob] = useState<Blob | null>(null);
  const [bgCutoutUrl, setBgCutoutUrl] = useState<string>('');
  const [bgBackdropId, setBgBackdropId] = useState<string>('transparent');
  const [bgBusy, setBgBusy] = useState(false);
  const [bgStatus, setBgStatus] = useState<string>('');
  const [bgProgress, setBgProgress] = useState(0);

  // Converter & Resizer state
  const [selectedConvFileId, setSelectedConvFileId] = useState<string>('');
  const [convOrigUrl, setConvOrigUrl] = useState<string>('');
  const [origDims, setOrigDims] = useState({ width: 800, height: 600 });
  const [targetFormat, setTargetFormat] = useState<TargetImageFormat>('webp');
  const [targetWidth, setTargetWidth] = useState(800);
  const [targetHeight, setTargetHeight] = useState(600);
  const [aspectLocked, setAspectLocked] = useState(true);
  const [convQuality, setConvQuality] = useState(0.88);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [grayscale, setGrayscale] = useState(false);
  const [convBusy, setConvBusy] = useState(false);

  const activeBgFile = allImageFiles.find((f) => f.id === selectedBgFileId) || allImageFiles[0] || null;
  const activeConvFile = allImageFiles.find((f) => f.id === selectedConvFileId) || allImageFiles[0] || null;

  useEffect(() => {
    if (!activeBgFile) {
      setBgOrigUrl('');
      return;
    }
    let url = '';
    (async () => {
      try {
        const loaded = await loadAnyImageToElement(activeBgFile.file);
        url = loaded.objectUrl;
        setBgOrigUrl(url);
        setBgCutoutBlob(null);
        setBgCutoutUrl('');
      } catch {
        setBgOrigUrl('');
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [activeBgFile?.id]);

  useEffect(() => {
    if (!activeConvFile) {
      setConvOrigUrl('');
      return;
    }
    let url = '';
    (async () => {
      try {
        const loaded = await loadAnyImageToElement(activeConvFile.file);
        url = loaded.objectUrl;
        setConvOrigUrl(url);
        const w = loaded.img.naturalWidth || 800;
        const h = loaded.img.naturalHeight || 600;
        setOrigDims({ width: w, height: h });
        setTargetWidth(w);
        setTargetHeight(h);
      } catch {
        setConvOrigUrl('');
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [activeConvFile?.id]);

  const handleDecodeHeicBatch = async () => {
    if (heicFiles.length === 0) return;
    setHeicBusy(true);
    try {
      const results: typeof heicPreviews = [];
      for (const sf of heicFiles) {
        const res = await convertHeicFile(sf.file, heicTargetFmt, heicQuality);
        results.push({
          id: sf.id,
          name: sf.name,
          previewUrl: res.previewUrl,
          blob: res.blob,
          width: res.width,
          height: res.height,
          origSize: sf.size,
        });
      }
      setHeicPreviews(results);
      onNotify('success', 'HEIC Decoded', `Converted ${results.length} HEIC file(s) to ${heicTargetFmt.toUpperCase()}.`);
    } catch (err) {
      onNotify('error', 'HEIC Decode Failed', err instanceof Error ? err.message : 'Unable to decode HEIC');
    } finally {
      setHeicBusy(false);
    }
  };

  const handleDownloadHeicZip = async () => {
    if (heicPreviews.length === 0) return;
    const zip = new JSZip();
    const ext = heicTargetFmt === 'jpeg' ? 'jpg' : heicTargetFmt;
    heicPreviews.forEach((item) => {
      zip.file(replaceExtension(item.name, ext), item.blob);
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(zipBlob, `HEIC_Converted_${ext.toUpperCase()}.zip`);
  };

  const handleRunBgRemoval = async () => {
    if (!activeBgFile) return;
    setBgBusy(true);
    setBgProgress(5);
    setBgStatus('Initializing local WebAssembly model…');
    try {
      const res = await runLocalBackgroundRemoval(activeBgFile.file, (label, pct) => {
        setBgStatus(label);
        setBgProgress(pct);
      });
      setBgCutoutBlob(res.transparentBlob);
      const url = URL.createObjectURL(res.transparentBlob);
      setBgCutoutUrl(url);
      onNotify('success', 'Background Removed Locally', `Cutout ready (${res.width} × ${res.height} px).`);
    } catch (err) {
      onNotify('error', 'Background Removal Error', err instanceof Error ? err.message : 'WASM cutout failed');
    } finally {
      setBgBusy(false);
    }
  };

  const handleDownloadCutout = async () => {
    if (!bgCutoutBlob || !activeBgFile) return;
    const backdrop = BACKDROPS.find((b) => b.id === bgBackdropId) || BACKDROPS[0];
    const finalBlob = await compositeCutoutBackdrop(bgCutoutBlob, backdrop);
    triggerDownload(finalBlob, replaceExtension(activeBgFile.name, 'cutout.png'));
  };

  const handleWidthChange = (val: number) => {
    const clean = Math.max(1, Math.min(8000, val || 1));
    setTargetWidth(clean);
    if (aspectLocked && origDims.width > 0) {
      setTargetHeight(Math.max(1, Math.round((clean * origDims.height) / origDims.width)));
    }
  };

  const handleHeightChange = (val: number) => {
    const clean = Math.max(1, Math.min(8000, val || 1));
    setTargetHeight(clean);
    if (aspectLocked && origDims.height > 0) {
      setTargetWidth(Math.max(1, Math.round((clean * origDims.width) / origDims.height)));
    }
  };

  const handleExportSingleImage = async () => {
    if (!activeConvFile) return;
    setConvBusy(true);
    try {
      const res = await transformAndExportImage(activeConvFile.file, {
        format: targetFormat,
        quality: convQuality,
        width: targetWidth,
        height: targetHeight,
        brightness,
        contrast,
        grayscale,
      });
      const outName = replaceExtension(activeConvFile.name, res.actualFormat === 'jpeg' ? 'jpg' : res.actualFormat);
      triggerDownload(res.blob, outName);
      onNotify(
        'success',
        'Image Exported',
        `${outName} (${res.width}×${res.height} · ${formatBytes(res.blob.size)})`,
      );
    } catch (err) {
      onNotify('error', 'Image Conversion Failed', err instanceof Error ? err.message : 'Unable to export image');
    } finally {
      setConvBusy(false);
    }
  };

  const handleBatchConvertAllImages = async () => {
    if (allImageFiles.length === 0) return;
    setConvBusy(true);
    try {
      const zip = new JSZip();
      for (const sf of allImageFiles) {
        const res = await transformAndExportImage(sf.file, {
          format: targetFormat,
          quality: convQuality,
          width: targetWidth,
          height: targetHeight,
          brightness,
          contrast,
          grayscale,
        });
        const ext = res.actualFormat === 'jpeg' ? 'jpg' : res.actualFormat;
        zip.file(replaceExtension(sf.name, ext), res.blob);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(zipBlob, `Kaghaz_Images_${targetFormat.toUpperCase()}.zip`);
      onNotify('success', 'Batch Image ZIP Ready', `Converted ${allImageFiles.length} image(s).`);
    } catch (err) {
      onNotify('error', 'Batch Failed', err instanceof Error ? err.message : 'Unable to batch convert');
    } finally {
      setConvBusy(false);
    }
  };

  const activeBackdrop = BACKDROPS.find((b) => b.id === bgBackdropId) || BACKDROPS[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DCD5] pb-4">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Image studio tools">
          {(
            [
              { id: 'heic', label: 'HEIC / HEIF Viewer & Converter', icon: Camera },
              { id: 'bg-remove', label: 'AI Background Remover', icon: Scissors },
              { id: 'converter', label: 'Universal Image Converter & Resizer', icon: Sliders },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(t.id)}
                className={`px-3.5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#EA580C] text-white border-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                    : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {allImageFiles.length > 0 && activeTab !== 'heic' && (
          <div className="flex items-center gap-2">
            <label htmlFor="active-img-select" className="text-xs font-semibold text-[#57534E]">
              Active Image:
            </label>
            <select
              id="active-img-select"
              value={
                activeTab === 'bg-remove' ? activeBgFile?.id || '' : activeConvFile?.id || ''
              }
              onChange={(e) => {
                if (activeTab === 'bg-remove') setSelectedBgFileId(e.target.value);
                else setSelectedConvFileId(e.target.value);
              }}
              className="bg-[#FFFFFF] border border-[#1C1917] px-2.5 py-1.5 text-xs font-medium max-w-[240px]"
            >
              {allImageFiles.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({formatBytes(f.size)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: HEIC VIEWER & CONVERTER */}
      {activeTab === 'heic' && (
        <div className="space-y-6">
          <div className="print-card p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                  Apple HEIC / HEIF Native Viewer &amp; Batch Converter
                </h2>
                <p className="text-sm text-[#57534E] mt-1">
                  Decode iPhone `.heic` &amp; `.heif` photos directly in-browser, inspect resolution &amp; size, and export cleanly to JPG, PNG, or WEBP.
                </p>
              </div>
              <span className="font-mono-tech text-xs bg-[#F3EFEA] border border-[#E2DCD5] px-3 py-1.5">
                {heicFiles.length} HEIC file(s) loaded
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
              <div>
                <label htmlFor="heic-fmt" className="block text-xs font-semibold mb-1">
                  Output Format
                </label>
                <select
                  id="heic-fmt"
                  value={heicTargetFmt}
                  onChange={(e) => setHeicTargetFmt(e.target.value as 'jpeg' | 'png' | 'webp')}
                  className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
                >
                  <option value="jpeg">JPG (.jpg)</option>
                  <option value="png">PNG (.png)</option>
                  <option value="webp">WEBP (.webp)</option>
                </select>
              </div>
              <div>
                <label htmlFor="heic-q" className="block text-xs font-semibold mb-1">
                  Quality: <span className="font-mono-tech">{Math.round(heicQuality * 100)}%</span>
                </label>
                <input
                  id="heic-q"
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={heicQuality}
                  onChange={(e) => setHeicQuality(Number(e.target.value))}
                  className="w-full accent-[#EA580C]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={heicFiles.length === 0 || heicBusy}
                onClick={handleDecodeHeicBatch}
                className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
              >
                {heicBusy ? 'Decoding HEIC…' : 'Preview & Convert HEIC'}
              </button>
              {heicPreviews.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadHeicZip}
                  className="print-btn bg-[#15803D] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4" />
                  <span>Download All as .ZIP</span>
                </button>
              )}
            </div>
          </div>

          {heicFiles.length === 0 ? (
            <div className="print-card-subtle p-10 text-center text-sm text-[#57534E]">
              Drop one or more iPhone <code className="font-mono-tech">.heic</code> or <code className="font-mono-tech">.heif</code> photos into the dropzone above to decode and convert them locally.
            </div>
          ) : (
            heicPreviews.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {heicPreviews.map((item) => (
                  <div key={item.id} className="print-card p-4 space-y-3">
                    <div className="bg-[#FAF8F5] border border-[#E2DCD5] h-52 flex items-center justify-center overflow-hidden">
                      <img src={item.previewUrl} alt={item.name} className="max-h-full max-w-full object-contain" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold truncate">{item.name}</p>
                      <p className="font-mono-tech text-xs text-[#57534E] tabular-nums">
                        {item.width} × {item.height} px · {formatBytes(item.origSize)} → {formatBytes(item.blob.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          item.blob,
                          replaceExtension(item.name, heicTargetFmt === 'jpeg' ? 'jpg' : heicTargetFmt),
                        )
                      }
                      className="print-btn bg-[#FFFFFF] text-[#1C1917] w-full py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .{heicTargetFmt === 'jpeg' ? 'jpg' : heicTargetFmt}</span>
                    </button>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      )}

      {/* TAB 2: AI BACKGROUND REMOVER */}
      {activeTab === 'bg-remove' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 print-card p-6 space-y-5">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                Local AI Background Remover
              </h2>
              <p className="text-sm text-[#57534E] mt-1">
                WebAssembly subject segmentation runs 100% inside your browser. Swap to transparent PNG or studio backdrops.
              </p>
            </div>

            <button
              type="button"
              disabled={!activeBgFile || bgBusy}
              onClick={handleRunBgRemoval}
              className="print-btn bg-[#15803D] text-white w-full py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{bgBusy ? 'Segmenting Subject…' : 'Remove Background Locally'}</span>
            </button>

            {bgBusy && (
              <div className="space-y-1.5">
                <div className="text-xs text-[#57534E]">{bgStatus}</div>
                <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-3">
                  <div className="bg-[#15803D] h-full transition-all" style={{ width: `${bgProgress}%` }} />
                </div>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-[#E2DCD5]">
              <div className="text-xs font-semibold text-[#1C1917]">Studio Backdrop</div>
              <div className="grid grid-cols-2 gap-2">
                {BACKDROPS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBgBackdropId(b.id)}
                    className={`px-2.5 py-2 text-xs font-medium border text-left flex items-center gap-2 cursor-pointer ${
                      bgBackdropId === b.id ? 'border-[#1C1917] bg-[#F3EFEA] font-semibold' : 'border-[#E2DCD5]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 border border-[#1C1917] shrink-0 ${b.type === 'transparent' ? 'checkerboard-bg' : ''}`}
                      style={
                        b.type === 'solid'
                          ? { backgroundColor: b.color1 }
                          : b.type === 'gradient'
                            ? { background: `linear-gradient(135deg, ${b.color1}, ${b.color2})` }
                            : undefined
                      }
                    />
                    <span className="truncate">{b.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {bgCutoutBlob && (
              <button
                type="button"
                onClick={handleDownloadCutout}
                className="print-btn bg-[#EA580C] text-white w-full py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download High-Res PNG</span>
              </button>
            )}
          </div>

          <div className="lg:col-span-8 print-card p-6">
            {!activeBgFile ? (
              <div className="h-80 flex flex-col items-center justify-center text-center text-sm text-[#57534E]">
                Drop an image above or click &ldquo;Load Sample Image&rdquo; to test local AI background removal.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#57534E]">Original</div>
                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] h-80 flex items-center justify-center p-3 overflow-hidden">
                    {bgOrigUrl && (
                      <img src={bgOrigUrl} alt="Original upload" className="max-h-full max-w-full object-contain" />
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#15803D]">Cutout Preview</div>
                  <div
                    className={`border border-[#1C1917] h-80 flex items-center justify-center p-3 overflow-hidden ${
                      activeBackdrop.type === 'transparent' ? 'checkerboard-bg' : ''
                    }`}
                    style={
                      activeBackdrop.type === 'solid'
                        ? { backgroundColor: activeBackdrop.color1 }
                        : activeBackdrop.type === 'gradient'
                          ? { background: `linear-gradient(135deg, ${activeBackdrop.color1}, ${activeBackdrop.color2})` }
                          : undefined
                    }
                  >
                    {bgCutoutUrl ? (
                      <img src={bgCutoutUrl} alt="Background removed cutout" className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-xs text-[#57534E] bg-[#FFFFFF]/90 px-3 py-1.5 border border-[#E2DCD5]">
                        Click &ldquo;Remove Background Locally&rdquo; to preview cutout
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: UNIVERSAL IMAGE CONVERTER & RESIZER */}
      {activeTab === 'converter' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 print-card p-6 space-y-5">
            <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
              Image Format Converter &amp; Resizer
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="conv-fmt" className="block text-xs font-semibold mb-1">
                  Target Format
                </label>
                <select
                  id="conv-fmt"
                  value={targetFormat}
                  onChange={(e) => setTargetFormat(e.target.value as TargetImageFormat)}
                  className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
                >
                  <option value="webp">WEBP (.webp)</option>
                  <option value="png">PNG (.png)</option>
                  <option value="jpeg">JPG (.jpg)</option>
                  <option value="avif">AVIF (.avif)</option>
                  <option value="bmp">BMP (.bmp)</option>
                  <option value="ico">Favicon (.ico)</option>
                </select>
              </div>
              <div>
                <label htmlFor="conv-quality" className="block text-xs font-semibold mb-1">
                  Quality: <span className="font-mono-tech">{Math.round(convQuality * 100)}%</span>
                </label>
                <input
                  id="conv-quality"
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={convQuality}
                  onChange={(e) => setConvQuality(Number(e.target.value))}
                  className="w-full accent-[#EA580C] mt-2"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1C1917]">Dimensions (px)</span>
                <button
                  type="button"
                  onClick={() => setAspectLocked((v) => !v)}
                  className="text-xs font-medium text-[#57534E] hover:text-[#1C1917] inline-flex items-center gap-1 cursor-pointer"
                >
                  {aspectLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{aspectLocked ? 'Aspect Locked' : 'Unlocked'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="resize-w" className="block text-[11px] text-[#57534E] mb-1">
                    Width
                  </label>
                  <input
                    id="resize-w"
                    type="number"
                    min={1}
                    max={8000}
                    value={targetWidth}
                    onChange={(e) => handleWidthChange(Number(e.target.value))}
                    className="w-full font-mono-tech bg-[#FAF8F5] border border-[#1C1917] px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="resize-h" className="block text-[11px] text-[#57534E] mb-1">
                    Height
                  </label>
                  <input
                    id="resize-h"
                    type="number"
                    min={1}
                    max={8000}
                    value={targetHeight}
                    onChange={(e) => handleHeightChange(Number(e.target.value))}
                    className="w-full font-mono-tech bg-[#FAF8F5] border border-[#1C1917] px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#E2DCD5]">
              <div>
                <label htmlFor="flt-bright" className="block text-xs font-semibold mb-1">
                  Brightness: <span className="font-mono-tech">{brightness}%</span>
                </label>
                <input
                  id="flt-bright"
                  type="range"
                  min={50}
                  max={150}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-[#EA580C]"
                />
              </div>
              <div>
                <label htmlFor="flt-contrast" className="block text-xs font-semibold mb-1">
                  Contrast: <span className="font-mono-tech">{contrast}%</span>
                </label>
                <input
                  id="flt-contrast"
                  type="range"
                  min={50}
                  max={150}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-[#EA580C]"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => setGrayscale(e.target.checked)}
                  className="accent-[#1C1917]"
                />
                <span>Printmaker Monochrome (Grayscale)</span>
              </label>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={!activeConvFile || convBusy}
                onClick={handleExportSingleImage}
                className="print-btn bg-[#EA580C] text-white px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{convBusy ? 'Encoding…' : `Export .${targetFormat === 'jpeg' ? 'jpg' : targetFormat}`}</span>
              </button>
              {allImageFiles.length > 1 && (
                <button
                  type="button"
                  disabled={convBusy}
                  onClick={handleBatchConvertAllImages}
                  className="print-btn bg-[#1C1917] text-white px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4" />
                  <span>Batch All ({allImageFiles.length}) to .ZIP</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 print-card p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-[#57534E] mb-3">
              <span>Live Filter Preview</span>
              {activeConvFile && (
                <span className="font-mono-tech tabular-nums">
                  {origDims.width}×{origDims.height} → {targetWidth}×{targetHeight} px
                </span>
              )}
            </div>

            <div className="checkerboard-bg border border-[#E2DCD5] h-96 flex items-center justify-center p-4 overflow-hidden">
              {convOrigUrl ? (
                <img
                  src={convOrigUrl}
                  alt={activeConvFile?.name || 'Image preview'}
                  style={{
                    filter: `brightness(${brightness}%) contrast(${contrast}%) ${grayscale ? 'grayscale(100%)' : ''}`,
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-sm text-[#57534E] bg-[#FFFFFF] px-4 py-2 border border-[#E2DCD5]">
                  Load an image or click &ldquo;Load Sample Image&rdquo; above to preview and resize.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
