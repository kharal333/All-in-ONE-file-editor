export type WorkspaceId = 'pdf' | 'image' | 'media' | 'inspector' | 'batch';

export type PdfSubTab = 'organizer' | 'splitter' | 'compressor' | 'converters';
export type ImageSubTab = 'heic' | 'bg-remove' | 'converter';
export type MediaSubTab = 'video' | 'audio';
export type InspectorSubTab = 'xray' | 'zip' | 'formatter';

export interface StudioFile {
  id: string;
  file: File;
  name: string;
  size: number;
  mimeType: string;
  extension: string;
  addedAt: number;
  source: 'upload' | 'paste' | 'sample';
  detectedWorkspace: WorkspaceId;
  detectedTab?: string;
}

export interface BatchItem {
  id: string;
  sourceFile: File;
  fileName: string;
  originalSize: number;
  targetFormat: string;
  workspace: WorkspaceId;
  status: 'queued' | 'processing' | 'done' | 'error';
  progress: number;
  outputBlob?: Blob;
  outputName?: string;
  outputSize?: number;
  errorMessage?: string;
}

export interface ToolRecommendation {
  workspace: WorkspaceId;
  tab: string;
  label: string;
  description: string;
  accent: 'cobalt' | 'terracotta' | 'plum' | 'sage' | 'ink';
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'info' | 'error';
  title: string;
  detail?: string;
}
