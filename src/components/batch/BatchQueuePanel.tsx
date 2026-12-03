import React from 'react';
import { Play, Download, FolderArchive, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import type { BatchItem } from '../../types/studio';
import { formatBytes } from '../../utils/fileAnalysis';
import { triggerDownload } from '../../utils/download';

interface BatchQueuePanelProps {
  items: BatchItem[];
  isRunning: boolean;
  onUpdateTargetFormat: (id: string, targetFormat: string) => void;
  onRemoveItem: (id: string) => void;
  onClearDone: () => void;
  onRunBatch: () => void;
  onDownloadAllZip: () => void;
}

function getFormatChoices(filename: string): string[] {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return ['compress-pdf', 'docx', 'png-zip', 'md'];
  if (ext === 'heic' || ext === 'heif') return ['jpg', 'png', 'webp'];
  if (['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'svg'].includes(ext)) {
    return ['webp', 'png', 'jpg', 'pdf'];
  }
  if (['xlsx', 'xls', 'csv'].includes(ext)) return ['pdf', 'json', 'csv'];
  if (ext === 'docx') return ['pdf'];
  if (['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) return ['webm', 'gif', 'wav'];
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return ['wav', 'ogg'];
  return ['zip'];
}

export const BatchQueuePanel: React.FC<BatchQueuePanelProps> = ({
  items,
  isRunning,
  onUpdateTargetFormat,
  onRemoveItem,
  onClearDone,
  onRunBatch,
  onDownloadAllZip,
}) => {
  const doneCount = items.filter((i) => i.status === 'done' && i.outputBlob).length;

  return (
    <div className="print-card p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="font-editorial text-2xl font-semibold text-[#1C1917]">
            Batch Processing Queue &amp; Single-Click .ZIP Export
          </h2>
          <p className="text-sm text-[#57534E] mt-1">
            Queue mixed PDFs, HEIC photos, images, spreadsheets, and media clips to convert locally with live progress and size savings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {doneCount > 0 && (
            <button
              type="button"
              onClick={onDownloadAllZip}
              className="print-btn bg-[#15803D] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderArchive className="w-4 h-4" />
              <span>Download All ({doneCount}) as .ZIP</span>
            </button>
          )}
          {items.some((i) => i.status === 'done') && (
            <button
              type="button"
              onClick={onClearDone}
              className="px-3 py-2 text-xs font-semibold border border-[#E2DCD5] hover:border-[#1C1917] cursor-pointer"
            >
              Clear Completed
            </button>
          )}
          <button
            type="button"
            disabled={items.length === 0 || isRunning}
            onClick={onRunBatch}
            className="print-btn bg-[#EA580C] text-white px-5 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>{isRunning ? 'Processing Queue…' : `Run Batch (${items.length})`}</span>
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-12 text-center text-sm text-[#57534E]">
          Drop multiple files in the Universal Dropzone above and click &ldquo;Batch All&rdquo; to populate the processing queue.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#1C1917]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F3EFEA] border-b border-[#1C1917]">
                <th className="px-4 py-3 font-semibold">Source File</th>
                <th className="px-4 py-3 font-semibold">Original Size</th>
                <th className="px-4 py-3 font-semibold">Target Output</th>
                <th className="px-4 py-3 font-semibold">Progress / Result</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DCD5] bg-[#FFFFFF]">
              {items.map((item) => {
                const choices = getFormatChoices(item.fileName);
                const savingsPct =
                  item.outputSize !== undefined && item.originalSize > 0
                    ? Math.round(((item.originalSize - item.outputSize) / item.originalSize) * 100)
                    : null;
                return (
                  <tr key={item.id} className="hover:bg-[#FAF8F5]">
                    <td className="px-4 py-3 font-medium max-w-[240px] truncate" title={item.fileName}>
                      {item.fileName}
                    </td>
                    <td className="px-4 py-3 font-mono-tech tabular-nums text-[#57534E]">
                      {formatBytes(item.originalSize)}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Target format for ${item.fileName}`}
                        disabled={item.status === 'processing'}
                        value={item.targetFormat}
                        onChange={(e) => onUpdateTargetFormat(item.id, e.target.value)}
                        className="bg-[#FAF8F5] border border-[#1C1917] px-2 py-1 font-mono-tech text-xs uppercase"
                      >
                        {choices.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 min-w-[200px]">
                      {item.status === 'queued' && (
                        <span className="text-[#57534E]">Queued</span>
                      )}
                      {item.status === 'processing' && (
                        <div className="space-y-1">
                          <div className="w-full bg-[#F3EFEA] border border-[#1C1917] h-2">
                            <div className="bg-[#EA580C] h-full" style={{ width: `${item.progress}%` }} />
                          </div>
                          <span className="font-mono-tech text-[11px]">{item.progress}%</span>
                        </div>
                      )}
                      {item.status === 'done' && item.outputSize !== undefined && (
                        <div className="flex items-center gap-1.5 text-[#15803D] font-mono-tech tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {formatBytes(item.outputSize)}
                            {savingsPct !== null && savingsPct > 0 ? ` (-${savingsPct}%)` : ''}
                          </span>
                        </div>
                      )}
                      {item.status === 'error' && (
                        <div className="flex items-center gap-1.5 text-[#DC2626]">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate max-w-[180px]" title={item.errorMessage}>
                            {item.errorMessage || 'Error'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {item.status === 'done' && item.outputBlob && item.outputName && (
                          <button
                            type="button"
                            aria-label={`Download ${item.outputName}`}
                            onClick={() => triggerDownload(item.outputBlob!, item.outputName!)}
                            className="p-1.5 border border-[#15803D] text-[#15803D] hover:bg-[#15803D] hover:text-white cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${item.fileName}`}
                          onClick={() => onRemoveItem(item.id)}
                          className="p-1.5 border border-[#E2DCD5] text-[#57534E] hover:text-[#DC2626] hover:border-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
