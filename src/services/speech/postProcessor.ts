import {createBlockId} from './documentDb';
import type {DocumentBlock} from '../../types/voice';

const CANONICAL_TECHNICAL_TERMS: Record<string, string> = {
  api: 'API',
  apis: 'APIs',
  react: 'React',
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  json: 'JSON',
  sql: 'SQL',
  nosql: 'NoSQL',
  ai: 'AI',
  ml: 'ML',
  cnn: 'CNN',
  onnx: 'ONNX',
  mediapipe: 'MediaPipe',
  opencv: 'OpenCV',
  pytorch: 'PyTorch',
  tensorflow: 'TensorFlow',
  vite: 'Vite',
  vitest: 'Vitest',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  express: 'Express',
  npm: 'npm',
  git: 'Git',
  github: 'GitHub',
  docker: 'Docker',
  kubernetes: 'Kubernetes',
  aws: 'AWS',
  gcp: 'GCP',
  azure: 'Azure',
  firebase: 'Firebase',
  indexeddb: 'IndexedDB',
  webrtc: 'WebRTC',
  webgl: 'WebGL',
  wasm: 'WASM',
  webassembly: 'WebAssembly',
  http: 'HTTP',
  https: 'HTTPS',
  rest: 'REST',
  graphql: 'GraphQL',
  ui: 'UI',
  ux: 'UX',
  sdk: 'SDK',
  cli: 'CLI',
  cpu: 'CPU',
  gpu: 'GPU',
  ram: 'RAM',
  fps: 'FPS',
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
  csv: 'CSV',
  svg: 'SVG',
  png: 'PNG',
  'Masti मज्जा HUB': 'Masti मज्जा HUB',
  'voice studio': 'Voice Studio',
  'machine learning': 'Machine Learning',
  'computer vision': 'Computer Vision',
};

const MULTI_WORD_TECH_PATTERNS: Array<[RegExp, string]> = [
  [/\bmachine\s+learning\b/gi, 'Machine Learning'],
  [/\bcomputer\s+vision\b/gi, 'Computer Vision'],
  [/\bnode\s*js\b/gi, 'Node.js'],
  [/\btype\s*script\b/gi, 'TypeScript'],
  [/\bjava\s*script\b/gi, 'JavaScript'],
  [/\bvision\s*lab\b/gi, 'Masti मज्जा HUB'],
];

/**
 * Restores canonical capitalization of Latin technical terms inside monolingual
 * or mixed Hindi/Marathi + English speech without translating any words.
 */
export function normalizeTechnicalTerms(text: string): string {
  if (!text) return '';
  let result = text;
  for (const [pattern, replacement] of MULTI_WORD_TECH_PATTERNS) {
    result = result.replace(pattern, replacement);
  }

  return result.replace(/\b[A-Za-z][A-Za-z0-9.+#-]{1,}\b/g, (word) => {
    const canonical = CANONICAL_TECHNICAL_TERMS[word.toLowerCase()];
    return canonical ?? word;
  });
}

/**
 * Normalizes spacing, mixed Devanagari/Latin punctuation, and trims redundant whitespace.
 */
export function postProcessTranscript(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/\r\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;!?।])/g, '$1');

  text = normalizeTechnicalTerms(text);

  // Add missing space after punctuation, but NEVER split dotted technical names like Node.js or .tsx/.py
  text = text.replace(
    /([,;!?।]|\.(?!js\b|ts\b|tsx\b|jsx\b|py\b|css\b|html\b|json\b|md\b))([^\s\d"'”’)\]}।])/gi,
    '$1 $2',
  );

  // Capitalize standalone lowercase Latin letter after sentence boundary (skip after dotted JS names)
  text = text.replace(
    /(^|[!?।]\s+|(?<!Node|Next|Vue|React)\.\s+)([a-z])/g,
    (_, prefix: string, ch: string) => {
      return `${prefix}${ch.toUpperCase()}`;
    },
  );

  return normalizeTechnicalTerms(text).trim();
}

function normalizeTokenForOverlap(tok: string): string {
  return tok
    .toLowerCase()
    .replace(/^[.,!?;:"'()[\]{}।]+|[.,!?;:"'()[\]{}।]+$/g, '');
}

/**
 * Joins an incoming finalized chunk onto an existing transcript while removing
 * 1..6 overlapping boundary words produced by 0.45s forced-split overlap capture.
 */
export function mergeTranscriptChunk(
  existingTranscript: string,
  incomingRaw: string,
): {merged: string; addedSegment: string} {
  const cleanedIncoming = postProcessTranscript(incomingRaw);
  if (!cleanedIncoming) {
    return {merged: existingTranscript, addedSegment: ''};
  }
  const existingTrimmed = existingTranscript.trim();
  if (!existingTrimmed) {
    return {merged: cleanedIncoming, addedSegment: cleanedIncoming};
  }

  const prevTokens = existingTrimmed.split(/\s+/);
  const nextTokens = cleanedIncoming.split(/\s+/);
  const maxCheck = Math.min(6, prevTokens.length, nextTokens.length);

  let overlapLen = 0;
  for (let k = maxCheck; k >= 1; k -= 1) {
    let allMatch = true;
    for (let j = 0; j < k; j += 1) {
      const a = normalizeTokenForOverlap(prevTokens[prevTokens.length - k + j]);
      const b = normalizeTokenForOverlap(nextTokens[j]);
      if (!a || !b || a !== b) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      overlapLen = k;
      break;
    }
  }

  const uniqueNextTokens = overlapLen > 0 ? nextTokens.slice(overlapLen) : nextTokens;
  if (uniqueNextTokens.length === 0) {
    return {merged: existingTranscript, addedSegment: ''};
  }

  const addedSegment = uniqueNextTokens.join(' ');
  const sep = /[\s]$/.test(existingTrimmed) ? '' : ' ';
  return {
    merged: `${existingTrimmed}${sep}${addedSegment}`,
    addedSegment,
  };
}

/**
 * Appends newly recognized text cleanly into the structured editor blocks WITHOUT
 * regenerating existing block IDs or stripping headings/bold/italic/alignment formatting.
 */
export function appendTranscriptToBlocks(
  existingBlocks: readonly DocumentBlock[],
  convertedPiece: string,
): DocumentBlock[] {
  const piece = convertedPiece.trim();
  if (!piece) {
    return existingBlocks.length > 0
      ? [...existingBlocks]
      : [{id: createBlockId(), kind: 'paragraph', text: '', align: 'left'}];
  }

  const paragraphs = piece
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (existingBlocks.length === 0) {
    return paragraphs.map((text) => ({
      id: createBlockId(),
      kind: 'paragraph',
      text,
      align: 'left',
    }));
  }

  const next = existingBlocks.map((b) => ({...b}));
  const lastIdx = next.length - 1;
  const last = next[lastIdx];

  if (next.length === 1 && last.text.trim() === '') {
    next[0] = {
      ...last,
      text: paragraphs[0],
    };
    for (let i = 1; i < paragraphs.length; i += 1) {
      next.push({
        id: createBlockId(),
        kind: 'paragraph',
        text: paragraphs[i],
        align: 'left',
      });
    }
    return next;
  }

  const firstPara = paragraphs[0];
  next[lastIdx] = {
    ...last,
    text: last.text.trim() ? `${last.text.trimEnd()} ${firstPara}` : firstPara,
  };

  for (let i = 1; i < paragraphs.length; i += 1) {
    next.push({
      id: createBlockId(),
      kind: 'paragraph',
      text: paragraphs[i],
      align: 'left',
    });
  }

  return next;
}
