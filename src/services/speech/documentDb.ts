import type {
  DocumentBlock,
  InputLanguage,
  OutputScript,
  VoiceDocument,
} from '../../types/voice';

const LEGACY_DB_NAME = 'masti-majja-hub_voice_studio_db';

let blockSeq = 1;

export function createBlockId(): string {
  return `blk-${Date.now().toString(36)}-${blockSeq++}`;
}

export function createDocumentId(): string {
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function computeWordCount(blocks: readonly DocumentBlock[]): number {
  let count = 0;
  for (const b of blocks) {
    const trimmed = b.text.trim();
    if (!trimmed) continue;
    count += trimmed.split(/\s+/).length;
  }
  return count;
}

export function computeCharCount(blocks: readonly DocumentBlock[]): number {
  let chars = 0;
  for (const b of blocks) {
    chars += b.text.length;
  }
  return chars;
}

export function blocksFromPlainText(text: string): DocumentBlock[] {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) {
    return [{id: createBlockId(), kind: 'paragraph', text: '', align: 'left'}];
  }
  return lines.map((line) => ({
    id: createBlockId(),
    kind: 'paragraph',
    text: line,
    align: 'left',
  }));
}

export function blocksToPlainText(blocks: readonly DocumentBlock[]): string {
  let numberedIdx = 1;
  return blocks
    .map((block) => {
      if (block.kind === 'numbered') {
        return `${numberedIdx++}. ${block.text}`;
      }
      numberedIdx = 1;
      if (block.kind === 'bullet') {
        return `• ${block.text}`;
      }
      return block.text;
    })
    .join('\n');
}

export function createBlankVoiceDocument(
  inputLanguage: InputLanguage = 'mixed',
  outputScript: OutputScript = 'mixed',
): VoiceDocument {
  const now = Date.now();
  return {
    id: createDocumentId(),
    title: 'Untitled Voice Document',
    createdAt: now,
    updatedAt: now,
    durationSec: 0,
    inputLanguage,
    outputScript,
    originalTranscript: '',
    convertedTranscript: '',
    blocks: [{id: createBlockId(), kind: 'paragraph', text: '', align: 'left'}],
    paragraphSpacing: 'normal',
    wordCount: 0,
  };
}

/**
 * Voice Studio is strictly session-only. Actively deletes any legacy IndexedDB
 * database created by earlier builds so old transcripts never remain on disk.
 */
export function purgeLegacyPersistentVoiceData(): void {
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase(LEGACY_DB_NAME);
    }
  } catch {
    // Ignore environments where indexedDB.deleteDatabase is restricted
  }
}
