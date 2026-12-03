import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  ScanSearch,
  FileArchive,
  Code2,
  Copy,
  Download,
  Check,
  FolderOpen,
  File as FileIcon,
} from 'lucide-react';
import type { InspectorSubTab, StudioFile } from '../../types/studio';
import {
  buildHexDump,
  csvToJsonString,
  detectMagicBytes,
  formatBytes,
  formatJsonString,
  jsonToCsvString,
  jsonToXmlString,
} from '../../utils/fileAnalysis';
import { computeSha256, triggerDownload } from '../../utils/download';

interface InspectorWorkspaceProps {
  activeTab: InspectorSubTab;
  onTabChange: (tab: InspectorSubTab) => void;
  studioFiles: StudioFile[];
  initialFormatterText?: string;
  onNotify: (kind: 'success' | 'info' | 'error', title: string, detail?: string) => void;
}

interface ZipEntryRow {
  path: string;
  dir: boolean;
  size: number;
  entry: JSZip.JSZipObject;
}

export const InspectorWorkspace: React.FC<InspectorWorkspaceProps> = ({
  activeTab,
  onTabChange,
  studioFiles,
  initialFormatterText,
  onNotify,
}) => {
  // X-Ray state
  const [selectedXrayId, setSelectedXrayId] = useState('');
  const [xrayData, setXrayData] = useState<{
    hexPrefix: string;
    detectedType: string;
    detectedMime: string;
    sha256: string;
    hexDump: string;
    base64Snippet: string;
  } | null>(null);
  const [xrayViewMode, setXrayViewMode] = useState<'hex' | 'base64'>('hex');

  // ZIP state
  const zipFiles = studioFiles.filter((f) => f.extension === 'zip' || f.mimeType === 'application/zip');
  const [selectedZipId, setSelectedZipId] = useState('');
  const [zipEntries, setZipEntries] = useState<ZipEntryRow[]>([]);
  const [bundleSelection, setBundleSelection] = useState<string[]>([]);

  // Formatter state
  const [formatterInput, setFormatterInput] = useState<string>(
    '[\n  {"stock": "Alabaster 120gsm", "sheets": 500, "craft": true},\n  {"stock": "Terracotta Cover", "sheets": 150, "craft": true}\n]',
  );
  const [formatterOutput, setFormatterOutput] = useState<string>('');
  const [formatterTargetExt, setFormatterTargetExt] = useState<'json' | 'csv' | 'xml' | 'txt'>('json');
  const [copied, setCopied] = useState(false);

  const activeXrayFile = studioFiles.find((f) => f.id === selectedXrayId) || studioFiles[0] || null;
  const activeZipFile = zipFiles.find((f) => f.id === selectedZipId) || zipFiles[0] || null;

  useEffect(() => {
    if (initialFormatterText) {
      setFormatterInput(initialFormatterText);
    }
  }, [initialFormatterText]);

  useEffect(() => {
    setBundleSelection(studioFiles.map((f) => f.id));
  }, [studioFiles.length]);

  // Run X-Ray analysis on active file
  useEffect(() => {
    if (!activeXrayFile) {
      setXrayData(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const buffer = await activeXrayFile.file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const magic = detectMagicBytes(bytes);
        const sha256 = await computeSha256(buffer);
        const hexDump = buildHexDump(bytes, 512);
        const headSlice = bytes.slice(0, 768);
        let binary = '';
        headSlice.forEach((b) => {
          binary += String.fromCharCode(b);
        });
        const base64Snippet = btoa(binary);
        if (!cancelled) {
          setXrayData({
            hexPrefix: magic.hexPrefix,
            detectedType: magic.detectedType,
            detectedMime: magic.detectedMime,
            sha256,
            hexDump,
            base64Snippet,
          });
        }
      } catch (err) {
        if (!cancelled) {
          onNotify('error', 'X-Ray Failed', err instanceof Error ? err.message : 'Unable to read bytes');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeXrayFile?.id]);

  // Load ZIP contents
  useEffect(() => {
    if (!activeZipFile) {
      setZipEntries([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const zip = await JSZip.loadAsync(await activeZipFile.file.arrayBuffer());
        const rows: ZipEntryRow[] = [];
        zip.forEach((relativePath, zipEntry) => {
          const internalData = zipEntry as unknown as { _data?: { uncompressedSize?: number } };
          rows.push({
            path: relativePath,
            dir: zipEntry.dir,
            size: internalData._data?.uncompressedSize ?? 0,
            entry: zipEntry,
          });
        });
        if (!cancelled) setZipEntries(rows);
      } catch (err) {
        if (!cancelled) {
          onNotify('error', 'ZIP Parse Failed', err instanceof Error ? err.message : 'Corrupt ZIP archive');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeZipFile?.id]);

  const handleExtractZipEntry = async (row: ZipEntryRow) => {
    const blob = await row.entry.async('blob');
    const name = row.path.split('/').pop() || 'extracted_file';
    triggerDownload(blob, name);
    onNotify('success', 'Extracted File', name);
  };

  const handleBuildZipFromStudio = async () => {
    const picked = studioFiles.filter((f) => bundleSelection.includes(f.id));
    if (picked.length === 0) return;
    const zip = new JSZip();
    for (const sf of picked) {
      zip.file(sf.name, sf.file);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, 'Kaghaz_Archive_Bundle.zip');
    onNotify('success', 'ZIP Archive Created', `Bundled ${picked.length} file(s).`);
  };

  const runFormatterAction = (action: 'beautify-json' | 'json-csv' | 'csv-json' | 'json-xml' | 'minify-json') => {
    try {
      if (action === 'beautify-json') {
        setFormatterOutput(formatJsonString(formatterInput));
        setFormatterTargetExt('json');
      } else if (action === 'minify-json') {
        setFormatterOutput(JSON.stringify(JSON.parse(formatterInput)));
        setFormatterTargetExt('json');
      } else if (action === 'json-csv') {
        setFormatterOutput(jsonToCsvString(formatterInput));
        setFormatterTargetExt('csv');
      } else if (action === 'csv-json') {
        setFormatterOutput(csvToJsonString(formatterInput));
        setFormatterTargetExt('json');
      } else if (action === 'json-xml') {
        setFormatterOutput(jsonToXmlString(formatterInput));
        setFormatterTargetExt('xml');
      }
      onNotify('success', 'Data Formatted', `Converted to ${action.split('-').pop()?.toUpperCase()}.`);
    } catch (err) {
      onNotify('error', 'Syntax Error', err instanceof Error ? err.message : 'Invalid input structure');
    }
  };

  const handleCopyOutput = async () => {
    const text = formatterOutput || formatterInput;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DCD5] pb-4">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Inspector and archive tools">
          {(
            [
              { id: 'xray', label: 'Universal .any File X-Ray', icon: ScanSearch },
              { id: 'zip', label: 'ZIP Explorer & Builder', icon: FileArchive },
              { id: 'formatter', label: 'Structured Data Formatter', icon: Code2 },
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
                    ? 'bg-[#1C1917] text-white border-[#1C1917] shadow-[2px_2px_0px_#EA580C]'
                    : 'bg-[#FFFFFF] text-[#1C1917] border-[#E2DCD5] hover:border-[#1C1917]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: UNIVERSAL FILE X-RAY INSPECTOR */}
      {activeTab === 'xray' && (
        <div className="space-y-6">
          <div className="print-card p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                  Universal .any File X-Ray Inspector
                </h2>
                <p className="text-sm text-[#57534E] mt-1">
                  Inspect Magic Bytes, real signature MIME type, exact byte count, SHA-256 checksum, and Hex / Base64 preview for any file extension.
                </p>
              </div>
              {studioFiles.length > 0 && (
                <select
                  aria-label="Select file to inspect"
                  value={activeXrayFile?.id || ''}
                  onChange={(e) => setSelectedXrayId(e.target.value)}
                  className="bg-[#FAF8F5] border border-[#1C1917] px-3 py-2 text-xs font-medium max-w-[260px]"
                >
                  {studioFiles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({formatBytes(f.size)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!activeXrayFile || !xrayData ? (
              <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-10 text-center text-sm text-[#57534E]">
                Drop literally any file (`.exe`, `.pdf`, `.heic`, `.sqlite`, `.json`, `.bin`, `.ttf`, `.zip`) above to inspect its raw headers and cryptographic hash.
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-4">
                    <div className="text-xs text-[#57534E]">Detected Magic Signature</div>
                    <div className="text-sm font-semibold text-[#1C1917] mt-1">{xrayData.detectedType}</div>
                    <div className="font-mono-tech text-xs text-[#EA580C] mt-1">{xrayData.hexPrefix || 'Empty'}</div>
                  </div>
                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-4">
                    <div className="text-xs text-[#57534E]">MIME Type</div>
                    <div className="font-mono-tech text-xs font-semibold text-[#1C1917] mt-1 break-all">
                      {xrayData.detectedMime}
                    </div>
                    <div className="font-mono-tech text-[11px] text-[#57534E] mt-1">
                      Browser reported: {activeXrayFile.mimeType || 'unknown'}
                    </div>
                  </div>
                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-4">
                    <div className="text-xs text-[#57534E]">Exact Size &amp; Timestamp</div>
                    <div className="font-mono-tech text-sm font-semibold text-[#1C1917] mt-1 tabular-nums">
                      {activeXrayFile.size.toLocaleString()} bytes ({formatBytes(activeXrayFile.size)})
                    </div>
                    <div className="font-mono-tech text-[11px] text-[#57534E] mt-1">
                      {new Date(activeXrayFile.file.lastModified).toLocaleString()}
                    </div>
                  </div>
                  <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-4">
                    <div className="text-xs text-[#57534E]">SHA-256 Digest</div>
                    <div className="font-mono-tech text-[11px] text-[#15803D] mt-1 break-all select-all">
                      {xrayData.sha256}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setXrayViewMode('hex')}
                        className={`px-3 py-1 text-xs font-semibold border cursor-pointer ${
                          xrayViewMode === 'hex' ? 'bg-[#1C1917] text-white border-[#1C1917]' : 'border-[#E2DCD5]'
                        }`}
                      >
                        Hex + ASCII Dump (First 512 B)
                      </button>
                      <button
                        type="button"
                        onClick={() => setXrayViewMode('base64')}
                        className={`px-3 py-1 text-xs font-semibold border cursor-pointer ${
                          xrayViewMode === 'base64' ? 'bg-[#1C1917] text-white border-[#1C1917]' : 'border-[#E2DCD5]'
                        }`}
                      >
                        Base64 Header Preview
                      </button>
                    </div>
                  </div>

                  <pre className="font-mono-tech text-xs bg-[#FAF8F5] border border-[#1C1917] p-4 overflow-x-auto max-h-72 leading-relaxed">
                    {xrayViewMode === 'hex' ? xrayData.hexDump : xrayData.base64Snippet}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ZIP ARCHIVE EXPLORER & BUILDER */}
      {activeTab === 'zip' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 print-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                  ZIP Archive Explorer
                </h2>
                <p className="text-sm text-[#57534E]">
                  Inspect folder trees inside any `.zip` and extract individual files without unpacking everything.
                </p>
              </div>
              {zipFiles.length > 0 && (
                <select
                  aria-label="Active ZIP archive"
                  value={activeZipFile?.id || ''}
                  onChange={(e) => setSelectedZipId(e.target.value)}
                  className="bg-[#FAF8F5] border border-[#1C1917] px-3 py-1.5 text-xs font-medium"
                >
                  {zipFiles.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!activeZipFile ? (
              <div className="bg-[#FAF8F5] border border-[#E2DCD5] p-10 text-center text-sm text-[#57534E]">
                Drop a <code className="font-mono-tech">.zip</code> file above or click &ldquo;Sample ZIP&rdquo; to inspect archive contents.
              </div>
            ) : (
              <div className="border border-[#1C1917] divide-y divide-[#E2DCD5] max-h-80 overflow-auto">
                {zipEntries.map((row) => (
                  <div key={row.path} className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[#FFFFFF] hover:bg-[#FAF8F5]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {row.dir ? (
                        <FolderOpen className="w-4 h-4 text-[#EA580C] shrink-0" />
                      ) : (
                        <FileIcon className="w-4 h-4 text-[#57534E] shrink-0" />
                      )}
                      <span className="font-mono-tech text-xs truncate">{row.path}</span>
                    </div>
                    {!row.dir && (
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono-tech text-[11px] text-[#57534E] tabular-nums">
                          {formatBytes(row.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleExtractZipEntry(row)}
                          className="px-2.5 py-1 text-xs font-semibold border border-[#1C1917] hover:bg-[#1C1917] hover:text-white cursor-pointer"
                        >
                          Extract
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 print-card p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
              Create New .ZIP Bundle
            </h2>
            <p className="text-sm text-[#57534E]">
              Select any files currently loaded in your studio session to compress into a single `.zip` archive.
            </p>
            <div className="space-y-2 max-h-60 overflow-auto border border-[#E2DCD5] p-3 bg-[#FAF8F5]">
              {studioFiles.length === 0 ? (
                <span className="text-xs text-[#57534E]">No files loaded in studio yet.</span>
              ) : (
                studioFiles.map((f) => {
                  const checked = bundleSelection.includes(f.id);
                  return (
                    <label key={f.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1">
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setBundleSelection((prev) =>
                              e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                            )
                          }
                        />
                        <span className="truncate font-medium">{f.name}</span>
                      </span>
                      <span className="font-mono-tech text-[11px] text-[#57534E] shrink-0">
                        {formatBytes(f.size)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <button
              type="button"
              disabled={bundleSelection.length === 0}
              onClick={handleBuildZipFromStudio}
              className="print-btn bg-[#15803D] text-white w-full py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Bundle {bundleSelection.length} File(s) into .ZIP</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: STRUCTURED DATA FORMATTER */}
      {activeTab === 'formatter' && (
        <div className="print-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
                JSON / CSV / XML / TXT Structured Formatter
              </h2>
              <p className="text-sm text-[#57534E]">
                Beautify, validate, and convert structured data instantaneously inside your browser.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => runFormatterAction('beautify-json')}
                className="px-3 py-1.5 text-xs font-semibold border border-[#1C1917] bg-[#FFFFFF] hover:bg-[#F3EFEA] cursor-pointer"
              >
                Beautify JSON
              </button>
              <button
                type="button"
                onClick={() => runFormatterAction('minify-json')}
                className="px-3 py-1.5 text-xs font-semibold border border-[#1C1917] bg-[#FFFFFF] hover:bg-[#F3EFEA] cursor-pointer"
              >
                Minify JSON
              </button>
              <button
                type="button"
                onClick={() => runFormatterAction('json-csv')}
                className="px-3 py-1.5 text-xs font-semibold border border-[#1C1917] bg-[#EA580C] text-white cursor-pointer"
              >
                JSON → CSV
              </button>
              <button
                type="button"
                onClick={() => runFormatterAction('csv-json')}
                className="px-3 py-1.5 text-xs font-semibold border border-[#1C1917] bg-[#1D4ED8] text-white cursor-pointer"
              >
                CSV → JSON
              </button>
              <button
                type="button"
                onClick={() => runFormatterAction('json-xml')}
                className="px-3 py-1.5 text-xs font-semibold border border-[#1C1917] bg-[#15803D] text-white cursor-pointer"
              >
                JSON → XML
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="fmt-input" className="block text-xs font-semibold text-[#1C1917]">
                Input Data (JSON, CSV, or Text)
              </label>
              <textarea
                id="fmt-input"
                value={formatterInput}
                onChange={(e) => setFormatterInput(e.target.value)}
                rows={12}
                className="w-full font-mono-tech text-xs bg-[#FAF8F5] border border-[#1C1917] p-3.5 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="fmt-output" className="block text-xs font-semibold text-[#1C1917]">
                  Formatted Output (.{formatterTargetExt})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyOutput}
                    className="text-xs font-semibold text-[#1C1917] inline-flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        new Blob([formatterOutput || formatterInput], { type: 'text/plain' }),
                        `kaghaz_formatted.${formatterTargetExt}`,
                      )
                    }
                    className="text-xs font-semibold text-[#EA580C] inline-flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                </div>
              </div>
              <textarea
                id="fmt-output"
                readOnly
                value={formatterOutput}
                placeholder="Click a conversion action above to generate formatted output…"
                rows={12}
                className="w-full font-mono-tech text-xs bg-[#FFFFFF] border border-[#1C1917] p-3.5 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
