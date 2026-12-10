import {useEffect, useMemo, useState} from 'react';
import {AlertCircle, ArrowLeft, CheckCircle2, Download, Loader2, X} from 'lucide-react';
import {
  buildPlainTextDocument,
  generateExportBlob,
  sanitizeExportFilename,
  triggerBlobDownload,
} from '../../services/speech/exporters';
import {computeCharCount, computeWordCount} from '../../services/speech/documentDb';
import type {ExportFormat, VoiceDocument} from '../../types/voice';

interface ExportPreviewModalProps {
  doc: VoiceDocument;
  format: ExportFormat;
  onClose: () => void;
}

const FORMAT_META: Record<
  ExportFormat,
  {label: string; mimeNote: string}
> = {
  txt: {
    label: 'TXT (UTF-8 Plain Text)',
    mimeNote: 'UTF-8 BOM encoded plain text preserving English & Devanagari characters.',
  },
  docx: {
    label: 'DOCX (Microsoft Word)',
    mimeNote: 'Structured OpenXML Word document preserving headings, lists, alignment & Unicode.',
  },
  pdf: {
    label: 'PDF (Embedded Unicode Fonts)',
    mimeNote: 'Paginated PDF with Noto Sans + Noto Sans Devanagari fonts for clean English & Hindi/Marathi rendering.',
  },
};

export function ExportPreviewModal({
  doc,
  format,
  onClose,
}: ExportPreviewModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>(format);
  const [filename, setFilename] = useState(() =>
    sanitizeExportFilename(doc.title, format),
  );
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  useEffect(() => {
    setFilename(sanitizeExportFilename(doc.title, selectedFormat));
    setExportError(null);
    setExportSuccess(null);
  }, [doc.title, selectedFormat]);

  const plainTextPreview = useMemo(() => buildPlainTextDocument(doc), [doc]);
  const words = useMemo(() => computeWordCount(doc.blocks), [doc.blocks]);
  const chars = useMemo(() => computeCharCount(doc.blocks), [doc.blocks]);

  const handleDownload = async () => {
    setExporting(true);
    setExportError(null);
    setExportSuccess(null);
    try {
      const blob = await generateExportBlob(doc, selectedFormat);
      if (!blob || blob.size === 0) {
        throw new Error('Generated export file is empty.');
      }
      const cleanName = sanitizeExportFilename(
        filename.replace(/\.(txt|docx|pdf)$/i, ''),
        selectedFormat,
      );
      const started = triggerBlobDownload(blob, cleanName);
      if (!started) {
        throw new Error('Browser download trigger is unavailable.');
      }
      setExportSuccess(
        `Downloaded ${cleanName} (${Math.max(1, Math.round(blob.size / 1024))} KB).`,
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Failed to generate export file.',
      );
    } finally {
      setExporting(false);
    }
  };

  let numberedCounter = 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-preview-title"
      className="voice-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="voice-modal-card flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl dark:border-[#272B33] dark:bg-[#14161A]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E4E4E7] px-5 py-4 dark:border-[#272B33]">
          <div>
            <h2
              id="export-preview-title"
              className="font-display text-base font-semibold text-[#111315] dark:text-[#F3F4F6]"
            >
              Export Preview
            </h2>
            <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Review your latest edited document content ({words} words · {chars} chars) before downloading
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export preview"
            className="rounded-lg p-1.5 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111315] dark:text-[#9CA3AF] dark:hover:bg-[#1D2026] dark:hover:text-[#F3F4F6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Configuration Controls */}
        <div className="grid grid-cols-1 gap-4 border-b border-[#E4E4E7] bg-[#F4F4F5]/60 px-5 py-3.5 sm:grid-cols-2 dark:border-[#272B33] dark:bg-[#0D0E11]/60">
          <div>
            <span className="block text-[11px] font-medium text-[#52525B] dark:text-[#9CA3AF]">
              Export Format
            </span>
            <div className="mt-1 flex items-center gap-1 rounded-lg bg-[#E4E4E7] p-1 dark:bg-[#1D2026]">
              {(['txt', 'docx', 'pdf'] as ExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSelectedFormat(fmt)}
                  className={`flex-1 rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors ${
                    selectedFormat === fmt
                      ? 'bg-[#FFFFFF] text-[#111315] shadow-sm dark:bg-[#272B33] dark:text-[#F3F4F6]'
                      : 'text-[#52525B] hover:text-[#111315] dark:text-[#9CA3AF]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="export-filename-input"
              className="block text-[11px] font-medium text-[#52525B] dark:text-[#9CA3AF]"
            >
              Download Filename
            </label>
            <input
              id="export-filename-input"
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs text-[#111315] dark:border-[#272B33] dark:bg-[#14161A] dark:text-[#F3F4F6]"
            />
          </div>
          <p className="sm:col-span-2 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
            {FORMAT_META[selectedFormat].label} · {FORMAT_META[selectedFormat].mimeNote}
          </p>
        </div>

        {/* Format-accurate Document Preview */}
        <div className="flex-1 overflow-y-auto bg-[#F4F4F5] p-5 dark:bg-[#0D0E11]">
          {selectedFormat === 'txt' ? (
            <pre
              data-testid="txt-export-preview"
              className="mx-auto max-w-2xl whitespace-pre-wrap rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-6 font-mono text-xs leading-relaxed text-[#111315] shadow-sm dark:border-[#272B33]"
            >
              {plainTextPreview}
            </pre>
          ) : (
            <div
              data-testid="styled-export-preview"
              className="mx-auto max-w-2xl rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-7 text-[#111315] shadow-sm dark:border-[#272B33]"
            >
              <h1 className="font-display text-2xl font-bold text-[#111315]">
                {doc.title.trim() || 'Untitled Voice Note'}
              </h1>
              <hr className="my-3 border-[#E4E4E7]" />

              <div
                className={
                  doc.paragraphSpacing === 'compact'
                    ? 'space-y-1.5'
                    : doc.paragraphSpacing === 'relaxed'
                      ? 'space-y-4'
                      : 'space-y-2.5'
                }
              >
                {doc.blocks.map((block) => {
                  const isNumbered = block.kind === 'numbered';
                  const numPrefix = isNumbered ? `${numberedCounter++}. ` : '';
                  if (!isNumbered) numberedCounter = 1;
                  const prefix = block.kind === 'bullet' ? '• ' : numPrefix;

                  const sizeClass =
                    block.kind === 'h1'
                      ? 'text-xl font-bold'
                      : block.kind === 'h2'
                        ? 'text-lg font-semibold'
                        : block.kind === 'h3'
                          ? 'text-base font-semibold'
                          : 'text-sm leading-relaxed';

                  const alignClass =
                    block.align === 'center'
                      ? 'text-center'
                      : block.align === 'right'
                        ? 'text-right'
                        : block.align === 'justify'
                          ? 'text-justify'
                          : 'text-left';

                  return (
                    <p
                      key={block.id}
                      className={`${sizeClass} ${alignClass} ${
                        block.bold ? 'font-bold' : ''
                      } ${block.italic ? 'italic' : ''} ${
                        block.underline ? 'underline' : ''
                      } ${
                        block.kind === 'bullet' || block.kind === 'numbered'
                          ? 'pl-4'
                          : ''
                      }`}
                    >
                      {prefix}
                      {block.text || '\u00A0'}
                    </p>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Status Feedback + Footer Actions */}
        <div className="border-t border-[#E4E4E7] px-5 py-3.5 dark:border-[#272B33]">
          {exportError && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-[#B83A3A]/40 bg-[#B83A3A]/10 px-3 py-2 text-xs text-[#B83A3A] dark:text-[#E05D5D]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}
          {exportSuccess && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-[#2E7D5B]/40 bg-[#2E7D5B]/10 px-3 py-2 text-xs text-[#2E7D5B] dark:text-[#4EAD82]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{exportSuccess}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] px-3.5 py-2 text-xs font-medium text-[#111315] hover:bg-[#F4F4F5] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Return to Editor
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C27814] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#A3620D] disabled:opacity-60 dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {exporting
                ? `Generating ${selectedFormat.toUpperCase()}...`
                : `Download ${selectedFormat.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
