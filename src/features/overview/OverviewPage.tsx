import {ArrowRight, Compass, Hand, Mic, Paintbrush, ShieldCheck, SunMedium} from 'lucide-react';
import type {WorkspaceId} from '../../types/vision';

interface OverviewPageProps {
  onOpenWorkspace: (workspace: WorkspaceId) => void;
}

export function OverviewPage({onOpenWorkspace}: OverviewPageProps) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:py-12">
      {/* Hero Section */}
      <section className="grid grid-cols-1 items-stretch gap-8 border-b border-[#E4E4E7] pb-10 lg:grid-cols-12 dark:border-[#272B33]">
        <div className="flex flex-col justify-center lg:col-span-7">
          <p className="text-xs font-medium text-[#A3620D] dark:text-[#E5A032]">
            On-Device Computer Vision · MediaPipe Tasks Vision · ONNX Runtime Web
          </p>
          <h1 className="text-balance mt-3 font-display text-3xl font-bold tracking-tight text-[#111315] sm:text-5xl dark:text-[#F3F4F6]">
            Real-time hand, face, and spatial drawing workspaces in your browser.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            Masti मज्जा HUB executes hand landmarking, multi-face geometry, and FER+ facial-expression CNN inference directly on your device using WebAssembly and WebGL/GPU delegates. Camera frames never leave your browser, and webcam permission is requested only when you enter a workspace and start the camera.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenWorkspace('gesture-lab')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C27814] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#A3620D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:bg-[#E5A032] dark:text-[#0D0E11] dark:hover:bg-[#EEB24D]"
            >
              Launch Gesture Lab
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('air-canvas')}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E4E4E7] px-5 py-2.5 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#E4E4E7]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:border-[#272B33] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026]"
            >
              Open Air Canvas
            </button>
          </div>
        </div>

        {/* Technical Diagram Panel */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 lg:col-span-5 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#111315] dark:text-[#F3F4F6]">
              Local Processing Pipeline
            </span>
            <span className="font-mono text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Zero Server Uploads
            </span>
          </div>

          <svg
            viewBox="0 0 360 180"
            role="img"
            aria-label="Diagram showing Camera Stream feeding local MediaPipe and ONNX WASM inference into Canvas 2D overlays"
            className="my-5 w-full text-[#111315] dark:text-[#F3F4F6]"
          >
            <rect
              x="8"
              y="24"
              width="96"
              height="56"
              rx="8"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.35"
            />
            <text x="56" y="48" textAnchor="middle" fontSize="11" fill="currentColor" fontWeight="600">
              Webcam
            </text>
            <text x="56" y="64" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.7">
              getUserMedia
            </text>

            <line x1="104" y1="52" x2="130" y2="52" stroke="#E5A032" strokeWidth="1.5" />

            <rect
              x="130"
              y="14"
              width="108"
              height="76"
              rx="8"
              fill="none"
              stroke="#E5A032"
              strokeWidth="1.5"
            />
            <text x="184" y="40" textAnchor="middle" fontSize="11" fill="currentColor" fontWeight="600">
              MediaPipe + ONNX
            </text>
            <text x="184" y="56" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.75">
              WASM / WebGL
            </text>
            <text x="184" y="72" textAnchor="middle" fontSize="9" fill="#E5A032">
              On-Device Only
            </text>

            <line x1="238" y1="52" x2="264" y2="52" stroke="#E5A032" strokeWidth="1.5" />

            <rect
              x="264"
              y="24"
              width="88"
              height="56"
              rx="8"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.35"
            />
            <text x="308" y="48" textAnchor="middle" fontSize="11" fill="currentColor" fontWeight="600">
              Canvas 2D
            </text>
            <text x="308" y="64" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.7">
              Overlays &amp; Ink
            </text>

            <line x1="184" y1="90" x2="184" y2="114" stroke="currentColor" strokeOpacity="0.3" />
            <rect
              x="44"
              y="114"
              width="272"
              height="48"
              rx="8"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.25"
            />
            <text x="180" y="135" textAnchor="middle" fontSize="10" fill="currentColor" fontWeight="600">
              Single Camera Owner · Mutual Model Disposal
            </text>
            <text x="180" y="150" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.7">
              Tab-visibility pause · Non-sensitive preferences only
            </text>
          </svg>

          <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            No camera stream is active on this Overview screen. Model files (MediaPipe Landmarkers + FER+ ONNX CNN) load locally from the app bundle with official CDN fallback if omitted.
          </p>
        </div>
      </section>

      {/* Workspace Feature Cards */}
      <section className="py-10">
        <h2 className="font-display text-xl font-semibold text-[#111315] dark:text-[#F3F4F6]">
          Workspaces
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Gesture Lab */}
          <article className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
            <div>
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#9CA3AF]">
                <span>21-Keypoint Hand Tracking</span>
                <Hand className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Gesture Lab
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
                Classifies 10 hand poses using continuous palm-normalized joint scoring with temporal vote stabilization, orientation tolerance, and actionable pose hints.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenWorkspace('gesture-lab')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#A3620D] hover:text-[#C27814] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#E5A032] dark:hover:text-[#F3F4F6]"
            >
              Open Gesture Lab
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </article>

          {/* Card 2: Face Tracking */}
          <article className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
            <div>
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#9CA3AF]">
                <span>Multi-Face · 478 Landmarks · 7-Class FER+</span>
                <Compass className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Face Tracking
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
                Detects multiple faces simultaneously, tracks anatomical head direction with neutral calibration, and runs 7-class ONNX FER+ expression analysis with independent overlay toggles.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenWorkspace('face-tracking')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#A3620D] hover:text-[#C27814] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#E5A032] dark:hover:text-[#F3F4F6]"
            >
              Open Face Tracking
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </article>

          {/* Card 3: Air Canvas */}
          <article className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
            <div>
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#9CA3AF]">
                <span>In-Camera Finger Studio</span>
                <Paintbrush className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Air Canvas
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
                Draw freehand with one index finger, pause with an open palm or fist, hold two fingers for 3s to select top toolbar options or 32-colour swatches, and slide two fingers left–right to resize brush and eraser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenWorkspace('air-canvas')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#A3620D] hover:text-[#C27814] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#E5A032] dark:hover:text-[#F3F4F6]"
            >
              Open Air Canvas
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </article>

          {/* Card 4: Voice Studio */}
          <article className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
            <div>
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#9CA3AF]">
                <span>Speech · Transliteration · Export</span>
                <Mic className="h-4 w-4 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-[#111315] dark:text-[#F3F4F6]">
                Voice Studio
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
                Record multilingual speech (English, Hindi, Marathi, Hinglish), transliterate scripts cleanly, edit rich Unicode documents with IndexedDB autosave, and export TXT, DOCX, or Devanagari PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenWorkspace('voice-studio')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#A3620D] hover:text-[#C27814] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#E5A032] dark:hover:text-[#F3F4F6]"
            >
              Open Voice Studio
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </article>
        </div>
      </section>

      {/* Privacy & Setup Guidance */}
      <section className="grid grid-cols-1 gap-6 border-t border-[#E4E4E7] pt-8 md:grid-cols-2 dark:border-[#272B33]">
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center gap-2 text-[#111315] dark:text-[#F3F4F6]">
            <ShieldCheck className="h-5 w-5 text-[#2E7D5B] dark:text-[#4EAD82]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold">
              Privacy &amp; Camera Permission
            </h2>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            Camera access is required solely to feed live video frames into the local MediaPipe and ONNX engines in browser memory. Masti मज्जा HUB has no backend server, no telemetry upload, and stores zero biometric frames or expression history after your session ends.
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 dark:border-[#272B33] dark:bg-[#14161A]">
          <div className="flex items-center gap-2 text-[#111315] dark:text-[#F3F4F6]">
            <SunMedium className="h-5 w-5 text-[#C27814] dark:text-[#E5A032]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold">
              Lighting &amp; Positioning Guidance
            </h2>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
            Position yourself 45–75 cm from the webcam with balanced front illumination. Avoid bright windows directly behind you, keep your full hand inside the frame when switching gestures, and pause with an open palm between Air Canvas strokes.
          </p>
        </div>
      </section>
    </div>
  );
}
