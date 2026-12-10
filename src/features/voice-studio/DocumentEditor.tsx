import {memo, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bold,
  Copy,
  Download,
  Eraser,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  blocksToPlainText,
  computeCharCount,
  computeWordCount,
  createBlockId,
} from '../../services/speech/documentDb';
import type {
  BlockKind,
  DocumentBlock,
  ExportFormat,
  VoiceDocument,
} from '../../types/voice';

interface DocumentEditorProps {
  doc: VoiceDocument;
  onChangeDoc: (updater: (prev: VoiceDocument) => VoiceDocument) => void;
  onRequestExport: (format: ExportFormat) => void;
}

export const DocumentEditor = memo(function DocumentEditor({
  doc,
  onChangeDoc,
  onRequestExport,
}: DocumentEditorProps) {
  const [activeBlockId, setActiveBlockId] = useState<string>(
    () => doc.blocks[0]?.id ?? '',
  );
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [historyCounts, setHistoryCounts] = useState({undo: 0, redo: 0});

  const undoStackRef = useRef<DocumentBlock[][]>([]);
  const redoStackRef = useRef<DocumentBlock[][]>([]);
  const lastDocIdRef = useRef(doc.id);

  const syncHistoryCounts = () => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  };

  useEffect(() => {
    if (lastDocIdRef.current !== doc.id) {
      lastDocIdRef.current = doc.id;
      undoStackRef.current = [];
      redoStackRef.current = [];
      syncHistoryCounts();
      setActiveBlockId(doc.blocks[0]?.id ?? '');
    } else if (!doc.blocks.some((b) => b.id === activeBlockId)) {
      setActiveBlockId(doc.blocks[0]?.id ?? '');
    }
  }, [doc.id, doc.blocks, activeBlockId]);

  const activeBlock =
    doc.blocks.find((b) => b.id === activeBlockId) ?? doc.blocks[0];

  const wordCount = useMemo(() => computeWordCount(doc.blocks), [doc.blocks]);
  const charCount = useMemo(() => computeCharCount(doc.blocks), [doc.blocks]);

  const commitBlocks = (nextBlocks: DocumentBlock[]) => {
    undoStackRef.current = [
      ...undoStackRef.current.slice(-59),
      doc.blocks.map((b) => ({...b})),
    ];
    redoStackRef.current = [];
    syncHistoryCounts();
    onChangeDoc((prev) => ({
      ...prev,
      blocks: nextBlocks,
      updatedAt: Date.now(),
    }));
  };

  const handleUndo = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(doc.blocks.map((b) => ({...b})));
    syncHistoryCounts();
    onChangeDoc((curr) => ({...curr, blocks: prev, updatedAt: Date.now()}));
  };

  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(doc.blocks.map((b) => ({...b})));
    syncHistoryCounts();
    onChangeDoc((curr) => ({...curr, blocks: next, updatedAt: Date.now()}));
  };

  const updateActiveBlock = (patch: Partial<DocumentBlock>) => {
    if (!activeBlock) return;
    commitBlocks(
      doc.blocks.map((b) => (b.id === activeBlock.id ? {...b, ...patch} : b)),
    );
  };

  const handleTextChange = (blockId: string, value: string) => {
    commitBlocks(
      doc.blocks.map((b) => (b.id === blockId ? {...b, text: value} : b)),
    );
  };

  const addBlockAfter = (afterId?: string) => {
    const newBlk: DocumentBlock = {
      id: createBlockId(),
      kind: 'paragraph',
      text: '',
      align: 'left',
    };
    const idx = afterId
      ? doc.blocks.findIndex((b) => b.id === afterId)
      : doc.blocks.length - 1;
    const next = [...doc.blocks];
    next.splice(idx + 1, 0, newBlk);
    commitBlocks(next);
    setActiveBlockId(newBlk.id);
  };

  const removeBlock = (blockId: string) => {
    if (doc.blocks.length <= 1) {
      commitBlocks([{...doc.blocks[0], text: '', kind: 'paragraph'}]);
      return;
    }
    const idx = doc.blocks.findIndex((b) => b.id === blockId);
    const next = doc.blocks.filter((b) => b.id !== blockId);
    commitBlocks(next);
    const fallback = next[Math.max(0, idx - 1)] ?? next[0];
    setActiveBlockId(fallback?.id ?? '');
  };

  const handleCopyAll = async () => {
    const text = blocksToPlainText(doc.blocks);
    try {
      await navigator.clipboard?.writeText(text);
      setCopyMessage('Copied document text to clipboard');
      setTimeout(() => setCopyMessage(null), 1800);
    } catch {
      setCopyMessage('Copy unavailable in this browser context');
      setTimeout(() => setCopyMessage(null), 2200);
    }
  };

  const handleReplaceFirst = () => {
    if (!findQuery) return;
    let replaced = false;
    const nextBlocks = doc.blocks.map((b) => {
      if (replaced) return b;
      const idx = b.text.indexOf(findQuery);
      if (idx === -1) return b;
      replaced = true;
      return {
        ...b,
        text:
          b.text.slice(0, idx) +
          replaceText +
          b.text.slice(idx + findQuery.length),
      };
    });
    if (replaced) {
      commitBlocks(nextBlocks);
    }
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const nextBlocks = doc.blocks.map((b) => ({
      ...b,
      text: b.text.split(findQuery).join(replaceText),
    }));
    commitBlocks(nextBlocks);
  };

  const matchCount = useMemo(() => {
    if (!findQuery) return 0;
    return doc.blocks.reduce(
      (acc, b) => acc + Math.max(0, b.text.split(findQuery).length - 1),
      0,
    );
  }, [doc.blocks, findQuery]);

  let numberedIndex = 1;

  return (
    <div
      aria-label="Document Editor"
      className="flex flex-col rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#272B33] dark:bg-[#14161A]"
    >
      {/* Document Title + Direct Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3 dark:border-[#272B33]">
        <input
          type="text"
          value={doc.title}
          onChange={(e) =>
            onChangeDoc((prev) => ({
              ...prev,
              title: e.target.value,
              updatedAt: Date.now(),
            }))
          }
          aria-label="Document title"
          placeholder="Document title..."
          className="min-w-[200px] flex-1 bg-transparent font-display text-base font-semibold text-[#111315] outline-none placeholder:text-[#71717A] dark:text-[#F3F4F6]"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#111315] transition-colors hover:bg-[#F4F4F5] whitespace-nowrap dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Copy
          </button>

          {(
            [
              {fmt: 'txt', label: 'Download TXT'},
              {fmt: 'docx', label: 'Download DOCX'},
              {fmt: 'pdf', label: 'Download PDF'},
            ] as Array<{fmt: ExportFormat; label: string}>
          ).map(({fmt, label}) => (
            <button
              key={fmt}
              type="button"
              onClick={() => onRequestExport(fmt)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-semibold text-[#111315] transition-colors hover:bg-[#F4F4F5] whitespace-nowrap shrink-0 dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
            >
              <Download
                className="h-3.5 w-3.5 text-[#C27814] dark:text-[#E5A032]"
                aria-hidden="true"
              />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Focused Practical Formatting Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E4E4E7] bg-[#F4F4F5]/70 px-4 py-2 text-xs dark:border-[#272B33] dark:bg-[#0D0E11]/70">
        <div className="flex items-center gap-0.5 border-r border-[#E4E4E7] pr-2 dark:border-[#272B33]">
          {(
            [
              {kind: 'paragraph', icon: Pilcrow, label: 'Paragraph'},
              {kind: 'h1', icon: Heading1, label: 'Heading 1'},
              {kind: 'h2', icon: Heading2, label: 'Heading 2'},
              {kind: 'h3', icon: Heading3, label: 'Heading 3'},
              {kind: 'bullet', icon: List, label: 'Bullet list'},
              {kind: 'numbered', icon: ListOrdered, label: 'Numbered list'},
            ] as Array<{kind: BlockKind; icon: typeof Pilcrow; label: string}>
          ).map(({kind, icon: Icon, label}) => (
            <button
              key={kind}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={activeBlock?.kind === kind}
              onClick={() => updateActiveBlock({kind})}
              className={`rounded p-1.5 transition-colors ${
                activeBlock?.kind === kind
                  ? 'bg-[#C27814] text-white dark:bg-[#E5A032] dark:text-[#0D0E11]'
                  : 'text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#111315] dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5 border-r border-[#E4E4E7] pr-2 dark:border-[#272B33]">
          <button
            type="button"
            aria-label="Bold"
            title="Bold"
            aria-pressed={Boolean(activeBlock?.bold)}
            onClick={() => updateActiveBlock({bold: !activeBlock?.bold})}
            className={`rounded p-1.5 transition-colors ${
              activeBlock?.bold
                ? 'bg-[#C27814] text-white dark:bg-[#E5A032] dark:text-[#0D0E11]'
                : 'text-[#52525B] hover:bg-[#E4E4E7] dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]'
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Italic"
            title="Italic"
            aria-pressed={Boolean(activeBlock?.italic)}
            onClick={() => updateActiveBlock({italic: !activeBlock?.italic})}
            className={`rounded p-1.5 transition-colors ${
              activeBlock?.italic
                ? 'bg-[#C27814] text-white dark:bg-[#E5A032] dark:text-[#0D0E11]'
                : 'text-[#52525B] hover:bg-[#E4E4E7] dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]'
            }`}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5 border-r border-[#E4E4E7] pr-2 dark:border-[#272B33]">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyCounts.undo === 0}
            aria-label="Undo edit"
            title="Undo (Ctrl+Z)"
            className="rounded p-1.5 text-[#52525B] hover:bg-[#E4E4E7] disabled:opacity-40 dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyCounts.redo === 0}
            aria-label="Redo edit"
            title="Redo (Ctrl+Y)"
            className="rounded p-1.5 text-[#52525B] hover:bg-[#E4E4E7] disabled:opacity-40 dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setShowFindReplace((v) => !v)}
            aria-expanded={showFindReplace}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#111315] whitespace-nowrap dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]"
          >
            <Search className="h-3 w-3" />
            Find &amp; Replace
          </button>
          <button
            type="button"
            onClick={() => addBlockAfter(activeBlock?.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#111315] whitespace-nowrap dark:text-[#9CA3AF] dark:hover:bg-[#1D2026]"
          >
            <Plus className="h-3 w-3" />
            Paragraph
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#B83A3A] hover:bg-[#B83A3A]/10 whitespace-nowrap dark:text-[#E05D5D]"
          >
            <Eraser className="h-3 w-3" />
            Clear Editor
          </button>
        </div>
      </div>

      {/* Find & Replace Bar */}
      {showFindReplace && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#E4E4E7] bg-[#F4F4F5] px-4 py-2 text-xs dark:border-[#272B33] dark:bg-[#1D2026]">
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            aria-label="Find text"
            placeholder="Find text (Unicode supported)..."
            className="min-w-[150px] flex-1 rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            aria-label="Replace with text"
            placeholder="Replace with..."
            className="min-w-[150px] flex-1 rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]"
          />
          <span className="font-mono text-[11px] tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
            {matchCount} matches
          </span>
          <button
            type="button"
            disabled={!findQuery || matchCount === 0}
            onClick={handleReplaceFirst}
            className="rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 font-medium text-[#111315] hover:bg-[#F4F4F5] disabled:opacity-45 dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]"
          >
            Replace
          </button>
          <button
            type="button"
            disabled={!findQuery || matchCount === 0}
            onClick={handleReplaceAll}
            className="rounded bg-[#C27814] px-3 py-1 font-semibold text-white hover:bg-[#A3620D] disabled:opacity-45 dark:bg-[#E5A032] dark:text-[#0D0E11]"
          >
            Replace All
          </button>
        </div>
      )}

      {copyMessage && (
        <div className="border-b border-[#2E7D5B]/30 bg-[#2E7D5B]/10 px-4 py-1.5 text-xs text-[#2E7D5B] dark:text-[#4EAD82]">
          {copyMessage}
        </div>
      )}

      {/* Document Content Blocks */}
      <div className="min-h-[240px] space-y-2.5 p-4">
        {doc.blocks.map((block) => {
          const isNumbered = block.kind === 'numbered';
          const gutter = isNumbered
            ? `${numberedIndex++}.`
            : block.kind === 'bullet'
              ? '•'
              : '';
          if (!isNumbered) numberedIndex = 1;

          const typographyClass =
            block.kind === 'h1'
              ? 'font-display text-2xl font-bold'
              : block.kind === 'h2'
                ? 'font-display text-xl font-semibold'
                : block.kind === 'h3'
                  ? 'font-display text-base font-semibold'
                  : 'text-[15px] leading-relaxed';

          return (
            <div
              key={block.id}
              className={`group flex items-start gap-2 rounded-lg border px-3 py-2 transition-colors ${
                activeBlock?.id === block.id
                  ? 'border-[#C27814]/50 bg-[#F4F4F5]/40 dark:border-[#E5A032]/50 dark:bg-[#1D2026]/40'
                  : 'border-transparent hover:border-[#E4E4E7] dark:hover:border-[#272B33]'
              }`}
            >
              {gutter && (
                <span className="mt-0.5 w-6 shrink-0 select-none font-mono text-sm text-[#C27814] dark:text-[#E5A032]">
                  {gutter}
                </span>
              )}
              <textarea
                rows={Math.max(
                  1,
                  Math.min(10, Math.ceil(Math.max(1, block.text.length) / 72)),
                )}
                value={block.text}
                onFocus={() => setActiveBlockId(block.id)}
                onChange={(e) => handleTextChange(block.id, e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                    e.preventDefault();
                    if (e.shiftKey) handleRedo();
                    else handleUndo();
                    return;
                  }
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                    e.preventDefault();
                    handleRedo();
                    return;
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    addBlockAfter(block.id);
                  } else if (
                    e.key === 'Backspace' &&
                    block.text === '' &&
                    doc.blocks.length > 1
                  ) {
                    e.preventDefault();
                    removeBlock(block.id);
                  }
                }}
                placeholder="Click Generate Document above after recording, or type/edit directly here..."
                aria-label="Document block content"
                className={`w-full resize-none bg-transparent text-[#111315] outline-none placeholder:text-[#71717A] dark:text-[#F3F4F6] ${typographyClass} ${
                  block.bold ? 'font-bold' : ''
                } ${block.italic ? 'italic' : ''}`}
              />
              {doc.blocks.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeBlock(block.id)}
                  aria-label="Delete block"
                  className="mt-1 shrink-0 rounded p-1 text-[#71717A] opacity-0 transition-opacity hover:text-[#B83A3A] group-hover:opacity-100 focus:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Document Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E4E7] px-4 py-2.5 text-[11px] text-[#52525B] dark:border-[#272B33] dark:text-[#9CA3AF]">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span data-testid="editor-word-count">{wordCount} words</span>
          <span aria-hidden="true">·</span>
          <span data-testid="editor-char-count">{charCount} characters</span>
        </div>
        <span>Session-only document · Enter adds paragraph · Ctrl+Z/Y undo &amp; redo</span>
      </div>

      {/* Clear Editor Confirmation */}
      {confirmClear && (
        <div
          role="dialog"
          aria-modal="true"
          className="voice-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="voice-modal-card w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-xl dark:border-[#272B33] dark:bg-[#14161A]">
            <h3 className="font-display text-base font-semibold text-[#111315] dark:text-[#F3F4F6]">
              Clear edited document?
            </h3>
            <p className="mt-2 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Your spoken transcript in Step 3 remains intact so you can regenerate anytime.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-[#E4E4E7] px-3 py-1.5 text-xs font-medium text-[#111315] dark:border-[#272B33] dark:text-[#F3F4F6]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  commitBlocks([
                    {id: createBlockId(), kind: 'paragraph', text: '', align: 'left'},
                  ]);
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-[#B83A3A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Confirm Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
