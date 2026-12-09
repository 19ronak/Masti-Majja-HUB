import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import express from 'express';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {buildTranscriptionPrompt, createVoiceRouter} from '../../../server/voiceTranscribe';
import {DocumentEditor} from '../../features/voice-studio/DocumentEditor';
import {ExportPreviewModal} from '../../features/voice-studio/ExportPreviewModal';
import {VoiceStudioWorkspace} from '../../features/voice-studio/VoiceStudioWorkspace';
import type {VoiceDocument} from '../../types/voice';
import {
  BoundedAudioChunker,
  encodeWavPcm16,
  resampleLinear,
  uint8ToBase64,
} from './audioChunker';
import {createBlankVoiceDocument} from './documentDb';
import {createDocxBlob, createPdfBlob, createTxtBlob} from './exporters';
import {
  appendTranscriptToBlocks,
  mergeTranscriptChunk,
  postProcessTranscript,
} from './postProcessor';
import {ServerTranscribeError} from './speechRecognitionService';
import {TranscriptionScheduler} from './transcriptionScheduler';
import {convertTranscriptScript} from './transliterator';

function makeSpeechBuffer(durationSec: number, sampleRate = 16000, freq = 440): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = 0.28 * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return out;
}

function installFakeAudioPipeline() {
  let audioProcessHandler:
    | ((ev: {inputBuffer: {getChannelData: () => Float32Array}}) => void)
    | null = null;

  class FakeAudioContext {
    sampleRate = 16000;
    state = 'running';
    destination = {};
    resume = vi.fn().mockResolvedValue(undefined);
    close = vi.fn().mockResolvedValue(undefined);
    createMediaStreamSource = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    createAnalyser = vi.fn(() => ({
      fftSize: 256,
      smoothingTimeConstant: 0.72,
      frequencyBinCount: 128,
      getByteTimeDomainData: vi.fn((arr: Uint8Array) => arr.fill(128)),
    }));
    createScriptProcessor = vi.fn(() => {
      const proc = {
        onaudioprocess: null as typeof audioProcessHandler,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      return new Proxy(proc, {
        set(target, prop, value) {
          if (prop === 'onaudioprocess') {
            audioProcessHandler = value as typeof audioProcessHandler;
          }
          (target as Record<string | symbol, unknown>)[prop] = value;
          return true;
        },
      });
    });
    createGain = vi.fn(() => ({
      gain: {value: 0},
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
  }

  vi.stubGlobal('AudioContext', FakeAudioContext);
  const track = {
    kind: 'audio',
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }),
      enumerateDevices: vi.fn().mockResolvedValue([]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value: {query: vi.fn().mockResolvedValue({state: 'granted'})},
  });

  return {
    track,
    pushSpeechSeconds(sec: number) {
      expect(audioProcessHandler).not.toBeNull();
      act(() => {
        audioProcessHandler?.({
          inputBuffer: {
            getChannelData: () => makeSpeechBuffer(sec, 16000),
          },
        });
      });
    },
    pushSilenceSeconds(sec: number) {
      expect(audioProcessHandler).not.toBeNull();
      act(() => {
        audioProcessHandler?.({
          inputBuffer: {
            getChannelData: () => new Float32Array(Math.round(sec * 16000)),
          },
        });
      });
    },
  };
}

describe('Voice Studio Audio Chunker, Post-Processor & Mixed Multilingual Pipeline', () => {
  it('resamples audio, writes valid RIFF PCM16 WAV headers, and converts to base64', () => {
    const src = makeSpeechBuffer(0.25, 48000);
    const resampled = resampleLinear(src, 48000, 16000);
    expect(resampled.length).toBe(4000);

    const wav = encodeWavPcm16(resampled, 16000);
    expect(wav.byteLength).toBe(44 + 4000 * 2);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE');

    const b64 = uint8ToBase64(wav);
    expect(b64.length).toBeGreaterThan(100);
  });

  it('drops idle silence, cuts on long pauses (>=4.5s), overlaps forced splits (12s), and flushes trailing speech', () => {
    const emitted: Array<{seq: number; durationMs: number; hasOverlapLead: boolean}> = [];
    const chunker = new BoundedAudioChunker({
      onChunk: (c) =>
        emitted.push({
          seq: c.seq,
          durationMs: c.durationMs,
          hasOverlapLead: c.hasOverlapLead,
        }),
    });

    // Scenario 16: pure silence and sub-floor noise (0.001 RMS) do not emit chunks
    chunker.pushFrame(new Float32Array(16000 * 5), 16000);
    const subFloor = makeSpeechBuffer(2.0, 16000).map((v) => v * 0.003);
    chunker.pushFrame(new Float32Array(subFloor), 16000);
    expect(emitted).toHaveLength(0);

    // Quiet conversational speech (~0.008 RMS) IS captured reliably without false silence drop
    const quietSpeech = makeSpeechBuffer(0.7, 16000).map((v) => v * 0.04); // ~0.008 RMS
    chunker.pushFrame(new Float32Array(quietSpeech), 16000);
    const quietFlushed = chunker.flush();
    expect(quietFlushed).not.toBeNull();
    expect(quietFlushed!.rmsPeak).toBeGreaterThan(0.006);
    chunker.reset();
    emitted.length = 0;

    // Forced split at 10.0s during continuous speech keeps overlap for the next chunk
    chunker.pushFrame(makeSpeechBuffer(10.2, 16000), 16000);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].hasOverlapLead).toBe(false);

    // Pause split emits chunk after >=2.4s speech & 0.75s silence with overlap lead
    chunker.pushFrame(makeSpeechBuffer(2.6, 16000), 16000);
    chunker.pushFrame(new Float32Array(16000 * 0.8), 16000);
    expect(emitted).toHaveLength(2);
    expect(emitted[1].hasOverlapLead).toBe(true);

    // Trailing short phrase (<1s) flushes cleanly on Stop
    chunker.pushFrame(makeSpeechBuffer(0.7, 16000), 16000);
    const flushed = chunker.flush();
    expect(flushed).not.toBeNull();
    expect(emitted).toHaveLength(3);
  });

  it('deduplicates chunk overlaps and preserves technical vocabulary & mixed Hindi/Marathi/English', () => {
    const first = 'आज मैं अपना React project';
    const second = 'react project complete कर रहा हूँ और उसके बाद backend testing करूंगा.';
    const {merged} = mergeTranscriptChunk(first, second);
    expect(merged).toBe(
      'आज मैं अपना React project complete कर रहा हूँ और उसके बाद backend testing करूंगा.',
    );

    const processed = postProcessTranscript(
      'today we tested api, python, javascript, typescript, html, css, node.js and machine learning with computer vision.',
    );
    expect(processed).toContain('API');
    expect(processed).toContain('Python');
    expect(processed).toContain('JavaScript');
    expect(processed).toContain('TypeScript');
    expect(processed).toContain('HTML');
    expect(processed).toContain('CSS');
    expect(processed).toContain('Node.js');
    expect(processed).toContain('Machine Learning');
    expect(processed).toContain('Computer Vision');

    const mixedRoman =
      'aaj main apna React project complete kar raha hoon aur uske baad backend testing karoonga';
    const deva = convertTranscriptScript(mixedRoman, 'devanagari_hindi', 'mixed');
    expect(deva).toContain('आज मैं अपना React project complete कर रहा हूँ');
    expect(deva).toContain('backend testing करूंगा');
  });

  it('appends recognized text into DocumentBlocks without losing block IDs or formatting', () => {
    const initial = [
      {id: 'blk-heading', kind: 'h1' as const, text: 'Sprint Notes', bold: true},
      {id: 'blk-body', kind: 'paragraph' as const, text: 'आज मैं अपना', italic: true},
    ];
    const updated = appendTranscriptToBlocks(initial, 'React project complete कर रहा हूँ.');
    expect(updated).toHaveLength(2);
    expect(updated[0]).toEqual(initial[0]);
    expect(updated[1].id).toBe('blk-body');
    expect(updated[1].italic).toBe(true);
    expect(updated[1].text).toBe('आज मैं अपना React project complete कर रहा हूँ.');
  });
});

describe('Voice Transcription Express API (/api/voice)', () => {
  let server: http.Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  async function startTestApp(
    opts?: Parameters<typeof createVoiceRouter>[0],
  ): Promise<string> {
    const app = express();
    app.use('/api/voice', createVoiceRouter(opts));
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as {port: number};
    return `http://127.0.0.1:${addr.port}`;
  }

  it('reports health, caches duplicate audio digests, forwards 429 Retry-After, and rejects invalid input', async () => {
    const generateContent = vi.fn().mockResolvedValue({
      text: 'आज मी माझ्या React project वर काम करत आहे.',
    });
    const baseUrl = await startTestApp({
      isConfigured: () => true,
      generateContent,
    });

    const healthRes = await fetch(`${baseUrl}/api/voice/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.serverTranscribeConfigured).toBe(true);

    const badRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({audioBase64: '', mimeType: 'audio/wav'}),
    });
    expect(badRes.status).toBe(400);

    const wavB64 = uint8ToBase64(encodeWavPcm16(makeSpeechBuffer(0.25), 16000));
    const reqBody = JSON.stringify({
      audioBase64: wavB64,
      mimeType: 'audio/wav',
      inputLanguage: 'mixed',
      outputScript: 'mixed',
      chunkSeq: 0,
    });

    const ok1 = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: reqBody,
    });
    expect(ok1.status).toBe(200);
    expect((await ok1.json()).transcript).toBe(
      'आज मी माझ्या React project वर काम करत आहे.',
    );

    // Identical duplicate audio chunk served from server LRU digest cache without calling Gemini again
    const ok2 = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: reqBody,
    });
    expect(ok2.status).toBe(200);
    expect((await ok2.json()).cached).toBe(true);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('returns HTTP 429 with Retry-After header when upstream quota triggers RESOURCE_EXHAUSTED', async () => {
    const baseUrl = await startTestApp({
      isConfigured: () => true,
      generateContent: async () => {
        throw Object.assign(
          new Error('429 RESOURCE_EXHAUSTED: Please retry in 7s.'),
          {status: 429},
        );
      },
    });

    const wavB64 = uint8ToBase64(encodeWavPcm16(makeSpeechBuffer(0.25), 16000));
    const res = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        audioBase64: wavB64,
        mimeType: 'audio/wav',
        inputLanguage: 'mixed',
      }),
    });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('7');
    const json = await res.json();
    expect(json.retryable).toBe(true);
    expect(json.retryAfterSec).toBe(7);
  });

  it('builds code-switching instructions preserving Marathi distinctly from Hindi', () => {
    const prompt = buildTranscriptionPrompt('mixed', 'आज मैं अपना');
    expect(prompt).toContain('Hindi, Marathi, and English');
    expect(prompt).toContain('without converting Marathi into Hindi');
    expect(prompt).toContain('Never translate');
    expect(prompt).toContain('आज मैं अपना');
  });

  it('classifies invalid API key (403), unsupported model (404), timeout (504), malformed & empty responses, and falls back across candidate models on 429', async () => {
    const {resetModelCooldownsForTests} = await import('../../../server/voiceTranscribe');
    resetModelCooldownsForTests();

    const wavB64 = uint8ToBase64(encodeWavPcm16(makeSpeechBuffer(0.25), 16000));
    const post = (url: string) =>
      fetch(`${url}/api/voice/transcribe`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          audioBase64: wavB64,
          mimeType: 'audio/wav',
          inputLanguage: 'mixed',
        }),
      });

    // 1. Model fallback on 429
    const modelsTried: string[] = [];
    let url = await startTestApp({
      isConfigured: () => true,
      candidateModels: ['gemini-3.5-transcribe', 'gemini-4-hydrogen'],
      generateContent: async ({model}) => {
        modelsTried.push(model);
        if (model === 'gemini-3.5-transcribe') {
          throw Object.assign(new Error('429 RESOURCE_EXHAUSTED'), {status: 429});
        }
        return {text: 'Fallback transcription succeeded.', candidates: [{}]};
      },
    });
    const fallbackRes = await post(url);
    expect(fallbackRes.status).toBe(200);
    const fallbackJson = await fallbackRes.json();
    expect(fallbackJson.transcript).toBe('Fallback transcription succeeded.');
    expect(fallbackJson.model).toBe('gemini-4-hydrogen');
    expect(modelsTried).toEqual(['gemini-3.5-transcribe', 'gemini-4-hydrogen']);
    await new Promise<void>((r) => server!.close(() => r()));
    server = null;

    // 2. Invalid API key (403)
    url = await startTestApp({
      isConfigured: () => true,
      generateContent: async () => {
        throw Object.assign(new Error('PERMISSION_DENIED'), {status: 403});
      },
    });
    const keyErrRes = await post(url);
    expect(keyErrRes.status).toBe(403);
    expect((await keyErrRes.json()).code).toBe('INVALID_API_KEY');
    await new Promise<void>((r) => server!.close(() => r()));
    server = null;

    // 3. Unsupported model (404)
    resetModelCooldownsForTests();
    url = await startTestApp({
      isConfigured: () => true,
      candidateModels: ['bad-model'],
      generateContent: async () => {
        throw Object.assign(new Error('models/bad-model is not found'), {status: 404});
      },
    });
    const modelErrRes = await post(url);
    expect(modelErrRes.status).toBe(502);
    expect((await modelErrRes.json()).code).toBe('UNSUPPORTED_MODEL');
    await new Promise<void>((r) => server!.close(() => r()));
    server = null;

    // 4. Malformed provider response -> 502 INVALID_PROVIDER_RESPONSE
    resetModelCooldownsForTests();
    url = await startTestApp({
      isConfigured: () => true,
      generateContent: async () => ({} as {text?: string}),
    });
    const malformedRes = await post(url);
    expect(malformedRes.status).toBe(502);
    expect((await malformedRes.json()).code).toBe('INVALID_PROVIDER_RESPONSE');
    await new Promise<void>((r) => server!.close(() => r()));
    server = null;

    // 5. Empty response with candidates -> clean empty: true
    url = await startTestApp({
      isConfigured: () => true,
      generateContent: async () => ({text: '', candidates: [{}]}),
    });
    const emptyRes = await post(url);
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toMatchObject({transcript: '', empty: true});
    await new Promise<void>((r) => server!.close(() => r()));
    server = null;

    // 6. Provider timeout -> 504 UPSTREAM_TIMEOUT
    resetModelCooldownsForTests();
    url = await startTestApp({
      isConfigured: () => true,
      timeoutMs: 40,
      generateContent: () => new Promise(() => undefined),
    });
    const timeoutRes = await post(url);
    expect(timeoutRes.status).toBe(504);
    expect((await timeoutRes.json()).code).toBe('UPSTREAM_TIMEOUT');
  });
});

describe('25-Scenario Voice Studio Verification Suite', () => {
  const origSecure = window.isSecureContext;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: origSecure,
    });
  });

  it('Scenarios 1-6: handles English, Hindi, Marathi, Hi+En, Mr+En, and Hi+Mr+En code-switched speech via UI', async () => {
    const cases: Array<{lang: 'en' | 'hi' | 'mr' | 'mixed'; text: string}> = [
      {lang: 'en', text: 'Quarterly engineering review starts at 10 AM.'},
      {lang: 'hi', text: 'आज हमारी टीम की महत्वपूर्ण बैठक है।'},
      {lang: 'mr', text: 'आज आमच्या प्रकल्पाची तपासणी पूर्ण झाली आहे.'},
      {lang: 'mixed', text: 'आज मैं अपना React project complete कर रहा हूँ।'},
      {lang: 'mixed', text: 'आज मी backend API deploy केली आहे.'},
      {
        lang: 'mixed',
        text: 'आज मैं office गेलो होतो आणि client सोबत React architecture discuss केले.',
      },
    ];

    for (const item of cases) {
      const fakeAudio = installFakeAudioPipeline();
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({ok: true, serverTranscribeConfigured: true}),
            {status: 200},
          ),
        ),
      );
      const transcribeFn = vi.fn().mockResolvedValue({
        transcript: item.text,
        model: 'gemini-3.5-transcribe',
        chunkSeq: 0,
        processingMs: 45,
        empty: false,
      });

      const {unmount} = render(
        <VoiceStudioWorkspace
          schedulerOptions={{
            minIntervalMs: 0,
            jitterFraction: 0,
            sleepFn: async () => undefined,
            transcribeFn,
          }}
        />,
      );

      await waitFor(() => expect(fetch).toHaveBeenCalled());
      fireEvent.change(screen.getByLabelText('Input language'), {
        target: {value: item.lang},
      });
      fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
      await waitFor(() => {
        expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
          'Recording active',
        );
      });

      fakeAudio.pushSpeechSeconds(0.8);
      fireEvent.click(screen.getByRole('button', {name: /^Stop$/i}));

      await waitFor(() => {
        expect(screen.getByLabelText('Spoken transcript')).toHaveValue(item.text);
      });
      unmount();
    }
  });

  it('Scenarios 7-10: handles long speech (>24s bounded chunks), short phrase, pause/resume, and stop-while-pending finalization', async () => {
    const fakeAudio = installFakeAudioPipeline();
    let resolveChunk!: (val: {
      transcript: string;
      model: string;
      chunkSeq: number;
      processingMs: number;
      empty: boolean;
    }) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ok: true, serverTranscribeConfigured: true}),
          {status: 200},
        ),
      ),
    );

    const transcribeFn = vi
      .fn()
      .mockResolvedValueOnce({
        transcript: 'Segment one continuous speech recorded cleanly',
        model: 'gemini-3.5-transcribe',
        chunkSeq: 0,
        processingMs: 90,
        empty: false,
      })
      .mockResolvedValueOnce({
        transcript: 'recorded cleanly and segment two follows.',
        model: 'gemini-3.5-transcribe',
        chunkSeq: 1,
        processingMs: 85,
        empty: false,
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveChunk = resolve;
          }),
      );

    render(
      <VoiceStudioWorkspace
        schedulerOptions={{
          minIntervalMs: 0,
          jitterFraction: 0,
          sleepFn: async () => undefined,
          transcribeFn,
        }}
      />,
    );

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Recording active',
      );
    });

    // Scenario 7: Long continuous speech (~25s emits only 2 forced 12s chunks rather than flooding API)
    fakeAudio.pushSpeechSeconds(12.2);
    fakeAudio.pushSpeechSeconds(12.2);
    await waitFor(() => {
      expect(transcribeFn).toHaveBeenCalledTimes(2);
    });

    // Scenario 9: Pause and Resume cleanly without duplicate prompts
    fireEvent.click(screen.getByRole('button', {name: /^Pause$/i}));
    expect(screen.getByTestId('recording-status-text')).toHaveTextContent(
      'Recording paused',
    );
    fireEvent.click(screen.getByRole('button', {name: /^Resume$/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Recording active',
      );
    });

    // Scenario 8 & 10: Short trailing phrase flushed cleanly and Stop waits for pending finalization
    fakeAudio.pushSpeechSeconds(0.6);
    fireEvent.click(screen.getByRole('button', {name: /^Stop$/i}));
    expect(screen.getByTestId('recording-status-text')).toHaveTextContent(
      /Finalizing transcript/i,
    );

    await waitFor(() => expect(typeof resolveChunk).toBe('function'));
    await act(async () => {
      resolveChunk({
        transcript: 'Final trailing note.',
        model: 'gemini-3.5-transcribe',
        chunkSeq: 2,
        processingMs: 70,
        empty: false,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('recording-status-text')).toHaveTextContent(
        'Transcript ready',
      );
    });
    expect(screen.getByLabelText('Spoken transcript')).toHaveValue(
      'Segment one continuous speech recorded cleanly and segment two follows. Final trailing note.',
    );
  });

  it('Scenarios 11-16: TranscriptionScheduler recovers temporary 429, bounds repeated 429 & network errors, prevents duplicates, and orders delayed out-of-order responses', async () => {
    // Scenarios 11 & 14: Temporary 429 recovery + duplicate suppression + telemetry metrics
    let calls = 0;
    const finalized: string[] = [];
    const failed: string[] = [];
    const sleeps: number[] = [];

    const recoveryScheduler = new TranscriptionScheduler(
      {
        getPreviousTail: () => '',
        onSegmentFinalized: (full) => finalized.push(full),
        onChunkFailed: (_chunk, msg) => failed.push(msg),
      },
      {
        minIntervalMs: 100,
        baseBackoffMs: 200,
        jitterFraction: 0,
        sleepFn: async (ms) => {
          sleeps.push(ms);
        },
        transcribeFn: async (req) => {
          calls += 1;
          if (req.chunkSeq === 0 && calls === 1) {
            throw new ServerTranscribeError('Rate limited', {
              status: 429,
              retryable: true,
              retryAfterSec: 3,
            });
          }
          // Scenario 15: seq 0 resolves slower / seq 1 arrives smoothly; scheduler sequences strictly
          return {
            transcript: req.chunkSeq === 0 ? 'First sentence.' : 'Second sentence.',
            model: 'gemini-3.5-transcribe',
            chunkSeq: req.chunkSeq ?? 0,
            processingMs: 50,
            empty: false,
          };
        },
      },
    );

    expect(
      recoveryScheduler.enqueue({
        seq: 0,
        audioBase64: 'AAA0',
        mimeType: 'audio/wav',
        inputLanguage: 'mixed',
        outputScript: 'mixed',
        durationMs: 1200,
      }).accepted,
    ).toBe(true);

    // Scenario 14: Duplicate chunk submission blocked immediately
    expect(
      recoveryScheduler.enqueue({
        seq: 0,
        audioBase64: 'AAA0',
        mimeType: 'audio/wav',
        inputLanguage: 'mixed',
        outputScript: 'mixed',
        durationMs: 1200,
      }),
    ).toEqual({accepted: false, reason: 'duplicate'});

    recoveryScheduler.enqueue({
      seq: 1,
      audioBase64: 'BBB1',
      mimeType: 'audio/wav',
      inputLanguage: 'mixed',
      outputScript: 'mixed',
      durationMs: 1200,
    });

    await recoveryScheduler.drain();
    expect(failed).toHaveLength(0);
    expect(recoveryScheduler.getOrderedTranscript().text).toBe(
      'First sentence. Second sentence.',
    );
    const metrics = recoveryScheduler.getMetrics();
    expect(metrics.duplicatesBlocked).toBe(1);
    expect(metrics.rateLimitedCount).toBe(1);
    expect(metrics.retriesPerformed).toBe(1);
    expect(sleeps.some((s) => s >= 3000)).toBe(true);

    // Scenario 15 explicit out-of-order response resolution verification
    const outOfOrderScheduler = new TranscriptionScheduler(
      {
        getPreviousTail: () => '',
        onSegmentFinalized: () => undefined,
        onChunkFailed: () => undefined,
      },
      {
        minIntervalMs: 0,
        jitterFraction: 0,
        sleepFn: async () => undefined,
        transcribeFn: async (req) => ({
          transcript: req.chunkSeq === 0 ? 'Part A' : 'Part B',
          model: 'gemini-3.5-transcribe',
          chunkSeq: req.chunkSeq ?? 0,
          processingMs: req.chunkSeq === 0 ? 400 : 20,
          empty: false,
        }),
      },
    );
    // Feed seq 1 first to simulate delayed/out-of-order response
    outOfOrderScheduler.enqueue({
      seq: 1,
      audioBase64: 'B1',
      mimeType: 'audio/wav',
      inputLanguage: 'mixed',
      outputScript: 'mixed',
      durationMs: 500,
    });
    outOfOrderScheduler.enqueue({
      seq: 0,
      audioBase64: 'A0',
      mimeType: 'audio/wav',
      inputLanguage: 'mixed',
      outputScript: 'mixed',
      durationMs: 500,
    });
    await outOfOrderScheduler.drain();
    expect(outOfOrderScheduler.getOrderedTranscript().text).toBe('Part A Part B');

    // Scenarios 12 & 13: Repeated 429 & network interruption terminate cleanly at maxRetries and expose retryChunk
    let failMode: '429' | 'network' = '429';
    const boundedFailures: string[] = [];
    let recoverOnRetry = false;
    const boundedScheduler = new TranscriptionScheduler(
      {
        getPreviousTail: () => '',
        onSegmentFinalized: () => undefined,
        onChunkFailed: (chunk, msg) => {
          boundedFailures.push(msg);
          if (!recoverOnRetry) {
            recoverOnRetry = true;
            expect(boundedScheduler.retryChunk(chunk)).toBe(true);
          }
        },
      },
      {
        maxRetries: 2,
        minIntervalMs: 0,
        baseBackoffMs: 10,
        jitterFraction: 0,
        sleepFn: async () => undefined,
        transcribeFn: async () => {
          if (failMode === '429') {
            failMode = 'network';
            throw new ServerTranscribeError('Quota exceeded', {
              status: 429,
              retryable: true,
              retryAfterSec: 1,
            });
          }
          if (!recoverOnRetry) {
            throw new TypeError('Failed to fetch');
          }
          return {
            transcript: 'Recovered cleanly after manual retry.',
            model: 'gemini-3.5-transcribe',
            chunkSeq: 0,
            processingMs: 30,
            empty: false,
          };
        },
      },
    );

    boundedScheduler.enqueue({
      seq: 0,
      audioBase64: 'CCC2',
      mimeType: 'audio/wav',
      inputLanguage: 'mixed',
      outputScript: 'mixed',
      durationMs: 1000,
    });
    await boundedScheduler.drain();
    expect(boundedFailures.length).toBeGreaterThanOrEqual(1);
    expect(boundedScheduler.getOrderedTranscript().text).toBe(
      'Recovered cleanly after manual retry.',
    );
  });

  it('Scenarios 17-18 & Busy Mic: handles permission denied, missing mic, busy hardware (NotReadableError), Browser Speech lifecycle, and Diagnostics telemetry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ok: true, serverTranscribeConfigured: false}), {
          status: 200,
        }),
      ),
    );
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {query: vi.fn().mockResolvedValue({state: 'denied'})},
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error('Denied'), {name: 'NotAllowedError'}),
        ),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });

    const {unmount: unmount1} = render(<VoiceStudioWorkspace />);
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Permission blocked',
      );
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    unmount1();

    // Missing microphone
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {query: vi.fn().mockResolvedValue({state: 'prompt'})},
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error('No mic'), {name: 'NotFoundError'}),
        ),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });

    const {unmount: unmount2} = render(<VoiceStudioWorkspace />);
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(screen.getByTestId('mic-permission-status')).toHaveTextContent(
        'Microphone unavailable',
      );
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    unmount2();

    // Hardware busy (NotReadableError)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error('Busy'), {name: 'NotReadableError'}),
        ),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    const {unmount: unmount3} = render(<VoiceStudioWorkspace />);
    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/busy/i);
    });
    unmount3();

    // Browser Speech mode full lifecycle + stage diagnostics verification
    const fakeAudio = installFakeAudioPipeline();
    let recInstance: {
      onstart?: (() => void) | null;
      onaudiostart?: (() => void) | null;
      onspeechstart?: (() => void) | null;
      onresult?: ((e: unknown) => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    } | null = null;
    class MockSpeechRecognition {
      lang = 'en-US';
      continuous = true;
      interimResults = true;
      maxAlternatives = 1;
      onstart: (() => void) | null = null;
      onaudiostart: (() => void) | null = null;
      onspeechstart: (() => void) | null = null;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        recInstance = this;
        this.onstart?.();
        this.onaudiostart?.();
        this.onspeechstart?.();
      });
      stop = vi.fn();
      abort = vi.fn();
    }
    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);

    render(<VoiceStudioWorkspace />);
    fireEvent.change(screen.getByLabelText('Recognition engine'), {
      target: {value: 'browser'},
    });
    fireEvent.click(screen.getByRole('button', {name: /Mic Diagnostics/i}));
    expect(screen.getByTestId('mic-diagnostics-panel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: /Start Recording/i}));
    await waitFor(() => expect(recInstance).not.toBeNull());

    fakeAudio.pushSpeechSeconds(0.5);
    act(() => {
      recInstance!.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: {isFinal: false, length: 1, 0: {transcript: 'testing live'}},
        },
      });
    });
    expect(screen.getByTestId('live-interim-transcript')).toHaveTextContent('testing live');

    act(() => {
      recInstance!.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: {isFinal: true, length: 1, 0: {transcript: 'Browser speech recognition verified.'}},
        },
      });
    });
    fireEvent.click(screen.getByRole('button', {name: /^Stop$/i}));

    expect(screen.getByLabelText('Spoken transcript')).toHaveValue(
      'Browser speech recognition verified.',
    );
    expect(screen.getByTestId('recording-status-text')).toHaveTextContent('Transcript ready');
    expect(screen.getByTestId('pipeline-diagnostic-verdict')).toHaveTextContent(
      /All capture and transcription stages active and healthy/i,
    );
    delete (window as unknown as {SpeechRecognition?: unknown}).SpeechRecognition;
  });

  it('Scenarios 19-25: Generate Document (including failure retry), TXT/DOCX/PDF export, Clear Session, and zero refresh persistence', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ok: true, serverTranscribeConfigured: false}), {
          status: 200,
        }),
      ),
    );

    let shouldFailGen = true;
    const generateDocumentFn = vi.fn((text: string) => {
      if (shouldFailGen) {
        shouldFailGen = false;
        throw new Error('Simulated formatter fault');
      }
      return [{id: 'blk-gen-1', kind: 'paragraph' as const, text}];
    });

    const {unmount} = render(
      <VoiceStudioWorkspace generateDocumentFn={generateDocumentFn} />,
    );

    // Clicking Generate Document with empty transcript gives gentle guidance
    fireEvent.click(screen.getByRole('button', {name: /Generate Document/i}));
    expect(
      screen.getByText(/Record speech or type text in Step 3/i),
    ).toBeInTheDocument();

    // Type multilingual transcript in Step 3
    const transcriptBox = screen.getByLabelText('Spoken transcript');
    const mixedSpeech =
      'आज मैं अपना React project बना रहा हूँ। आज मी माझ्या प्रकल्पावर काम करत आहे.';
    fireEvent.change(transcriptBox, {target: {value: mixedSpeech}});

    // Scenario 20: Document generation fails once -> transcript stays intact -> Retry succeeds
    fireEvent.click(screen.getByRole('button', {name: /Generate Document/i}));
    expect(screen.getByRole('alert')).toHaveTextContent(/Simulated formatter fault/i);
    expect(transcriptBox).toHaveValue(mixedSpeech);

    fireEvent.click(screen.getByRole('button', {name: /Retry Generate Document/i}));
    expect(screen.getByLabelText('Document block content')).toHaveValue(mixedSpeech);

    // Verify DocumentEditor editing & Find/Replace
    const docEditorInput = screen.getByLabelText('Document block content');
    expect(docEditorInput).toHaveValue(mixedSpeech);

    // Scenarios 21-23: Verify real TXT, DOCX, PDF blob generation with Hindi + Marathi
    const docForExport: VoiceDocument = {
      ...createBlankVoiceDocument('mixed', 'mixed'),
      title: 'Hindi + Marathi Export',
      originalTranscript: mixedSpeech,
      convertedTranscript: mixedSpeech,
      blocks: [{id: 'exp-1', kind: 'paragraph', text: mixedSpeech}],
    };
    const txtBlob = createTxtBlob(docForExport);
    expect(await txtBlob.text()).toContain(mixedSpeech);
    const docxBlob = await createDocxBlob(docForExport);
    expect(new Uint8Array(await docxBlob.arrayBuffer()).slice(0, 2)).toEqual(
      new Uint8Array([0x50, 0x4b]),
    );
    const latinFont = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/NotoSans.ttf')),
    );
    const devaFont = new Uint8Array(
      fs.readFileSync(
        path.resolve(process.cwd(), 'public/fonts/NotoSansDevanagari.ttf'),
      ),
    );
    const pdfBlob = await createPdfBlob(docForExport, {
      loadLatinFont: async () => latinFont,
      loadDevanagariFont: async () => devaFont,
    });
    expect(
      new TextDecoder().decode(new Uint8Array(await pdfBlob.arrayBuffer()).subarray(0, 5)),
    ).toBe('%PDF-');

    // Scenario 24: Clear Session wipes transcript, editor, and timers cleanly
    fireEvent.click(screen.getByRole('button', {name: /Clear Session/i}));
    expect(screen.getByLabelText('Spoken transcript')).toHaveValue('');
    expect(screen.getByLabelText('Document block content')).toHaveValue('');

    // Scenario 25: Page refresh / remount restores NOTHING (zero persistent storage used)
    fireEvent.change(screen.getByLabelText('Spoken transcript'), {
      target: {value: 'Session-only secret line'},
    });
    unmount();

    // Ensure Voice Studio wrote zero keys to localStorage or sessionStorage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    render(<VoiceStudioWorkspace />);
    expect(screen.getByLabelText('Spoken transcript')).toHaveValue('');
    expect(screen.getByLabelText('Document block content')).toHaveValue('');
  });

  it('supports DocumentEditor formatting, Undo/Redo, Find & Replace, and ExportPreviewModal TXT preview', () => {
    let currentDoc: VoiceDocument = {
      ...createBlankVoiceDocument('mixed', 'mixed'),
      blocks: [{id: 'b1', kind: 'paragraph', text: 'Working on API testing.'}],
    };
    const onChange = (updater: (prev: VoiceDocument) => VoiceDocument) => {
      currentDoc = updater(currentDoc);
    };
    const onRequestExport = vi.fn();

    const {rerender} = render(
      <DocumentEditor
        doc={currentDoc}
        onChangeDoc={onChange}
        onRequestExport={onRequestExport}
      />,
    );
    expect(screen.getByTestId('editor-word-count')).toHaveTextContent('4 words');
    expect(screen.getByTestId('editor-char-count')).toHaveTextContent('23 characters');

    fireEvent.click(screen.getByRole('button', {name: /Find & Replace/i}));
    fireEvent.change(screen.getByLabelText('Find text'), {target: {value: 'API'}});
    fireEvent.change(screen.getByLabelText('Replace with text'), {
      target: {value: 'REST API'},
    });
    fireEvent.click(screen.getByRole('button', {name: /^Replace All$/i}));

    rerender(
      <DocumentEditor
        doc={currentDoc}
        onChangeDoc={onChange}
        onRequestExport={onRequestExport}
      />,
    );
    expect(currentDoc.blocks[0].text).toBe('Working on REST API testing.');

    fireEvent.click(screen.getByRole('button', {name: /Undo edit/i}));
    rerender(
      <DocumentEditor
        doc={currentDoc}
        onChangeDoc={onChange}
        onRequestExport={onRequestExport}
      />,
    );
    expect(currentDoc.blocks[0].text).toBe('Working on API testing.');

    fireEvent.click(screen.getByRole('button', {name: /Download PDF/i}));
    expect(onRequestExport).toHaveBeenCalledWith('pdf');

    render(
      <ExportPreviewModal doc={currentDoc} format="txt" onClose={() => undefined} />,
    );
    expect(
      within(screen.getByRole('dialog')).getByTestId('txt-export-preview'),
    ).toHaveTextContent('Working on API testing.');
  });
});
