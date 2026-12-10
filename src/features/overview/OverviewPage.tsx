import {
  ArrowRight,
  AudioLines,
  Compass,
  Hand,
  Mic,
  Paintbrush,
  ScanFace,
  ShieldCheck,
  Sparkles,
  SunMedium,
} from 'lucide-react';
import type {WorkspaceId} from '../../types/vision';

interface OverviewPageProps {
  onOpenWorkspace: (workspace: WorkspaceId) => void;
}

const workspaces = [
  {
    id: 'gesture-lab' as const,
    title: 'Gesture Lab',
    eyebrow: 'MOVE · PLAY · REACT',
    description: 'Turn hand poses into playful, real-time interactions with responsive tracking and helpful visual feedback.',
    icon: Hand,
    tone: 'lilac',
    number: '01',
    action: 'Explore gestures',
  },
  {
    id: 'face-tracking' as const,
    title: 'Face Tracking',
    eyebrow: 'EXPRESS YOURSELF',
    description: 'Explore face landmarks, head direction, and expression insights with the camera processing on your device.',
    icon: Compass,
    tone: 'coral',
    number: '02',
    action: 'Track your face',
  },
  {
    id: 'air-canvas' as const,
    title: 'Air Canvas',
    eyebrow: 'MAKE SOMETHING',
    description: 'Paint in the air with your fingertips. Pick a color, sketch a thought, and save your creation.',
    icon: Paintbrush,
    tone: 'yellow',
    number: '03',
    action: 'Start creating',
  },
  {
    id: 'voice-studio' as const,
    title: 'Voice Studio',
    eyebrow: 'SPEAK · SHAPE · SHARE',
    description: 'Turn English, Hindi, Marathi, or mixed speech into editable notes and polished exports.',
    icon: Mic,
    tone: 'mint',
    number: '04',
    action: 'Open Voice Studio',
  },
];

export function OverviewPage({onOpenWorkspace}: OverviewPageProps) {
  return (
    <div className="hub-home mx-auto max-w-[1440px] px-4 pb-12 pt-6 sm:px-6 lg:pt-10">
      <section className="hub-hero relative isolate overflow-hidden rounded-[2rem] border border-white/70 px-6 py-9 shadow-[0_30px_90px_rgba(66,41,103,.13)] sm:px-10 sm:py-12 lg:px-14 lg:py-14">
        <div className="hub-hero-grid pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <div className="relative z-10 grid items-center gap-9 lg:grid-cols-[1.08fr_.92fr]">
          <div className="max-w-2xl">
            <div className="hub-pill mb-5 inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/75 px-3.5 py-2 text-xs font-bold tracking-wide text-[#5F42A6] shadow-sm backdrop-blur">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              YOUR LITTLE CORNER OF BIG IDEAS
            </div>
            <h1 className="hub-title text-balance font-display text-4xl font-extrabold leading-[1.02] tracking-[-.045em] text-[#242039] sm:text-6xl lg:text-[4.3rem]">
              Masti Majja HUB
              <span className="mt-2 block text-[#6C4CC2]">Make a little magic.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#504A64] sm:text-lg">
              A playful digital playground for gestures, expression, drawing, and voice. Explore real-time hand, face, and spatial drawing workspaces in your browser; pick a space, follow your curiosity, and see what you can make.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenWorkspace('gesture-lab')}
                className="hub-primary-button inline-flex items-center gap-2 rounded-full bg-[#6C4CC2] px-5 py-3 text-sm font-bold text-white shadow-[0_10px_24px_rgba(89,57,169,.28)] transition hover:bg-[#5637A5] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#6C4CC2]"
              >
                Jump into the fun <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenWorkspace('voice-studio')}
                className="hub-secondary-button inline-flex items-center gap-2 rounded-full border border-[#D9D1EF] bg-white/65 px-5 py-3 text-sm font-bold text-[#39314D] transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#6C4CC2]"
              >
                <Mic className="h-4 w-4" aria-hidden="true" /> Try Voice Studio
              </button>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-[#625B72]">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-[#39896C]" aria-hidden="true" /> Camera processing stays on-device</span>
              <span className="inline-flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-[#D27B37]" aria-hidden="true" /> Four creative workspaces</span>
            </div>
          </div>

          <div className="hub-product-panel mx-auto w-full max-w-[520px]" aria-label="Masti Majja HUB workspace capabilities">
            <div className="hub-product-panel-head">
              <span className="hub-product-indicator" aria-hidden="true" />
              <span>INTERACTIVE WORKSPACES</span>
              <span className="ml-auto font-mono text-[10px] tracking-normal">01 — 04</span>
            </div>
            <div className="hub-product-summary">
              <p className="text-xs font-semibold uppercase tracking-[.12em]">Built for real-time interaction</p>
              <p className="mt-2 text-xl font-bold tracking-tight">A focused space for seeing, moving, and making.</p>
              <p className="mt-2 text-sm leading-6">On-device vision tools, an expressive canvas, and multilingual speech in one browser workspace.</p>
            </div>
            <div className="hub-capability-list">
              <div><span className="hub-capability-icon"><Hand aria-hidden="true" /></span><span><strong>Gesture recognition</strong><small>Hand pose tracking</small></span><span className="hub-capability-index">01</span></div>
              <div><span className="hub-capability-icon"><ScanFace aria-hidden="true" /></span><span><strong>Face tracking</strong><small>Expression &amp; head direction</small></span><span className="hub-capability-index">02</span></div>
              <div><span className="hub-capability-icon"><AudioLines aria-hidden="true" /></span><span><strong>Voice &amp; drawing</strong><small>Speech notes and air canvas</small></span><span className="hub-capability-index">03</span></div>
            </div>
          </div>
        </div>
        <div className="hub-hero-footer relative z-10 mt-7 flex items-center justify-between border-t border-[#D9D1EF]/70 pt-4 text-[11px] font-semibold text-[#756C88] sm:mt-0">
          <span>A playground for your hands, face, ideas &amp; voice</span><span className="hidden sm:inline">Curiosity looks good on you.</span>
        </div>
      </section>

      <section className="mt-12 sm:mt-16" aria-labelledby="workspaces-heading">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
          <div>
            <p className="hub-section-kicker">PICK YOUR PLAYGROUND</p>
            <h2 id="workspaces-heading" className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#252137] sm:text-3xl">Four ways to make some masti</h2>
          </div>
          <span className="hidden rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#756C88] shadow-sm sm:inline-flex">Choose a card to get started <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" /></span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {workspaces.map(({id, title, eyebrow, description, icon: Icon, tone, number, action}) => (
            <article key={id} className={`hub-workspace-card hub-tone-${tone} group`}>
              <button type="button" onClick={() => onOpenWorkspace(id)} aria-label={`${action}: ${title}`} className="hub-card-button flex h-full w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6C4CC2]">
                <div className="flex items-start justify-between">
                  <span className="hub-icon-stage" aria-hidden="true"><Icon className="h-7 w-7" strokeWidth={1.8} /></span>
                  <span className="hub-card-number">{number}</span>
                </div>
                <p className="hub-card-kicker mt-5">{eyebrow}</p>
                <h3 className="mt-1 font-display text-xl font-extrabold tracking-tight text-[#28243A]">{title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-[#625D70]">{description}</p>
                <span className="hub-card-action mt-5 inline-flex items-center gap-1.5 text-sm font-bold">{action}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_.85fr]" aria-label="Privacy and setup guidance">
        <div className="hub-info-card flex gap-4 rounded-3xl p-5 sm:p-6">
          <span className="hub-info-icon hub-info-green"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
          <div><p className="font-display text-base font-extrabold text-[#28243A]">Your privacy, plainly</p><p className="mt-1 text-sm leading-6 text-[#625D70]">Camera frames for Gesture Lab, Face Tracking, and Air Canvas are processed in your browser. Voice Studio can send recorded audio to its configured speech provider for transcription; review its engine and privacy settings before use.</p></div>
        </div>
        <div className="hub-info-card flex gap-4 rounded-3xl p-5 sm:p-6">
          <span className="hub-info-icon hub-info-yellow"><SunMedium className="h-5 w-5" aria-hidden="true" /></span>
          <div><p className="font-display text-base font-extrabold text-[#28243A]">Ready, set, explore</p><p className="mt-1 text-sm leading-6 text-[#625D70]">Camera tools ask for permission only when you start. For best tracking, use a well-lit space and keep your hands or face comfortably in frame.</p></div>
        </div>
      </section>
    </div>
  );
}
