import type {InputLanguage, OutputScript} from '../../types/voice';

/**
 * Technical / framework / domain tokens preserved in Latin script during
 * Roman-to-Devanagari or mixed-script transliteration (never mistransliterated
 * or translated).
 */
export const PRESERVED_TECHNICAL_TERMS = new Set<string>([
  'api',
  'apis',
  'react',
  'python',
  'javascript',
  'typescript',
  'html',
  'css',
  'scss',
  'json',
  'sql',
  'nosql',
  'ai',
  'ml',
  'cnn',
  'onnx',
  'mediapipe',
  'opencv',
  'pytorch',
  'tensorflow',
  'vite',
  'vitest',
  'node',
  'nodejs',
  'express',
  'npm',
  'git',
  'github',
  'docker',
  'kubernetes',
  'cloud',
  'aws',
  'gcp',
  'azure',
  'firebase',
  'indexeddb',
  'webrtc',
  'webgl',
  'wasm',
  'webassembly',
  'http',
  'https',
  'rest',
  'graphql',
  'ui',
  'ux',
  'sdk',
  'cli',
  'cpu',
  'gpu',
  'ram',
  'fps',
  'pdf',
  'docx',
  'txt',
  'csv',
  'svg',
  'png',
  'Masti मज्जा HUB',
  'project',
  'server',
  'client',
  'database',
  'frontend',
  'backend',
  'fullstack',
  'component',
  'components',
  'hook',
  'hooks',
  'module',
  'function',
  'async',
  'await',
  'browser',
  'webcam',
  'microphone',
  'framework',
  'app',
  'code',
  'bug',
  'deploy',
  'deployment',
  'test',
  'tests',
  'testing',
  'complete',
  'completed',
  'working',
  'status',
  'debug',
  'feature',
  'features',
  'release',
  'sprint',
  'commit',
  'branch',
  'dashboard',
  'canvas',
  'studio',
  'machine',
  'learning',
  'computer',
  'vision',
  'deep',
  'neural',
  'network',
  'model',
  'models',
  'latency',
  'endpoint',
  'endpoints',
  'token',
  'tokens',
  'schema',
  'query',
  'render',
  'state',
  'props',
  'build',
  'bundle',
  'module',
  'voice',
  'audio',
  'export',
]);

const HINDI_ROMAN_TO_DEVANAGARI_LEXICON: Record<string, string> = {
  aaj: 'आज',
  kal: 'कल',
  abhi: 'अभी',
  main: 'मैं',
  mai: 'मैं',
  mein: 'में',
  me: 'में',
  hum: 'हम',
  tum: 'तुम',
  aap: 'आप',
  woh: 'वह',
  yeh: 'यह',
  ye: 'ये',
  apna: 'अपना',
  apne: 'अपने',
  apni: 'अपनी',
  mera: 'मेरा',
  meri: 'मेरी',
  mere: 'मेरे',
  hamara: 'हमारा',
  uska: 'उसका',
  uske: 'उसके',
  uski: 'उसकी',
  kaam: 'काम',
  kam: 'कम',
  bana: 'बना',
  raha: 'रहा',
  rahi: 'रही',
  rahe: 'रहे',
  kar: 'कर',
  karna: 'करना',
  karta: 'करता',
  karti: 'करती',
  karte: 'करते',
  karunga: 'करूंगा',
  karoonga: 'करूंगा',
  karega: 'करेगा',
  karenge: 'करेंगे',
  hoon: 'हूँ',
  hu: 'हूँ',
  hai: 'है',
  hain: 'हैं',
  tha: 'था',
  thi: 'थी',
  the: 'थे',
  ho: 'हो',
  hoga: 'होगा',
  par: 'पर',
  aur: 'और',
  ya: 'या',
  lekin: 'लेकिन',
  kyunki: 'क्योंकि',
  kya: 'क्या',
  kaise: 'कैसे',
  kyon: 'क्यों',
  kab: 'कब',
  kahan: 'कहाँ',
  kaun: 'कौन',
  ka: 'का',
  ki: 'की',
  ke: 'के',
  ko: 'को',
  se: 'से',
  ne: 'ने',
  nahi: 'नहीं',
  nahin: 'नहीं',
  haan: 'हाँ',
  theek: 'ठीक',
  accha: 'अच्छा',
  achha: 'अच्छा',
  bohot: 'बहुत',
  bahut: 'बहुत',
  naya: 'नया',
  nayi: 'नई',
  naye: 'नए',
  namaste: 'नमस्ते',
  dhanyawad: 'धन्यवाद',
  shukriya: 'शुक्रिया',
  samajh: 'समझ',
  batao: 'बताओ',
  dekho: 'देखो',
  likho: 'लिखो',
  padho: 'पढ़ो',
  samay: 'समय',
  din: 'दिन',
  raat: 'रात',
  ghar: 'घर',
  dost: 'दोस्त',
  saath: 'साथ',
  liye: 'लिए',
  baad: 'बाद',
  pehle: 'पहले',
};

const MARATHI_ROMAN_TO_DEVANAGARI_LEXICON: Record<string, string> = {
  ...HINDI_ROMAN_TO_DEVANAGARI_LEXICON,
  mi: 'मी',
  mee: 'मी',
  amhi: 'आम्ही',
  aamhi: 'आम्ही',
  tumhi: 'तुम्ही',
  to: 'तो',
  ti: 'ती',
  te: 'ते',
  tya: 'त्या',
  majha: 'माझा',
  majhi: 'माझी',
  majhe: 'माझे',
  majhya: 'माझ्या',
  amchya: 'आमच्या',
  tumchya: 'तुमच्या',
  ahe: 'आहे',
  aahe: 'आहे',
  ahet: 'आहेत',
  aahet: 'आहेत',
  ahes: 'आहेस',
  hota: 'होता',
  hoti: 'होती',
  hote: 'होते',
  nahi: 'नाही',
  naahi: 'नाही',
  ho: 'हो',
  hoy: 'होय',
  ani: 'आणि',
  aani: 'आणि',
  pan: 'पण',
  ki: 'की',
  var: 'वर',
  war: 'वर',
  madhe: 'मध्ये',
  madhye: 'मध्ये',
  sathi: 'साठी',
  kade: 'कडे',
  karat: 'करत',
  karto: 'करतो',
  karte: 'करते',
  kartoy: 'करतोय',
  kele: 'केले',
  kela: 'केला',
  keli: 'केली',
  chhan: 'छान',
  khup: 'खूप',
  khoop: 'खूप',
  kay: 'काय',
  kaay: 'काय',
  kase: 'कसे',
  kasa: 'कसा',
  kashi: 'कशी',
  kuthe: 'कुठे',
  kevha: 'केव्हा',
  kon: 'कोण',
  namaskar: 'नमस्कार',
  dhanyawad: 'धन्यवाद',
  abhari: 'आभारी',
  bhari: 'भारी',
  barobar: 'बरोबर',
  naveen: 'नवीन',
  navin: 'नवीन',
  junaa: 'जुना',
  bol: 'बोल',
  sang: 'सांग',
  bagh: 'बघ',
  projectvar: 'प्रोजेक्टवर',
  projectmadhe: 'प्रोजेक्टमध्ये',
};

const DEVANAGARI_WORD_OVERRIDES_HINDI: Record<string, string> = {
  'आज': 'aaj',
  'मैं': 'main',
  'अपना': 'apna',
  'अपने': 'apne',
  'अपनी': 'apni',
  'प्रोजेक्ट': 'project',
  'बना': 'bana',
  'रहा': 'raha',
  'रही': 'rahi',
  'रहे': 'rahe',
  'हूँ': 'hoon',
  'हूं': 'hoon',
  'है': 'hai',
  'हैं': 'hain',
  'में': 'mein',
  'और': 'aur',
  'नहीं': 'nahi',
  'क्या': 'kya',
  'क्यों': 'kyon',
  'कैसे': 'kaise',
  'हाँ': 'haan',
  'बहुत': 'bahut',
  'नमस्ते': 'namaste',
};

const DEVANAGARI_WORD_OVERRIDES_MARATHI: Record<string, string> = {
  'आज': 'aaj',
  'मी': 'mi',
  'आम्ही': 'aamhi',
  'तुम्ही': 'tumhi',
  'माझ्या': 'majhya',
  'माझा': 'majha',
  'माझी': 'majhi',
  'माझे': 'majhe',
  'प्रोजेक्ट': 'project',
  'प्रोजेक्टवर': 'projectvar',
  'काम': 'kaam',
  'करत': 'karat',
  'करतो': 'karto',
  'करते': 'karte',
  'आहे': 'aahe',
  'आहेत': 'aahet',
  'नाही': 'nahi',
  'आणि': 'ani',
  'पण': 'pan',
  'वर': 'var',
  'मध्ये': 'madhe',
  'साठी': 'sathi',
  'खूप': 'khoop',
  'छान': 'chhan',
  'काय': 'kay',
  'कसे': 'kase',
  'नमस्कार': 'namaskar',
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'g',
  ज़: 'z',
  ड़: 'd',
  ढ़: 'dh',
  फ़: 'f',
};

const DEVANAGARI_INDEPENDENT_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ॲ: 'ae',
  अं: 'am',
  अः: 'ah',
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'ae',
};

const ROMAN_DIGRAPHS: Array<[string, string]> = [
  ['ksh', 'क्ष'],
  ['gya', 'ज्ञ'],
  ['dny', 'ज्ञ'],
  ['chh', 'छ'],
  ['kh', 'ख'],
  ['gh', 'घ'],
  ['ch', 'च'],
  ['jh', 'झ'],
  ['th', 'थ'],
  ['dh', 'ध'],
  ['ph', 'फ'],
  ['bh', 'भ'],
  ['sh', 'श'],
  ['ng', 'ं'],
];

const ROMAN_CONSONANTS: Record<string, string> = {
  k: 'क',
  g: 'ग',
  c: 'क',
  j: 'ज',
  t: 'त',
  d: 'द',
  n: 'न',
  p: 'प',
  b: 'ब',
  m: 'म',
  y: 'य',
  r: 'र',
  l: 'ल',
  v: 'व',
  w: 'व',
  s: 'स',
  h: 'ह',
  f: 'फ',
  z: 'ज',
  q: 'क',
};

const ROMAN_VOWELS_INDEP: Array<[string, string]> = [
  ['aa', 'आ'],
  ['ee', 'ई'],
  ['oo', 'ऊ'],
  ['ai', 'ऐ'],
  ['au', 'औ'],
  ['a', 'अ'],
  ['i', 'इ'],
  ['u', 'उ'],
  ['e', 'ए'],
  ['o', 'ओ'],
];

const ROMAN_VOWELS_MATRA: Array<[string, string]> = [
  ['aa', 'ा'],
  ['ee', 'ी'],
  ['oo', 'ू'],
  ['ai', 'ै'],
  ['au', 'ौ'],
  ['a', ''], // inherent schwa
  ['i', 'ि'],
  ['u', 'ु'],
  ['e', 'े'],
  ['o', 'ो'],
];

export function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export function containsLatin(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

function shouldPreserveLatinToken(token: string): boolean {
  const cleaned = token.replace(/[^A-Za-z0-9]/g, '');
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  if (PRESERVED_TECHNICAL_TERMS.has(lower)) return true;
  // All-caps acronyms like API, UI, URL, SDK, CPU
  if (cleaned.length >= 2 && cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)) {
    return true;
  }
  // Mixed-case product/framework names inside lowercase speech like React, TypeScript, NextJS, Masti मज्जा HUB
  if (/^[A-Z][a-z]+[A-Z]/.test(cleaned)) {
    return true;
  }
  return false;
}

export function transliterateDevanagariWordToRoman(
  word: string,
  variant: 'hinglish' | 'roman_marathi',
): string {
  const overrides =
    variant === 'roman_marathi'
      ? DEVANAGARI_WORD_OVERRIDES_MARATHI
      : DEVANAGARI_WORD_OVERRIDES_HINDI;

  const direct = overrides[word];
  if (direct) return direct;

  let out = '';
  const chars = Array.from(word);
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (ch === '।') {
      out += '.';
      i += 1;
      continue;
    }
    if (ch === '्') {
      i += 1;
      continue;
    }
    if (ch === 'ं' || ch === 'ँ') {
      out += 'n';
      i += 1;
      continue;
    }
    if (ch === 'ः') {
      out += 'h';
      i += 1;
      continue;
    }

    if (DEVANAGARI_INDEPENDENT_VOWELS[ch]) {
      out += DEVANAGARI_INDEPENDENT_VOWELS[ch];
      i += 1;
      continue;
    }

    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      if (next === '्') {
        // Explicit virama cancels inherent 'a'
        i += 2;
        continue;
      }
      if (next && DEVANAGARI_MATRAS[next]) {
        out += DEVANAGARI_MATRAS[next];
        i += 2;
        continue;
      }
      // Standard schwa deletion at end of multi-character words unless single-letter
      const isLastChar = i === chars.length - 1;
      if (!isLastChar || chars.length === 1) {
        out += 'a';
      }
      i += 1;
      continue;
    }

    if (DEVANAGARI_MATRAS[ch]) {
      out += DEVANAGARI_MATRAS[ch];
      i += 1;
      continue;
    }

    // Devanagari digits ०-९ -> ASCII 0-9
    const code = ch.charCodeAt(0);
    if (code >= 0x0966 && code <= 0x096f) {
      out += String(code - 0x0966);
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function transliterateRomanWordToDevanagari(
  token: string,
  targetLang: 'hi' | 'mr',
  preserveTechnical = true,
  lexiconOnly = false,
): string {
  if (!containsLatin(token)) return token;
  if (preserveTechnical && shouldPreserveLatinToken(token)) {
    return token;
  }

  const lower = token.toLowerCase();
  const lexicon =
    targetLang === 'mr'
      ? MARATHI_ROMAN_TO_DEVANAGARI_LEXICON
      : HINDI_ROMAN_TO_DEVANAGARI_LEXICON;

  if (lexicon[lower]) {
    return lexicon[lower];
  }

  if (lexiconOnly) {
    return token;
  }

  // Phonetic Latin -> Devanagari transliteration for explicit Romanized hi/mr dictation
  let out = '';
  let i = 0;
  let atWordStart = true;

  while (i < lower.length) {
    let matchedVowel = false;
    if (atWordStart) {
      for (const [lat, dev] of ROMAN_VOWELS_INDEP) {
        if (lower.startsWith(lat, i)) {
          out += dev;
          i += lat.length;
          atWordStart = false;
          matchedVowel = true;
          break;
        }
      }
      if (matchedVowel) continue;
    }

    let consDev = '';
    let consLen = 0;
    for (const [dg, dev] of ROMAN_DIGRAPHS) {
      if (lower.startsWith(dg, i)) {
        consDev = dev;
        consLen = dg.length;
        break;
      }
    }
    if (!consDev && ROMAN_CONSONANTS[lower[i]]) {
      consDev = ROMAN_CONSONANTS[lower[i]];
      consLen = 1;
    }

    if (consDev) {
      i += consLen;
      atWordStart = false;
      out += consDev;

      let foundMatra = false;
      for (const [lat, matra] of ROMAN_VOWELS_MATRA) {
        if (lower.startsWith(lat, i)) {
          out += matra;
          i += lat.length;
          foundMatra = true;
          break;
        }
      }

      if (!foundMatra && i < lower.length) {
        const nextIsConsonant = Boolean(ROMAN_CONSONANTS[lower[i]]);
        if (nextIsConsonant && consDev !== 'ं') {
          out += '्';
        }
      }
      continue;
    }

    for (const [lat, dev] of ROMAN_VOWELS_INDEP) {
      if (lower.startsWith(lat, i)) {
        out += dev;
        i += lat.length;
        atWordStart = false;
        matchedVowel = true;
        break;
      }
    }
    if (matchedVowel) continue;

    out += token[i];
    i += 1;
  }

  return out;
}

/**
 * Splits text while preserving exact whitespace, punctuation, Devanagari tokens,
 * and Latin/alphanumeric tokens, applying script conversion strictly without translation.
 */
export function convertTranscriptScript(
  inputText: string,
  outputScript: OutputScript,
  inputLanguage: InputLanguage = 'auto',
): string {
  if (!inputText) return '';

  // Preserve original text verbatim when mixed-script preservation is chosen
  if (outputScript === 'mixed') {
    return inputText;
  }

  // English output: preserve English verbatim; transliterate any Devanagari fragments into readable Roman
  if (outputScript === 'english') {
    if (!containsDevanagari(inputText)) {
      return inputText;
    }
    return inputText.replace(/[\u0900-\u097F]+/g, (segment) =>
      transliterateDevanagariWordToRoman(segment, 'hinglish'),
    );
  }

  // Hinglish or Roman Marathi: convert Devanagari tokens -> Roman while preserving English technical words verbatim
  if (outputScript === 'hinglish' || outputScript === 'roman_marathi') {
    const romanTarget = outputScript === 'roman_marathi' ? 'roman_marathi' : 'hinglish';
    return inputText
      .replace(/।/g, '.')
      .replace(/[\u0900-\u097F]+/g, (segment) =>
        transliterateDevanagariWordToRoman(segment, romanTarget),
      );
  }

  // Devanagari Hindi or Devanagari Marathi:
  // Preserve existing Devanagari script tokens as-is (never converting Marathi to Hindi),
  // and transliterate Roman Hindi/Marathi words -> Devanagari while keeping English words intact.
  const targetLang: 'hi' | 'mr' =
    outputScript === 'devanagari_marathi' || inputLanguage === 'mr' ? 'mr' : 'hi';
  const lexiconOnly = inputLanguage === 'mixed' || inputLanguage === 'auto';

  const tokens = inputText.split(/(\s+|[.,!?;:"'()[\]{}।]+)/);
  return tokens
    .map((tok) => {
      if (!tok || /^\s+$/.test(tok) || /^[.,!?;:"'()[\]{}।]+$/.test(tok)) {
        return tok;
      }
      if (containsDevanagari(tok)) {
        return tok;
      }
      if (containsLatin(tok)) {
        return transliterateRomanWordToDevanagari(tok, targetLang, true, lexiconOnly);
      }
      return tok;
    })
    .join('');
}

export function resolveSpeechLocale(
  inputLanguage: InputLanguage,
  outputScript: OutputScript,
): string {
  if (inputLanguage === 'en') return 'en-IN';
  if (inputLanguage === 'hi') return 'hi-IN';
  if (inputLanguage === 'mr') return 'mr-IN';
  if (inputLanguage === 'mixed') return 'hi-IN';

  // Auto infer preferred BCP-47 speech locale from selected output script
  if (outputScript === 'devanagari_marathi' || outputScript === 'roman_marathi') {
    return 'mr-IN';
  }
  if (outputScript === 'devanagari_hindi' || outputScript === 'hinglish') {
    return 'hi-IN';
  }
  return 'en-US';
}
