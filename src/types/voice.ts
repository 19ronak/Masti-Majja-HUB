export type InputLanguage = 'auto' | 'en' | 'hi' | 'mr' | 'mixed';

export type OutputScript =
  | 'english'
  | 'hinglish'
  | 'devanagari_hindi'
  | 'devanagari_marathi'
  | 'roman_marathi'
  | 'mixed';

export type BlockKind =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'paragraph'
  | 'bullet'
  | 'numbered';

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

export type ParagraphSpacing = 'compact' | 'normal' | 'relaxed';

export interface DocumentBlock {
  id: string;
  kind: BlockKind;
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: TextAlignment;
}

export interface VoiceDocument {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  durationSec: number;
  inputLanguage: InputLanguage;
  outputScript: OutputScript;
  /** Verbatim recognized speech transcript; never overwritten by formatting or script changes */
  originalTranscript: string;
  /** Latest converted script representation */
  convertedTranscript: string;
  /** Latest edited structured document content (source for exports & autosave) */
  blocks: DocumentBlock[];
  paragraphSpacing: ParagraphSpacing;
  wordCount: number;
}

export type AutosaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

export type VoiceRecordingStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'paused'
  | 'processing'
  | 'finalizing'
  | 'complete'
  | 'not-permitted'
  | 'unavailable'
  | 'error';

export type ExportFormat = 'txt' | 'docx' | 'pdf';

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
}

export type SpeechEngineMode = 'hybrid' | 'server' | 'browser';

export interface TranscriptSegment {
  seq: number;
  text: string;
  timestampMs: number;
  engine: 'server' | 'browser';
  processingMs?: number;
  confidence?: number;
}

export interface FailedAudioChunk {
  seq: number;
  audioBase64: string;
  mimeType: string;
  inputLanguage: InputLanguage;
  outputScript: OutputScript;
  durationMs: number;
  error: string;
}
