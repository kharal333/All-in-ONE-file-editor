import React from 'react';
import {
  FileText,
  Image as ImageIcon,
  Film,
  ScanSearch,
  Layers,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { WorkspaceId } from '../types/studio';

interface HeaderBarProps {
  activeWorkspace: WorkspaceId;
  onSelectWorkspace: (ws: WorkspaceId) => void;
  onTriggerFilePick: () => void;
  counts: Record<WorkspaceId, number>;
}

const WORKSPACES: Array<{
  id: WorkspaceId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}> = [
  { id: 'pdf', label: 'PDF Studio', shortLabel: 'PDF Studio', icon: FileText, accentClass: 'text-[#1D4ED8]' },
  { id: 'image', label: 'Image & HEIC', shortLabel: 'Image & HEIC', icon: ImageIcon, accentClass: 'text-[#EA580C]' },
  { id: 'media', label: 'Video & Audio', shortLabel: 'Video & Audio', icon: Film, accentClass: 'text-[#7E22CE]' },
  { id: 'inspector', label: 'X-Ray & ZIP', shortLabel: 'Inspector', icon: ScanSearch, accentClass: 'text-[#1C1917]' },
  { id: 'batch', label: 'Batch Queue', shortLabel: 'Batch Queue', icon: Layers, accentClass: 'text-[#15803D]' },
];

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeWorkspace,
  onSelectWorkspace,
  onTriggerFilePick,
  counts,
}) => {
  return (
    <>
      {/* 3-Zone Top Navigation Contract */}
      <header className="bg-[#FAF8F5] border-b border-[#E2DCD5]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onSelectWorkspace('pdf');
            }}
            className="font-editorial text-xl sm:text-2xl font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            Kaghaz &amp; Craft
          </a>

          <nav aria-label="Primary studio sections" className="hidden lg:flex items-center gap-6">
            {WORKSPACES.map((ws) => {
              const active = activeWorkspace === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => onSelectWorkspace(ws.id)}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1C1917] text-[#1C1917]'
                      : 'border-transparent text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {ws.shortLabel}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onTriggerFilePick}
              className="print-btn bg-[#EA580C] text-white px-4 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Open Files</span>
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Studio Strip + Horizontal Category Switcher with Live File Counts */}
      <div className="bg-[#F3EFEA] border-b border-[#E2DCD5]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 py-2.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs text-[#15803D] font-medium whitespace-nowrap shrink-0">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>100% Local Browser Engine</span>
            <span aria-hidden="true" className="text-[#57534E]">·</span>
            <span className="text-[#57534E]">Zero Cloud Uploads</span>
            <span aria-hidden="true" className="text-[#57534E] hidden sm:inline">·</span>
            <span className="text-[#57534E] hidden sm:inline font-mono-tech">Ctrl+V Ready</span>
          </div>

          <div
            role="tablist"
            aria-label="Workspace switcher"
            className="flex flex-wrap items-center gap-1.5"
          >
            {WORKSPACES.map((ws) => {
              const Icon = ws.icon;
              const active = activeWorkspace === ws.id;
              const count = counts[ws.id] || 0;
              return (
                <button
                  key={ws.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectWorkspace(ws.id)}
                  className={`px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FFFFFF] border-[#1C1917] text-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                      : 'bg-transparent border-transparent text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? ws.accentClass : ''}`} />
                  <span>{ws.label}</span>
                  <span className="font-mono-tech text-[11px] tabular-nums text-[#57534E]">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
};
