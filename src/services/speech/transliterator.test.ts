import {describe, expect, it} from 'vitest';
import {
  convertTranscriptScript,
  resolveSpeechLocale,
} from './transliterator';

describe('Multilingual Speech Transliterator (No Translation)', () => {
  it('handles required English, Hindi, Marathi, and Mixed benchmark phrases accurately', () => {
    // 1. English
    const en = 'Today I am working on my project.';
    expect(convertTranscriptScript(en, 'english', 'en')).toBe(en);
    expect(convertTranscriptScript(en, 'mixed', 'auto')).toBe(en);

    // 2. Hindi Devanagari preserved & Hinglish round-trip
    const hiDeva = 'आज मैं अपना प्रोजेक्ट बना रहा हूँ।';
    expect(convertTranscriptScript(hiDeva, 'devanagari_hindi', 'hi')).toBe(hiDeva);
    const toHinglish = convertTranscriptScript(hiDeva, 'hinglish', 'hi');
    expect(toHinglish.toLowerCase()).toContain('aaj');
    expect(toHinglish.toLowerCase()).toContain('main');
    expect(toHinglish.toLowerCase()).toContain('project');
    expect(toHinglish.toLowerCase()).toContain('hoon');

    const hinglishInput = 'aaj main apna project bana raha hoon';
    const toHiDeva = convertTranscriptScript(hinglishInput, 'devanagari_hindi', 'hi');
    expect(toHiDeva).toContain('आज');
    expect(toHiDeva).toContain('मैं');
    expect(toHiDeva).toContain('अपना');
    expect(toHiDeva).toContain('रहा');
    expect(toHiDeva).toContain('हूँ');

    // 3. Marathi Devanagari preserved & Roman Marathi conversion
    const mrDeva = 'आज मी माझ्या प्रोजेक्टवर काम करत आहे.';
    expect(convertTranscriptScript(mrDeva, 'devanagari_marathi', 'mr')).toBe(mrDeva);
    const toRomanMr = convertTranscriptScript(mrDeva, 'roman_marathi', 'mr');
    expect(toRomanMr.toLowerCase()).toContain('aaj');
    expect(toRomanMr.toLowerCase()).toContain('mi');
    expect(toRomanMr.toLowerCase()).toContain('majhya');
    expect(toRomanMr.toLowerCase()).toContain('karat');
    expect(toRomanMr.toLowerCase()).toContain('aahe');

    const romanMrInput = 'aaj mi majhya projectvar kaam karat aahe';
    expect(convertTranscriptScript(romanMrInput, 'devanagari_marathi', 'mr')).toBe(
      'आज मी माझ्या प्रोजेक्टवर काम करत आहे',
    );

    // 4. Mixed Marathi/Hindi + English preserving React & project cleanly
    const mixed = 'आज मी React project वर काम करत आहे.';
    expect(convertTranscriptScript(mixed, 'mixed', 'mixed')).toBe(mixed);

    const mixedRomanInput = 'aaj mi React project var kaam karat aahe';
    const mixedToDeva = convertTranscriptScript(
      mixedRomanInput,
      'devanagari_marathi',
      'mixed',
    );
    expect(mixedToDeva).toContain('आज मी');
    expect(mixedToDeva).toContain('React');
    expect(mixedToDeva).toContain('project');
    expect(mixedToDeva).toContain('वर काम करत आहे');
  });

  it('preserves English technical acronyms and framework names without translation', () => {
    const technicalMix =
      'aaj hum API React Python JavaScript TypeScript HTML CSS AI par kaam kar rahe hain';
    const converted = convertTranscriptScript(
      technicalMix,
      'devanagari_hindi',
      'mixed',
    );
    for (const term of [
      'API',
      'React',
      'Python',
      'JavaScript',
      'TypeScript',
      'HTML',
      'CSS',
      'AI',
    ]) {
      expect(converted).toContain(term);
    }
    expect(converted).toContain('आज');
    expect(converted).toContain('हम');
  });

  it('resolves speech recognition locales cleanly from language & output script', () => {
    expect(resolveSpeechLocale('hi', 'hinglish')).toBe('hi-IN');
    expect(resolveSpeechLocale('mr', 'devanagari_marathi')).toBe('mr-IN');
    expect(resolveSpeechLocale('en', 'english')).toBe('en-IN');
    expect(resolveSpeechLocale('auto', 'devanagari_marathi')).toBe('mr-IN');
    expect(resolveSpeechLocale('auto', 'devanagari_hindi')).toBe('hi-IN');
    expect(resolveSpeechLocale('auto', 'english')).toBe('en-US');
  });
});
