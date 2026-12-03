import React, { useState } from 'react';
import {
  UploadCloud,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Table2,
  FileArchive,
  Music,
  Film,
  ArrowRight,
  Layers,
  ClipboardPaste,
} from 'lucide-react';
import type { StudioFile, WorkspaceId } from '../types/studio';
import { formatBytes, recommendToolsForFile } from '../utils/fileAnalysis';

interface UniversalDropzoneProps {
  recentFiles: StudioFile[];
  onFilesAdded: (files: File[], source: 'upload' | 'paste' | 'sample') => void;
  onNavigateTool: (workspace: WorkspaceId, tab: string, file?: StudioFile) => void;
  onAddAllToBatch: () => void;
  onLoadSample: (kind: 'pdf' | 'image' | 'xlsx' | 'docx' | 'zip' | 'audio' | 'video') => void;
  loadingSample: string | null;
}

export const UniversalDropzone: React.FC<UniversalDropzoneProps> = ({
  recentFiles,
  onFilesAdded,
  onNavigateTool,
  onAddAllToBatch,
  onLoadSample,
  loadingSample,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const latestFile = recentFiles[0] || null;
  const detection = latestFile ? recommendToolsForFile(latestFile.name, latestFile.mimeType) : null;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      onFilesAdded(files, 'upload');
    }
  };

  return (
    <section aria-label="Universal file dropzone" className="max-w-[1320px] mx-auto px-4 sm:px-8 pt-6 pb-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative border-[1.5px] transition-colors ${
          isDragging
            ? 'border-[#EA580C] bg-[#FFF7ED]'
            : 'border-dashed border-[#1C1917] bg-[#FFFFFF]'
        } p-6 sm:p-8`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-3">
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917] text-balance">
              Drop any PDF, HEIC, image, spreadsheet, video, or archive to begin
            </h1>
            <p className="text-sm text-[#57534E] max-w-2xl leading-relaxed">
              Every file stays inside your browser tab. Drop mixed batches or press{' '}
              <kbd className="font-mono-tech text-xs px-1.5 py-0.5 bg-[#F3EFEA] border border-[#E2DCD5] text-[#1C1917]">
                Ctrl+V
              </kbd>{' '}
              anywhere to paste screenshots or text directly into the studio.
            </p>

            {/* 1-Click Sample Specimen Loaders */}
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#57534E] mr-1">Try sample:</span>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('pdf')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>{loadingSample === 'pdf' ? 'Building PDF…' : 'Load Sample PDF'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('image')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>{loadingSample === 'image' ? 'Building Image…' : 'Load Sample Image'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('xlsx')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Table2 className="w-3.5 h-3.5 text-[#15803D]" />
                <span>{loadingSample === 'xlsx' ? 'Building Sheet…' : 'Load Sample Spreadsheet'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('docx')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#E2DCD5] hover:border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>{loadingSample === 'docx' ? 'Building DOCX…' : 'Sample DOCX'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('audio')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#E2DCD5] hover:border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Music className="w-3.5 h-3.5 text-[#7E22CE]" />
                <span>{loadingSample === 'audio' ? 'Synthesizing…' : 'Sample Audio'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('video')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#E2DCD5] hover:border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5 text-[#7E22CE]" />
                <span>{loadingSample === 'video' ? 'Rendering…' : 'Sample Video'}</span>
              </button>
              <button
                type="button"
                disabled={loadingSample !== null}
                onClick={() => onLoadSample('zip')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F3EFEA] hover:bg-[#E2DCD5] border border-[#E2DCD5] hover:border-[#1C1917] text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 text-[#1C1917]" />
                <span>{loadingSample === 'zip' ? 'Packing…' : 'Sample ZIP'}</span>
              </button>
            </div>
          </div>

          {/* Right Drop Trigger / Auto-Detected Tool Recommendations */}
          <div className="lg:col-span-5">
            {!latestFile ? (
              <label className="flex flex-col items-center justify-center bg-[#FAF8F5] border border-[#E2DCD5] p-6 text-center cursor-pointer hover:border-[#1C1917] transition-colors">
                <UploadCloud className="w-8 h-8 text-[#EA580C] mb-2" />
                <span className="text-sm font-semibold text-[#1C1917]">
                  Browse files from your computer
                </span>
                <span className="font-mono-tech text-xs text-[#57534E] mt-1">
                  PDF · HEIC · PNG · DOCX · XLSX · MP4 · WAV · ZIP · ANY
                </span>
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) onFilesAdded(list, 'upload');
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            ) : (
              <div className="bg-[#FAF8F5] border border-[#1C1917] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-[#57534E]">
                      {latestFile.source === 'paste' && <ClipboardPaste className="w-3.5 h-3.5 text-[#EA580C]" />}
                      <span className="font-semibold text-[#15803D]">Detected</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tech uppercase">{latestFile.extension || 'BIN'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tech tabular-nums">{formatBytes(latestFile.size)}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#1C1917] truncate mt-0.5" title={latestFile.name}>
                      {latestFile.name}
                    </p>
                  </div>
                  <label className="px-2.5 py-1 text-xs font-semibold bg-[#FFFFFF] border border-[#1C1917] hover:bg-[#F3EFEA] whitespace-nowrap shrink-0 cursor-pointer">
                    + Add More
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        const list = e.target.files ? Array.from(e.target.files) : [];
                        if (list.length > 0) onFilesAdded(list, 'upload');
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#57534E] flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[#EA580C]" />
                    <span>Recommended tools for this file</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detection?.recommendations.map((rec) => (
                      <button
                        key={`${rec.workspace}-${rec.tab}`}
                        type="button"
                        onClick={() => onNavigateTool(rec.workspace, rec.tab, latestFile)}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-[#FFFFFF] border border-[#1C1917] hover:bg-[#1C1917] hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{rec.label}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ))}
                    {recentFiles.length > 1 && (
                      <button
                        type="button"
                        onClick={onAddAllToBatch}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-[#F3EFEA] border border-[#15803D] text-[#15803D] hover:bg-[#15803D] hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Layers className="w-3 h-3" />
                        <span>Batch All ({recentFiles.length})</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
