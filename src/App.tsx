import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import type {
  BatchItem,
  ImageSubTab,
  InspectorSubTab,
  MediaSubTab,
  PdfSubTab,
  StudioFile,
  ToastMessage,
  WorkspaceId,
} from './types/studio';
import { getFileExtension, recommendToolsForFile } from './utils/fileAnalysis';
import { replaceExtension, triggerDownload } from './utils/download';
import {
  generateSampleAudioFile,
  generateSampleDocxFile,
  generateSampleImageFile,
  generateSamplePdfFile,
  generateSampleSpreadsheetFile,
  generateSampleVideoFile,
  generateSampleZipFile,
} from './utils/sampleGenerators';
import {
  compressPdfSmart,
  convertDocxToPdf,
  convertImagesToPdf,
  convertPdfToDocx,
  convertSpreadsheetToPdfAndData,
  exportPdfToImagesZip,
  extractPdfPagesText,
} from './utils/pdfEngine';
import { convertHeicFile, transformAndExportImage } from './utils/imageEngine';
import {
  convertVideoToAnimatedGif,
  decodeMediaAudioTrack,
  exportAudioBufferAsFormat,
  transcodeVideoClientSide,
} from './utils/mediaEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeaderBar } from './components/HeaderBar';
import { UniversalDropzone } from './components/UniversalDropzone';
import { PdfWorkspace } from './components/pdf/PdfWorkspace';
import { ImageWorkspace } from './components/image/ImageWorkspace';
import { MediaWorkspace } from './components/media/MediaWorkspace';
import { InspectorWorkspace } from './components/inspector/InspectorWorkspace';
import { BatchQueuePanel } from './components/batch/BatchQueuePanel';

function defaultBatchTargetForFile(filename: string): string {
  const ext = getFileExtension(filename);
  if (ext === 'pdf') return 'compress-pdf';
  if (ext === 'heic' || ext === 'heif') return 'jpg';
  if (['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'svg'].includes(ext)) return 'webp';
  if (['xlsx', 'xls', 'csv', 'docx'].includes(ext)) return 'pdf';
  if (['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) return 'webm';
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'wav';
  return 'zip';
}

export default function App() {
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>('pdf');
  const [pdfTab, setPdfTab] = useState<PdfSubTab>('organizer');
  const [imageTab, setImageTab] = useState<ImageSubTab>('converter');
  const [mediaTab, setMediaTab] = useState<MediaSubTab>('video');
  const [inspectorTab, setInspectorTab] = useState<InspectorSubTab>('xray');

  const [studioFiles, setStudioFiles] = useState<StudioFile[]>([]);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [pastedTextForFormatter, setPastedTextForFormatter] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const hiddenFileInputRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((kind: ToastMessage['kind'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-1), { id, kind, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const addFilesToStudio = useCallback(
    (files: File[], source: StudioFile['source']) => {
      if (files.length === 0) return;

      const added: StudioFile[] = files.map((file) => {
        const detection = recommendToolsForFile(file.name, file.type);
        return {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          name: file.name,
          size: file.size,
          mimeType: file.type,
          extension: getFileExtension(file.name),
          addedAt: Date.now(),
          source,
          detectedWorkspace: detection.workspace,
          detectedTab: detection.defaultTab,
        };
      });

      setStudioFiles((prev) => [...added, ...prev]);

      // Automatically route user to the matching workspace & tool for the primary file
      const primary = added[0];
      setActiveWorkspace(primary.detectedWorkspace);
      if (primary.detectedWorkspace === 'pdf' && primary.detectedTab) {
        setPdfTab(primary.detectedTab as PdfSubTab);
      } else if (primary.detectedWorkspace === 'image' && primary.detectedTab) {
        setImageTab(primary.detectedTab as ImageSubTab);
      } else if (primary.detectedWorkspace === 'media' && primary.detectedTab) {
        setMediaTab(primary.detectedTab as MediaSubTab);
      } else if (primary.detectedWorkspace === 'inspector' && primary.detectedTab) {
        setInspectorTab(primary.detectedTab as InspectorSubTab);
      }

      notify(
        'info',
        source === 'paste' ? 'Pasted from Clipboard' : `Loaded ${added.length} File${added.length > 1 ? 's' : ''}`,
        `${primary.name} → opened in ${primary.detectedWorkspace.toUpperCase()} studio`,
      );
    },
    [notify],
  );

  // Global Ctrl+V / Cmd+V instant clipboard catcher (images or text)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isEditable) return;

      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) {
            const ext = getFileExtension(f.name) || (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
            const named =
              f.name && f.name !== 'image.png'
                ? f
                : new File([f], `Clipboard_Capture_${Date.now()}.${ext}`, { type: f.type || 'image/png' });
            pastedFiles.push(named);
          }
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault();
        addFilesToStudio(pastedFiles, 'paste');
        return;
      }

      const text = e.clipboardData?.getData('text/plain');
      if (text && text.trim().length > 0) {
        e.preventDefault();
        setPastedTextForFormatter(text);
        setActiveWorkspace('inspector');
        setInspectorTab('formatter');
        notify('info', 'Pasted Text from Clipboard', 'Opened in Structured Data Formatter');
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFilesToStudio, notify]);

  const handleLoadSample = async (kind: 'pdf' | 'image' | 'xlsx' | 'docx' | 'zip' | 'audio' | 'video') => {
    setLoadingSample(kind);
    try {
      let file: File;
      if (kind === 'pdf') file = await generateSamplePdfFile();
      else if (kind === 'image') file = await generateSampleImageFile();
      else if (kind === 'xlsx') file = await generateSampleSpreadsheetFile();
      else if (kind === 'docx') file = await generateSampleDocxFile();
      else if (kind === 'zip') file = await generateSampleZipFile();
      else if (kind === 'audio') file = await generateSampleAudioFile();
      else file = await generateSampleVideoFile();

      addFilesToStudio([file], 'sample');
    } catch (err) {
      notify('error', 'Sample Generation Failed', err instanceof Error ? err.message : 'Unable to create sample');
    } finally {
      setLoadingSample(null);
    }
  };

  const handleNavigateTool = (workspace: WorkspaceId, tab: string) => {
    setActiveWorkspace(workspace);
    if (workspace === 'pdf') setPdfTab(tab as PdfSubTab);
    else if (workspace === 'image') setImageTab(tab as ImageSubTab);
    else if (workspace === 'media') setMediaTab(tab as MediaSubTab);
    else if (workspace === 'inspector') setInspectorTab(tab as InspectorSubTab);
  };

  const handleAddAllToBatch = () => {
    const newItems: BatchItem[] = studioFiles.map((sf) => ({
      id: `batch-${sf.id}-${Math.random().toString(36).slice(2, 6)}`,
      sourceFile: sf.file,
      fileName: sf.name,
      originalSize: sf.size,
      targetFormat: defaultBatchTargetForFile(sf.name),
      workspace: sf.detectedWorkspace,
      status: 'queued',
      progress: 0,
    }));
    setBatchItems((prev) => [...newItems, ...prev]);
    setActiveWorkspace('batch');
    notify('success', 'Added to Batch Queue', `${newItems.length} file(s) queued.`);
  };

  const handleRunBatch = async () => {
    setBatchRunning(true);
    const snapshot = [...batchItems];
    for (const item of snapshot) {
      if (item.status === 'done') continue;
      setBatchItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, status: 'processing', progress: 15, errorMessage: undefined } : x)),
      );
      try {
        let outputBlob: Blob;
        let outputName = item.fileName;
        const fmt = item.targetFormat;

        if (fmt === 'compress-pdf') {
          const res = await compressPdfSmart(item.sourceFile, 'ebook', 0.65, (p) =>
            setBatchItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, progress: p } : x))),
          );
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, 'compressed.pdf');
        } else if (fmt === 'docx') {
          outputBlob = await convertPdfToDocx(item.sourceFile);
          outputName = replaceExtension(item.fileName, 'docx');
        } else if (fmt === 'png-zip') {
          const res = await exportPdfToImagesZip(item.sourceFile, 'png', 2);
          outputBlob = res.blob;
          outputName = res.filename;
        } else if (fmt === 'md') {
          const pages = await extractPdfPagesText(item.sourceFile);
          const md = pages.map((p) => `## Page ${p.page}\n\n${p.text}`).join('\n\n');
          outputBlob = new Blob([md], { type: 'text/markdown' });
          outputName = replaceExtension(item.fileName, 'md');
        } else if (
          (getFileExtension(item.fileName) === 'heic' || getFileExtension(item.fileName) === 'heif') &&
          ['jpg', 'png', 'webp'].includes(fmt)
        ) {
          const res = await convertHeicFile(item.sourceFile, fmt === 'jpg' ? 'jpeg' : (fmt as 'png' | 'webp'), 0.9);
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, fmt);
        } else if (['webp', 'png', 'jpg'].includes(fmt)) {
          const res = await transformAndExportImage(item.sourceFile, {
            format: fmt === 'jpg' ? 'jpeg' : (fmt as 'webp' | 'png'),
            quality: 0.88,
            width: 0,
            height: 0,
            brightness: 100,
            contrast: 100,
            grayscale: false,
          });
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, fmt);
        } else if (fmt === 'pdf') {
          const ext = getFileExtension(item.fileName);
          if (ext === 'docx') {
            outputBlob = (await convertDocxToPdf(item.sourceFile)).blob;
          } else if (['xlsx', 'xls', 'csv'].includes(ext)) {
            outputBlob = (await convertSpreadsheetToPdfAndData(item.sourceFile)).pdfBlob;
          } else {
            outputBlob = await convertImagesToPdf([item.sourceFile], 'a4', 24);
          }
          outputName = replaceExtension(item.fileName, 'pdf');
        } else if (fmt === 'json' || fmt === 'csv') {
          const parsed = await convertSpreadsheetToPdfAndData(item.sourceFile);
          outputBlob = new Blob(
            [fmt === 'json' ? JSON.stringify(parsed.jsonObjects, null, 2) : parsed.csvText],
            { type: fmt === 'json' ? 'application/json' : 'text/csv' },
          );
          outputName = replaceExtension(item.fileName, fmt);
        } else if (fmt === 'gif') {
          const res = await convertVideoToAnimatedGif(item.sourceFile, 360, 8, 5);
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, 'gif');
        } else if (fmt === 'webm') {
          const res = await transcodeVideoClientSide(item.sourceFile, 'webm', 'web-720p');
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, res.actualExt);
        } else if (fmt === 'wav' || fmt === 'ogg') {
          const decoded = await decodeMediaAudioTrack(item.sourceFile);
          const res = await exportAudioBufferAsFormat(decoded.audioBuffer, fmt);
          outputBlob = res.blob;
          outputName = replaceExtension(item.fileName, res.ext);
        } else {
          const zip = new JSZip();
          zip.file(item.fileName, item.sourceFile);
          outputBlob = await zip.generateAsync({ type: 'blob' });
          outputName = `${item.fileName}.zip`;
        }

        setBatchItems((prev) =>
          prev.map((x) =>
            x.id === item.id
              ? {
                  ...x,
                  status: 'done',
                  progress: 100,
                  outputBlob,
                  outputName,
                  outputSize: outputBlob.size,
                }
              : x,
          ),
        );
      } catch (err) {
        setBatchItems((prev) =>
          prev.map((x) =>
            x.id === item.id
              ? {
                  ...x,
                  status: 'error',
                  progress: 0,
                  errorMessage: err instanceof Error ? err.message : 'Batch item failed',
                }
              : x,
          ),
        );
      }
    }
    setBatchRunning(false);
    notify('success', 'Batch Processing Finished', 'Review results or click Download All as .ZIP.');
  };

  const handleDownloadBatchZip = async () => {
    const zip = new JSZip();
    const ready = batchItems.filter((i) => i.status === 'done' && i.outputBlob && i.outputName);
    if (ready.length === 0) return;
    ready.forEach((i) => {
      zip.file(i.outputName!, i.outputBlob!);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, 'Kaghaz_Batch_Exports.zip');
  };

  const workspaceCounts: Record<WorkspaceId, number> = {
    pdf: studioFiles.filter((f) => ['pdf', 'docx', 'xlsx', 'xls', 'csv'].includes(f.extension)).length,
    image: studioFiles.filter((f) =>
      ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'ico', 'svg', 'gif', 'heic', 'heif'].includes(f.extension),
    ).length,
    media: studioFiles.filter((f) =>
      ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(f.extension),
    ).length,
    inspector: studioFiles.length,
    batch: batchItems.length,
  };

  return (
    <ErrorBoundary>
      <div id="top" className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#1C1917]">
        <input
          ref={hiddenFileInputRef}
          type="file"
          multiple
          className="sr-only"
          aria-hidden="true"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) addFilesToStudio(list, 'upload');
            e.currentTarget.value = '';
          }}
        />

        <HeaderBar
          activeWorkspace={activeWorkspace}
          onSelectWorkspace={setActiveWorkspace}
          onTriggerFilePick={() => hiddenFileInputRef.current?.click()}
          counts={workspaceCounts}
        />

        <main className="flex-1 pb-16">
          <UniversalDropzone
            recentFiles={studioFiles}
            onFilesAdded={addFilesToStudio}
            onNavigateTool={handleNavigateTool}
            onAddAllToBatch={handleAddAllToBatch}
            onLoadSample={handleLoadSample}
            loadingSample={loadingSample}
          />

          <div className="max-w-[1320px] mx-auto px-4 sm:px-8 pt-2">
            {activeWorkspace === 'pdf' && (
              <PdfWorkspace
                activeTab={pdfTab}
                onTabChange={setPdfTab}
                studioFiles={studioFiles}
                onNotify={notify}
              />
            )}

            {activeWorkspace === 'image' && (
              <ImageWorkspace
                activeTab={imageTab}
                onTabChange={setImageTab}
                studioFiles={studioFiles}
                onNotify={notify}
              />
            )}

            {activeWorkspace === 'media' && (
              <MediaWorkspace
                activeTab={mediaTab}
                onTabChange={setMediaTab}
                studioFiles={studioFiles}
                onNotify={notify}
              />
            )}

            {activeWorkspace === 'inspector' && (
              <InspectorWorkspace
                activeTab={inspectorTab}
                onTabChange={setInspectorTab}
                studioFiles={studioFiles}
                initialFormatterText={pastedTextForFormatter}
                onNotify={notify}
              />
            )}

            {activeWorkspace === 'batch' && (
              <BatchQueuePanel
                items={batchItems}
                isRunning={batchRunning}
                onUpdateTargetFormat={(id, fmt) =>
                  setBatchItems((prev) => prev.map((x) => (x.id === id ? { ...x, targetFormat: fmt } : x)))
                }
                onRemoveItem={(id) => setBatchItems((prev) => prev.filter((x) => x.id !== id))}
                onClearDone={() => setBatchItems((prev) => prev.filter((x) => x.status !== 'done'))}
                onRunBatch={handleRunBatch}
                onDownloadAllZip={handleDownloadBatchZip}
              />
            )}
          </div>
        </main>

        <footer className="border-t border-[#E2DCD5] bg-[#F3EFEA] py-5">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#57534E]">
            <span>
              <strong className="font-editorial text-[#1C1917]">Kaghaz &amp; Craft</strong> · Client-Side Paper, Document &amp; Media Studio
            </span>
            <span>All processing executes strictly in local browser memory with zero server uploads.</span>
          </div>
        </footer>

        {/* Live Toast Notifications */}
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto bg-[#FFFFFF] border-[1.5px] border-[#1C1917] shadow-[3px_3px_0px_#1C1917] p-3.5 flex items-start gap-3"
            >
              {t.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />}
              {t.kind === 'info' && <Info className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />}
              {t.kind === 'error' && <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#1C1917]">{t.title}</div>
                {t.detail && <div className="text-xs text-[#57534E] mt-0.5 break-words">{t.detail}</div>}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="text-[#57534E] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </ErrorBoundary>
  );
}
