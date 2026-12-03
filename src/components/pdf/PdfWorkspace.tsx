import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RotateCw,
  RotateCcw,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Download,
  FilePlus,
  Scissors,
  Minimize2,
  FileOutput,
  Stamp,
  FolderArchive,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { PdfSubTab, StudioFile } from '../../types/studio';
import { formatBytes } from '../../utils/fileAnalysis';
import { replaceExtension, triggerDownload } from '../../utils/download';
import {
  buildOrganizedPdf,
  burstPdfToZip,
  compressPdfSmart,
  convertDocxToPdf,
  convertImagesToPdf,
  convertPdfToDocx,
  convertSpreadsheetToPdfAndData,
  exportJsonToXlsx,
  exportPdfToImagesZip,
  extractPdfPagesText,
  loadPdfThumbnails,
  splitPdfRanges,
  type CompressionDpiPreset,
  type ImageToPdfPageSize,
  type PdfThumbnailPage,
  type SpreadsheetParsedResult,
} from '../../utils/pdfEngine';

interface PdfWorkspaceProps {
  activeTab: PdfSubTab;
  onTabChange: (tab: PdfSubTab) => void;
  studioFiles: StudioFile[];
  onNotify: (kind: 'success' | 'info' | 'error', title: string, detail?: string) => void;
}

type ConverterMode = 'pdf-docx' | 'pdf-text' | 'pdf-images' | 'docx-pdf' | 'sheet-pdf' | 'images-pdf';

export const PdfWorkspace: React.FC<PdfWorkspaceProps> = ({
  activeTab,
  onTabChange,
  studioFiles,
  onNotify,
}) => {
  // Shared PDF source registry for Organizer/Merger
  const [pdfSources, setPdfSources] = useState<Map<string, Uint8Array>>(new Map());
  const [pages, setPages] = useState<PdfThumbnailPage[]>([]);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const loadedFileIdsRef = useRef<Set<string>>(new Set());

  // Watermark controls
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL · ARCHIVAL COPY');
  const [watermarkPos, setWatermarkPos] = useState<'diagonal' | 'footer'>('diagonal');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.28);

  // Splitter state
  const [selectedPdfId, setSelectedPdfId] = useState<string>('');
  const [splitRangeText, setSplitRangeText] = useState('1-2');
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitProgress, setSplitProgress] = useState(0);

  // Compressor state
  const [dpiPreset, setDpiPreset] = useState<CompressionDpiPreset>('ebook');
  const [jpegQuality, setJpegQuality] = useState(0.68);
  const [compressBusy, setCompressBusy] = useState(false);
  const [compressProgress, setCompressProgress] = useState(0);
  const [compressedResult, setCompressedResult] = useState<{
    blob: Blob;
    originalSize: number;
    compressedSize: number;
    filename: string;
  } | null>(null);

  // Converters state
  const [converterMode, setConverterMode] = useState<ConverterMode>('pdf-docx');
  const [convertBusy, setConvertBusy] = useState(false);
  const [convertProgress, setConvertProgress] = useState(0);
  const [extractedTextPreview, setExtractedTextPreview] = useState<string>('');
  const [textExportFormat, setTextExportFormat] = useState<'txt' | 'md' | 'json'>('md');
  const [pdfImageFormat, setPdfImageFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [pdfImageScale, setPdfImageScale] = useState(2);
  const [docxPreviewHtml, setDocxPreviewHtml] = useState<string>('');
  const [docxPdfBlob, setDocxPdfBlob] = useState<Blob | null>(null);
  const [sheetResult, setSheetResult] = useState<SpreadsheetParsedResult | null>(null);
  const [imgPageSize, setImgPageSize] = useState<ImageToPdfPageSize>('a4');
  const [imgMarginPt, setImgMarginPt] = useState(28);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);

  const pdfFiles = useMemo(
    () => studioFiles.filter((f) => f.extension === 'pdf' || f.mimeType === 'application/pdf'),
    [studioFiles],
  );
  const docxFiles = useMemo(() => studioFiles.filter((f) => f.extension === 'docx'), [studioFiles]);
  const sheetFiles = useMemo(
    () => studioFiles.filter((f) => ['xlsx', 'xls', 'csv'].includes(f.extension)),
    [studioFiles],
  );
  const imageFiles = useMemo(
    () =>
      studioFiles.filter(
        (f) =>
          ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'bmp', 'svg'].includes(f.extension) ||
          f.mimeType.startsWith('image/'),
      ),
    [studioFiles],
  );

  const activePdfFile = pdfFiles.find((f) => f.id === selectedPdfId) || pdfFiles[0] || null;
  const activeDocxFile = docxFiles[0] || null;
  const activeSheetFile = sheetFiles[0] || null;

  // Auto-load newly added PDFs into visual thumbnail organizer
  useEffect(() => {
    const newPdfs = pdfFiles.filter((f) => !loadedFileIdsRef.current.has(f.id));
    if (newPdfs.length === 0) return;

    let cancelled = false;
    (async () => {
      setLoadingPdf(true);
      try {
        for (const sf of newPdfs) {
          loadedFileIdsRef.current.add(sf.id);
          const { pages: loadedPages, bytes } = await loadPdfThumbnails(sf.file, sf.id);
          if (cancelled) return;
          setPdfSources((prev) => {
            const next = new Map(prev);
            next.set(sf.id, bytes);
            return next;
          });
          setPages((prev) => [...prev, ...loadedPages]);
          setSelectedPdfId((curr) => curr || sf.id);
        }
      } catch (err) {
        onNotify('error', 'PDF Render Failed', err instanceof Error ? err.message : 'Unable to parse PDF');
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfFiles, onNotify]);

  // Auto-switch converter mode when latest studio file is an Office or Spreadsheet document
  const latestStudioFileId = studioFiles[0]?.id;
  const latestStudioFileExt = studioFiles[0]?.extension;
  useEffect(() => {
    if (!latestStudioFileId) return;
    if (latestStudioFileExt === 'docx') setConverterMode('docx-pdf');
    else if (latestStudioFileExt && ['xlsx', 'xls', 'csv'].includes(latestStudioFileExt)) {
      setConverterMode('sheet-pdf');
    }
  }, [latestStudioFileId, latestStudioFileExt]);

  useEffect(() => {
    setSelectedImageIds(imageFiles.map((f) => f.id));
  }, [imageFiles.length]);

  const handleAppendMergePdfs = async (files: File[]) => {
    setLoadingPdf(true);
    try {
      for (const file of files) {
        const id = `merge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const { pages: newPages, bytes } = await loadPdfThumbnails(file, id);
        setPdfSources((prev) => {
          const next = new Map(prev);
          next.set(id, bytes);
          return next;
        });
        setPages((prev) => [...prev, ...newPages]);
      }
      onNotify('success', 'PDF Pages Appended', `Added pages from ${files.length} file(s) to the canvas.`);
    } catch (err) {
      onNotify('error', 'Failed to append PDF', err instanceof Error ? err.message : 'Invalid PDF');
    } finally {
      setLoadingPdf(false);
    }
  };

  const rotatePage = (pageId: string, delta: number) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p)),
    );
  };

  const deletePage = (pageId: string) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  };

  const movePage = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= pages.length || fromIndex === toIndex) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleExportOrganizedPdf = async () => {
    if (pages.length === 0) {
      onNotify('error', 'No Pages Selected', 'Load a PDF first to export.');
      return;
    }
    setLoadingPdf(true);
    try {
      const outBytes = await buildOrganizedPdf(
        pdfSources,
        pages,
        watermarkEnabled
          ? { text: watermarkText, opacity: watermarkOpacity, fontSize: 36, position: watermarkPos }
          : undefined,
      );
      const blob = new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const filename = activePdfFile ? replaceExtension(activePdfFile.name, 'edited.pdf') : 'Kaghaz_Organized.pdf';
      triggerDownload(blob, filename);
      onNotify('success', 'Exported Organized PDF', `${pages.length} page(s) compiled cleanly.`);
    } catch (err) {
      onNotify('error', 'Export Failed', err instanceof Error ? err.message : 'Could not build PDF');
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleSplitRanges = async () => {
    if (!activePdfFile) return;
    setSplitBusy(true);
    try {
      const res = await splitPdfRanges(activePdfFile.file, splitRangeText);
      triggerDownload(res.blob, res.filename);
      onNotify('success', 'Extracted Page Range', `Saved ${res.extractedPages.length} page(s) as ${res.filename}`);
    } catch (err) {
      onNotify('error', 'Range Error', err instanceof Error ? err.message : 'Invalid page range');
    } finally {
      setSplitBusy(false);
    }
  };

  const handleBurstZip = async () => {
    if (!activePdfFile) return;
    setSplitBusy(true);
    setSplitProgress(0);
    try {
      const res = await burstPdfToZip(activePdfFile.file, setSplitProgress);
      triggerDownload(res.blob, res.filename);
      onNotify('success', 'Split All Pages to ZIP', `Bundled ${res.pageCount} individual PDFs.`);
    } catch (err) {
      onNotify('error', 'Split Failed', err instanceof Error ? err.message : 'Could not split PDF');
    } finally {
      setSplitBusy(false);
    }
  };

  const handleCompressPdf = async () => {
    if (!activePdfFile) return;
    setCompressBusy(true);
    setCompressProgress(0);
    try {
      const res = await compressPdfSmart(activePdfFile.file, dpiPreset, jpegQuality, setCompressProgress);
      const outName = replaceExtension(activePdfFile.name, 'compressed.pdf');
      setCompressedResult({ ...res, filename: outName });
      onNotify(
        'success',
        'Compression Complete',
        `${formatBytes(res.originalSize)} → ${formatBytes(res.compressedSize)}`,
      );
    } catch (err) {
      onNotify('error', 'Compression Failed', err instanceof Error ? err.message : 'Error compressing PDF');
    } finally {
      setCompressBusy(false);
    }
  };

  const handleRunConverter = async () => {
    setConvertBusy(true);
    setConvertProgress(0);
    try {
      if (converterMode === 'pdf-docx') {
        if (!activePdfFile) throw new Error('Load a PDF file first.');
        const blob = await convertPdfToDocx(activePdfFile.file);
        const outName = replaceExtension(activePdfFile.name, 'docx');
        triggerDownload(blob, outName);
        onNotify('success', 'Exported Word (.docx)', `Saved ${outName}`);
      } else if (converterMode === 'pdf-text') {
        if (!activePdfFile) throw new Error('Load a PDF file first.');
        const extracted = await extractPdfPagesText(activePdfFile.file);
        let output = '';
        if (textExportFormat === 'json') {
          output = JSON.stringify({ file: activePdfFile.name, pages: extracted }, null, 2);
        } else if (textExportFormat === 'md') {
          output = extracted.map((p) => `## Page ${p.page}\n\n${p.text || '_No text_'}`).join('\n\n---\n\n');
        } else {
          output = extracted.map((p) => `=== Page ${p.page} ===\n${p.text}`).join('\n\n');
        }
        setExtractedTextPreview(output);
        onNotify('success', 'Extracted Text Ready', `Parsed ${extracted.length} page(s).`);
      } else if (converterMode === 'pdf-images') {
        if (!activePdfFile) throw new Error('Load a PDF file first.');
        const res = await exportPdfToImagesZip(activePdfFile.file, pdfImageFormat, pdfImageScale, setConvertProgress);
        triggerDownload(res.blob, res.filename);
        onNotify('success', 'Exported Page Images', `${res.pageCount} pages zipped as ${pdfImageFormat.toUpperCase()}.`);
      } else if (converterMode === 'docx-pdf') {
        if (!activeDocxFile) throw new Error('Drop or load a .docx file first.');
        const res = await convertDocxToPdf(activeDocxFile.file);
        setDocxPreviewHtml(res.htmlPreview);
        setDocxPdfBlob(res.blob);
        onNotify('success', 'DOCX Rendered to PDF', 'Preview ready below — click Download PDF.');
      } else if (converterMode === 'sheet-pdf') {
        if (!activeSheetFile) throw new Error('Drop or load an .xlsx, .xls, or .csv file first.');
        const res = await convertSpreadsheetToPdfAndData(activeSheetFile.file);
        setSheetResult(res);
        onNotify('success', 'Spreadsheet Parsed', `${res.rows.length} rows ready for PDF, JSON, CSV, or XLSX export.`);
      } else if (converterMode === 'images-pdf') {
        const chosen = imageFiles.filter((f) => selectedImageIds.includes(f.id)).map((f) => f.file);
        if (chosen.length === 0) throw new Error('Select or drop at least one image (JPG, PNG, WEBP, HEIC).');
        const blob = await convertImagesToPdf(chosen, imgPageSize, imgMarginPt);
        triggerDownload(blob, 'Kaghaz_Images_Booklet.pdf');
        onNotify('success', 'Compiled Images to PDF', `Merged ${chosen.length} image(s) into PDF.`);
      }
    } catch (err) {
      onNotify('error', 'Conversion Error', err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setConvertBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Workspace Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DCD5] pb-4">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="PDF tools">
          {(
            [
              { id: 'organizer', label: 'Visual Organizer & Merger', icon: Stamp },
              { id: 'splitter', label: 'Splitter & Extractor', icon: Scissors },
              { id: 'compressor', label: 'Smart Compressor', icon: Minimize2 },
              { id: 'converters', label: 'PDF / Office / Image Converters', icon: FileOutput },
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
                    ? 'bg-[#1D4ED8] text-white border-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                    : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {pdfFiles.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="active-pdf-select" className="text-xs font-semibold text-[#57534E] whitespace-nowrap">
              Active PDF:
            </label>
            <select
              id="active-pdf-select"
              value={activePdfFile?.id || ''}
              onChange={(e) => setSelectedPdfId(e.target.value)}
              className="bg-[#FFFFFF] border border-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-[#1C1917] max-w-[240px]"
            >
              {pdfFiles.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({formatBytes(f.size)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: VISUAL ORGANIZER & MERGER */}
      {activeTab === 'organizer' && (
        <div className="space-y-6">
          <div className="print-card p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="print-btn bg-[#FFFFFF] text-[#1C1917] px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer">
                <FilePlus className="w-4 h-4 text-[#1D4ED8]" />
                <span>Append PDF to Merge</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) handleAppendMergePdfs(list);
                    e.currentTarget.value = '';
                  }}
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1C1917] cursor-pointer px-3 py-2 bg-[#F3EFEA] border border-[#E2DCD5]">
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={(e) => setWatermarkEnabled(e.target.checked)}
                  className="accent-[#EA580C]"
                />
                <span>Add Stamp / Watermark</span>
              </label>

              {pages.length > 0 && (
                <span className="font-mono-tech text-xs text-[#57534E] tabular-nums">
                  {pages.length} page{pages.length === 1 ? '' : 's'} on press board
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={pages.length === 0 || loadingPdf}
              onClick={handleExportOrganizedPdf}
              className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{loadingPdf ? 'Rendering…' : 'Export Compiled PDF'}</span>
            </button>
          </div>

          {watermarkEnabled && (
            <div className="print-card-subtle bg-[#F3EFEA] p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="wm-text" className="block text-xs font-semibold text-[#1C1917] mb-1">
                  Watermark / Signature Text
                </label>
                <input
                  id="wm-text"
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#1C1917] px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="wm-pos" className="block text-xs font-semibold text-[#1C1917] mb-1">
                  Placement
                </label>
                <select
                  id="wm-pos"
                  value={watermarkPos}
                  onChange={(e) => setWatermarkPos(e.target.value as 'diagonal' | 'footer')}
                  className="w-full bg-[#FFFFFF] border border-[#1C1917] px-3 py-1.5 text-sm"
                >
                  <option value="diagonal">Diagonal Studio Stamp</option>
                  <option value="footer">Centered Footer Signature</option>
                </select>
              </div>
              <div>
                <label htmlFor="wm-opacity" className="block text-xs font-semibold text-[#1C1917] mb-1">
                  Ink Opacity: <span className="font-mono-tech">{Math.round(watermarkOpacity * 100)}%</span>
                </label>
                <input
                  id="wm-opacity"
                  type="range"
                  min={0.1}
                  max={0.85}
                  step={0.05}
                  value={watermarkOpacity}
                  onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                  className="w-full accent-[#EA580C]"
                />
              </div>
            </div>
          )}

          {pages.length === 0 ? (
            <div className="print-card-subtle p-12 text-center">
              <p className="font-editorial text-xl font-semibold text-[#1C1917] mb-2">
                No PDF pages loaded on the press table yet
              </p>
              <p className="text-sm text-[#57534E] max-w-md mx-auto">
                Drop one or more PDF files in the dropzone above, or click &ldquo;Load Sample PDF&rdquo; to reorder, rotate, delete, watermark, and merge pages visually.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {pages.map((page, index) => (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => setDraggedIdx(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedIdx !== null) {
                      movePage(draggedIdx, index);
                      setDraggedIdx(null);
                    }
                  }}
                  className="print-card p-3 flex flex-col justify-between gap-3 cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono-tech font-semibold text-[#1C1917] tabular-nums">
                      Page {index + 1}
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#57534E] truncate max-w-[110px]" title={page.sourceFileName}>
                      {page.sourcePageIndex + 1} · {page.rotation}°
                    </span>
                  </div>

                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] h-44 flex items-center justify-center overflow-hidden p-2">
                    <img
                      src={page.dataUrl}
                      alt={`Page ${index + 1} of ${page.sourceFileName}`}
                      style={{ transform: `rotate(${page.rotation}deg)` }}
                      className="max-h-full max-w-full object-contain transition-transform duration-150"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#E2DCD5]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move page ${index + 1} left`}
                        disabled={index === 0}
                        onClick={() => movePage(index, index - 1)}
                        className="p-1.5 border border-[#E2DCD5] hover:border-[#1C1917] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move page ${index + 1} right`}
                        disabled={index === pages.length - 1}
                        onClick={() => movePage(index, index + 1)}
                        className="p-1.5 border border-[#E2DCD5] hover:border-[#1C1917] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Rotate page ${index + 1} counter-clockwise`}
                        onClick={() => rotatePage(page.id, -90)}
                        className="p-1.5 border border-[#E2DCD5] hover:border-[#1C1917] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Rotate page ${index + 1} clockwise`}
                        onClick={() => rotatePage(page.id, 90)}
                        className="p-1.5 border border-[#E2DCD5] hover:border-[#1C1917] cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete page ${index + 1}`}
                        onClick={() => deletePage(page.id)}
                        className="p-1.5 border border-[#E2DCD5] text-[#DC2626] hover:border-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SPLITTER & PAGE EXTRACTOR */}
      {activeTab === 'splitter' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="print-card p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
              Extract Specific Page Ranges
            </h2>
            <p className="text-sm text-[#57534E]">
              Enter comma-separated pages or ranges such as <code className="font-mono-tech bg-[#F3EFEA] px-1.5 py-0.5">1-3, 5, 8-10</code> to build a clean extracted PDF.
            </p>
            <div>
              <label htmlFor="split-range-input" className="block text-xs font-semibold text-[#1C1917] mb-1.5">
                Page Range Expression
              </label>
              <input
                id="split-range-input"
                type="text"
                value={splitRangeText}
                onChange={(e) => setSplitRangeText(e.target.value)}
                placeholder="1-3, 5"
                className="w-full font-mono-tech bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={!activePdfFile || splitBusy}
              onClick={handleSplitRanges}
              className="print-btn bg-[#1D4ED8] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Scissors className="w-4 h-4" />
              <span>{splitBusy ? 'Extracting…' : 'Extract Range to PDF'}</span>
            </button>
          </div>

          <div className="print-card p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
              Burst All Pages into Individual PDFs (.ZIP)
            </h2>
            <p className="text-sm text-[#57534E]">
              Splits every single page of <span className="font-semibold text-[#1C1917]">{activePdfFile?.name || 'your PDF'}</span> into separate single-page PDFs bundled inside one `.zip` archive.
            </p>
            {splitBusy && splitProgress > 0 && (
              <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-3">
                <div className="bg-[#1D4ED8] h-full transition-all" style={{ width: `${splitProgress}%` }} />
              </div>
            )}
            <button
              type="button"
              disabled={!activePdfFile || splitBusy}
              onClick={handleBurstZip}
              className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderArchive className="w-4 h-4" />
              <span>{splitBusy ? `Bundling ${splitProgress}%…` : 'Split All Pages into .ZIP'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: SMART PDF COMPRESSOR */}
      {activeTab === 'compressor' && (
        <div className="print-card p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                Smart PDF Compressor (DPI &amp; JPEG Re-Sampler)
              </h2>
              <p className="text-sm text-[#57534E] mt-1">
                Rasterizes pages cleanly onto Canvas at your chosen DPI and rebuilds an optimized PDF to clear strict upload limits (e.g., &lt; 2MB).
              </p>
            </div>
            {activePdfFile && (
              <div className="font-mono-tech text-xs bg-[#F3EFEA] border border-[#E2DCD5] px-3 py-2 tabular-nums">
                Input: {activePdfFile.name} · {formatBytes(activePdfFile.size)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(
              [
                { id: 'screen', title: 'Screen · 72 DPI', desc: 'Smallest footprint for web portals & email' },
                { id: 'ebook', title: 'Ebook · 150 DPI', desc: 'Balanced clarity & aggressive size reduction' },
                { id: 'print', title: 'Print · 300 DPI', desc: 'Crisp archival density for high-res pages' },
              ] as const
            ).map((preset) => {
              const selected = dpiPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDpiPreset(preset.id)}
                  className={`p-4 text-left border cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#FAF8F5] border-[1.5px] border-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                      : 'bg-[#FFFFFF] border-[#E2DCD5] hover:border-[#1C1917]'
                  }`}
                >
                  <div className="text-sm font-semibold text-[#1C1917]">{preset.title}</div>
                  <div className="text-xs text-[#57534E] mt-1">{preset.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="max-w-md space-y-2">
            <label htmlFor="pdf-jpeg-quality" className="block text-xs font-semibold text-[#1C1917]">
              JPEG Compression Quality: <span className="font-mono-tech tabular-nums">{Math.round(jpegQuality * 100)}%</span>
            </label>
            <input
              id="pdf-jpeg-quality"
              type="range"
              min={0.25}
              max={0.95}
              step={0.05}
              value={jpegQuality}
              onChange={(e) => setJpegQuality(Number(e.target.value))}
              className="w-full accent-[#EA580C]"
            />
          </div>

          {compressBusy && (
            <div className="space-y-1.5">
              <div className="text-xs font-mono-tech text-[#57534E]">Compressing pages: {compressProgress}%</div>
              <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-3">
                <div className="bg-[#EA580C] h-full transition-all" style={{ width: `${compressProgress}%` }} />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={!activePdfFile || compressBusy}
              onClick={handleCompressPdf}
              className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
              <span>{compressBusy ? 'Compressing…' : 'Compress PDF Now'}</span>
            </button>

            {compressedResult && (
              <div className="flex flex-wrap items-center gap-4 bg-[#F3EFEA] border border-[#1C1917] px-4 py-2.5">
                <div className="text-xs space-y-0.5">
                  <div className="flex items-center gap-2 font-mono-tech tabular-nums">
                    <span className="text-[#57534E]">Before: {formatBytes(compressedResult.originalSize)}</span>
                    <span>→</span>
                    <span className="font-semibold text-[#15803D]">
                      After: {formatBytes(compressedResult.compressedSize)}
                    </span>
                    <span className="text-[#1C1917] font-semibold">
                      (
                      {Math.round(
                        ((compressedResult.originalSize - compressedResult.compressedSize) /
                          Math.max(1, compressedResult.originalSize)) *
                          100,
                      )}
                      % saved)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {compressedResult.compressedSize <= 2 * 1024 * 1024 ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                        <span className="text-[#15803D] font-medium">Passes &lt; 2 MB portal upload limit</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 text-[#EA580C]" />
                        <span className="text-[#EA580C] font-medium">Above 2 MB — try Screen 72 DPI or lower quality</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => triggerDownload(compressedResult.blob, compressedResult.filename)}
                  className="print-btn bg-[#15803D] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Compressed</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PDF <-> OFFICE & IMAGE CONVERTERS */}
      {activeTab === 'converters' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'pdf-docx', label: 'PDF → Word (.docx)' },
                { id: 'pdf-text', label: 'PDF → TXT / MD / JSON' },
                { id: 'pdf-images', label: 'PDF → PNG / JPG / WEBP (.zip)' },
                { id: 'docx-pdf', label: 'DOCX → PDF' },
                { id: 'sheet-pdf', label: 'XLSX / CSV → PDF & JSON' },
                { id: 'images-pdf', label: 'Images → PDF' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setConverterMode(m.id)}
                className={`px-3 py-2 text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
                  converterMode === m.id
                    ? 'bg-[#1C1917] text-white border-[#1C1917]'
                    : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="print-card p-6 space-y-5">
            {converterMode === 'pdf-docx' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">PDF to Editable Word (.docx)</h3>
                <p className="text-sm text-[#57534E]">
                  Extracts structured paragraphs from <span className="font-semibold text-[#1C1917]">{activePdfFile?.name || 'your loaded PDF'}</span> and compiles a real `.docx` file locally.
                </p>
                <button
                  type="button"
                  disabled={!activePdfFile || convertBusy}
                  onClick={handleRunConverter}
                  className="print-btn bg-[#1D4ED8] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{convertBusy ? 'Generating .docx…' : 'Convert & Download .docx'}</span>
                </button>
              </div>
            )}

            {converterMode === 'pdf-text' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">PDF to TXT / Markdown / JSON</h3>
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    aria-label="Text export format"
                    value={textExportFormat}
                    onChange={(e) => setTextExportFormat(e.target.value as 'txt' | 'md' | 'json')}
                    className="bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-xs font-semibold"
                  >
                    <option value="md">Markdown (.md)</option>
                    <option value="txt">Plain Text (.txt)</option>
                    <option value="json">Structured JSON (.json)</option>
                  </select>
                  <button
                    type="button"
                    disabled={!activePdfFile || convertBusy}
                    onClick={handleRunConverter}
                    className="print-btn bg-[#1D4ED8] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    {convertBusy ? 'Extracting…' : 'Extract Text'}
                  </button>
                  {extractedTextPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        const mime = textExportFormat === 'json' ? 'application/json' : 'text/plain';
                        const name = activePdfFile
                          ? replaceExtension(activePdfFile.name, textExportFormat)
                          : `extracted.${textExportFormat}`;
                        triggerDownload(new Blob([extractedTextPreview], { type: mime }), name);
                      }}
                      className="print-btn bg-[#15803D] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .{textExportFormat}</span>
                    </button>
                  )}
                </div>
                {extractedTextPreview && (
                  <pre className="font-mono-tech text-xs bg-[#FAF8F5] border border-[#E2DCD5] p-4 max-h-72 overflow-auto whitespace-pre-wrap">
                    {extractedTextPreview}
                  </pre>
                )}
              </div>
            )}

            {converterMode === 'pdf-images' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">PDF Pages to High-Res Images (.ZIP)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                  <div>
                    <label htmlFor="pdf-img-fmt" className="block text-xs font-semibold mb-1">
                      Image Format
                    </label>
                    <select
                      id="pdf-img-fmt"
                      value={pdfImageFormat}
                      onChange={(e) => setPdfImageFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
                      className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
                    >
                      <option value="png">PNG (Lossless)</option>
                      <option value="jpeg">JPG (Compact)</option>
                      <option value="webp">WEBP (Modern)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pdf-img-scale" className="block text-xs font-semibold mb-1">
                      Resolution Scale ({pdfImageScale}x)
                    </label>
                    <input
                      id="pdf-img-scale"
                      type="range"
                      min={1}
                      max={3}
                      step={0.5}
                      value={pdfImageScale}
                      onChange={(e) => setPdfImageScale(Number(e.target.value))}
                      className="w-full accent-[#1D4ED8]"
                    />
                  </div>
                </div>
                {convertBusy && convertProgress > 0 && (
                  <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-3">
                    <div className="bg-[#1D4ED8] h-full" style={{ width: `${convertProgress}%` }} />
                  </div>
                )}
                <button
                  type="button"
                  disabled={!activePdfFile || convertBusy}
                  onClick={handleRunConverter}
                  className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4" />
                  <span>{convertBusy ? `Rendering ${convertProgress}%…` : 'Export All Pages as .ZIP'}</span>
                </button>
              </div>
            )}

            {converterMode === 'docx-pdf' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">DOCX to Paginated PDF</h3>
                <p className="text-sm text-[#57534E]">
                  Active Word file: <span className="font-semibold text-[#1C1917]">{activeDocxFile?.name || 'None loaded — drop a .docx or click Sample DOCX above'}</span>
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={!activeDocxFile || convertBusy}
                    onClick={handleRunConverter}
                    className="print-btn bg-[#1D4ED8] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    {convertBusy ? 'Converting…' : 'Render DOCX to PDF'}
                  </button>
                  {docxPdfBlob && activeDocxFile && (
                    <button
                      type="button"
                      onClick={() => triggerDownload(docxPdfBlob, replaceExtension(activeDocxFile.name, 'pdf'))}
                      className="print-btn bg-[#15803D] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download PDF</span>
                    </button>
                  )}
                </div>
                {docxPreviewHtml && (
                  <div
                    className="bg-[#FAF8F5] border border-[#E2DCD5] p-5 max-h-72 overflow-auto prose prose-sm max-w-none"
                    dangerouslySetInnerHTML={{ __html: docxPreviewHtml }}
                  />
                )}
              </div>
            )}

            {converterMode === 'sheet-pdf' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">XLSX / XLS / CSV to Formatted PDF, JSON &amp; XLSX</h3>
                <p className="text-sm text-[#57534E]">
                  Active spreadsheet:{' '}
                  <span className="font-semibold text-[#1C1917]">
                    {activeSheetFile?.name || 'None loaded — drop .xlsx/.csv or click Load Sample Spreadsheet'}
                  </span>
                </p>
                <button
                  type="button"
                  disabled={!activeSheetFile || convertBusy}
                  onClick={handleRunConverter}
                  className="print-btn bg-[#1D4ED8] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
                >
                  {convertBusy ? 'Parsing Sheet…' : 'Parse & Generate Exports'}
                </button>

                {sheetResult && activeSheetFile && (
                  <div className="space-y-4 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => triggerDownload(sheetResult.pdfBlob, replaceExtension(activeSheetFile.name, 'pdf'))}
                        className="print-btn bg-[#EA580C] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Formatted PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            new Blob([JSON.stringify(sheetResult.jsonObjects, null, 2)], { type: 'application/json' }),
                            replaceExtension(activeSheetFile.name, 'json'),
                          )
                        }
                        className="print-btn bg-[#FFFFFF] text-[#1C1917] px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            new Blob([sheetResult.csvText], { type: 'text/csv' }),
                            replaceExtension(activeSheetFile.name, 'csv'),
                          )
                        }
                        className="print-btn bg-[#FFFFFF] text-[#1C1917] px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const blob = await exportJsonToXlsx(sheetResult.jsonObjects, sheetResult.sheetNames[0]);
                          triggerDownload(blob, replaceExtension(activeSheetFile.name, 'rebuilt.xlsx'));
                        }}
                        className="print-btn bg-[#15803D] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export .xlsx</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto border border-[#1C1917] bg-[#FAF8F5]">
                      <table className="w-full text-left border-collapse text-xs">
                        <tbody>
                          {sheetResult.rows.slice(0, 20).map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={rIdx === 0 ? 'bg-[#F3EFEA] font-semibold border-b border-[#1C1917]' : 'border-b border-[#E2DCD5]'}
                            >
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-3 py-2 font-mono-tech tabular-nums whitespace-nowrap">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {converterMode === 'images-pdf' && (
              <div className="space-y-4">
                <h3 className="font-editorial text-lg font-semibold">Images (JPG, PNG, WEBP, HEIC) to PDF Booklet</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                  <div>
                    <label htmlFor="img-pdf-size" className="block text-xs font-semibold mb-1">
                      Page Fit Mode
                    </label>
                    <select
                      id="img-pdf-size"
                      value={imgPageSize}
                      onChange={(e) => setImgPageSize(e.target.value as ImageToPdfPageSize)}
                      className="w-full bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-sm"
                    >
                      <option value="a4">A4 Fit</option>
                      <option value="letter">US Letter Fit</option>
                      <option value="original">Original Image Dimensions</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="img-pdf-margin" className="block text-xs font-semibold mb-1">
                      Page Margin: <span className="font-mono-tech">{imgMarginPt} pt</span>
                    </label>
                    <input
                      id="img-pdf-margin"
                      type="range"
                      min={0}
                      max={72}
                      step={4}
                      value={imgMarginPt}
                      onChange={(e) => setImgMarginPt(Number(e.target.value))}
                      className="w-full accent-[#EA580C]"
                    />
                  </div>
                </div>
                {imageFiles.length === 0 ? (
                  <p className="text-sm text-[#57534E]">
                    Drop JPG, PNG, WEBP, or HEIC images above or click &ldquo;Load Sample Image&rdquo;.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {imageFiles.map((f) => {
                      const checked = selectedImageIds.includes(f.id);
                      return (
                        <label
                          key={f.id}
                          className={`px-3 py-1.5 text-xs border cursor-pointer inline-flex items-center gap-2 ${
                            checked ? 'bg-[#FAF8F5] border-[#1C1917] font-semibold' : 'border-[#E2DCD5] text-[#57534E]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedImageIds((prev) =>
                                e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                              );
                            }}
                          />
                          <span>{f.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  disabled={selectedImageIds.length === 0 || convertBusy}
                  onClick={handleRunConverter}
                  className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{convertBusy ? 'Building PDF…' : `Compile ${selectedImageIds.length} Image(s) to PDF`}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
