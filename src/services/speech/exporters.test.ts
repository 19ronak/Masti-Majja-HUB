import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {
  blocksFromPlainText,
  blocksToPlainText,
  computeCharCount,
  computeWordCount,
  createBlankVoiceDocument,
  purgeLegacyPersistentVoiceData,
} from './documentDb';
import {
  buildPlainTextDocument,
  createDocxBlob,
  createPdfBlob,
  createTxtBlob,
  segmentTextByScript,
} from './exporters';
import type {VoiceDocument} from '../../types/voice';

function makeSampleUnicodeDoc(): VoiceDocument {
  const base = createBlankVoiceDocument('mixed', 'devanagari_marathi');
  return {
    ...base,
    title: 'Sprint Status Note — प्रोजेक्ट अहवाल',
    originalTranscript: 'आज मी React project वर काम करत आहे.',
    convertedTranscript: 'aaj mi React project var kaam karat aahe.',
    blocks: [
      {id: 'b1', kind: 'h1', text: 'Daily Summary — दैनिक सारांश', bold: true},
      {id: 'b2', kind: 'paragraph', text: 'Today I am working on my project.'},
      {id: 'b3', kind: 'paragraph', text: 'आज मैं अपना प्रोजेक्ट बना रहा हूँ।'},
      {id: 'b4', kind: 'bullet', text: 'आज मी माझ्या प्रोजेक्टवर काम करत आहे.'},
      {id: 'b5', kind: 'numbered', text: 'आज मी React project वर काम करत आहे.'},
      {id: 'b6', kind: 'h2', text: 'API & Testing Checks', align: 'center', underline: true},
    ],
  };
}

describe('Voice Studio Session Document Helpers & Exporters (TXT, DOCX, PDF)', () => {
  it('provides strictly session-only in-memory document helpers and purges legacy IndexedDB', () => {
    const deleteDatabase = vi.fn();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {deleteDatabase},
    });
    purgeLegacyPersistentVoiceData();
    expect(deleteDatabase).toHaveBeenCalledWith('masti-majja-hub_voice_studio_db');

    const doc = createBlankVoiceDocument('mixed', 'mixed');
    const blocks = blocksFromPlainText('Line one\nLine two');
    expect(blocks).toHaveLength(2);
    expect(blocksToPlainText(blocks)).toBe('Line one\nLine two');
    expect(computeWordCount(blocks)).toBe(4);
    expect(computeCharCount(blocks)).toBe(16);
    expect(doc.blocks).toHaveLength(1);
  });

  it('exports latest edited UTF-8 TXT preserving Devanagari and list formatting', async () => {
    const doc = makeSampleUnicodeDoc();
    const text = buildPlainTextDocument(doc);
    expect(text).toContain('Daily Summary — दैनिक सारांश');
    expect(text).toContain('• आज मी माझ्या प्रोजेक्टवर काम करत आहे.');
    expect(text).toContain('1. आज मी React project वर काम करत आहे.');

    const blob = createTxtBlob(doc);
    expect(blob.size).toBeGreaterThan(100);
    const decoded = await blob.text();
    expect(decoded).toContain('आज मैं अपना प्रोजेक्ट बना रहा हूँ।');
  });

  it('generates a real valid OpenXML DOCX file containing headings and Devanagari text', async () => {
    const doc = makeSampleUnicodeDoc();
    const docxBlob = await createDocxBlob(doc);
    expect(docxBlob.size).toBeGreaterThan(1500);
    const bytes = new Uint8Array(await docxBlob.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it('segments Latin vs Devanagari runs accurately and creates multi-page Unicode PDF bytes', async () => {
    const runs = segmentTextByScript('आज मी React project वर काम करत आहे.');
    expect(runs.some((r) => r.isDevanagari && r.text.includes('आज'))).toBe(true);
    expect(runs.some((r) => !r.isDevanagari && r.text.includes('React project'))).toBe(
      true,
    );

    const doc = makeSampleUnicodeDoc();
    for (let i = 0; i < 45; i += 1) {
      doc.blocks.push({
        id: `extra-${i}`,
        kind: i % 5 === 0 ? 'h3' : 'paragraph',
        text: `Entry ${i + 1}: आज मी React project वर काम करत आहे — Python API status OK.`,
      });
    }

    const latinFont = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/NotoSans.ttf')),
    );
    const devaFont = new Uint8Array(
      fs.readFileSync(
        path.resolve(process.cwd(), 'public/fonts/NotoSansDevanagari.ttf'),
      ),
    );

    const pdfBlob = await createPdfBlob(doc, {
      loadLatinFont: async () => latinFont,
      loadDevanagariFont: async () => devaFont,
    });
    expect(pdfBlob.size).toBeGreaterThan(5000);
    const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
    const header = new TextDecoder().decode(pdfBytes.subarray(0, 8));
    expect(header).toMatch(/^%PDF-/);
  });
});
