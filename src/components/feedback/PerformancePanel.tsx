import {useState} from 'react';
import {ChevronDown, ChevronUp} from 'lucide-react';
import type {ModelLoadState, PerformanceMetrics} from '../../types/vision';

interface PerformancePanelProps {
  metrics: PerformanceMetrics;
  modelState: ModelLoadState;
  defaultExpanded?: boolean;
}

export function PerformancePanel({
  metrics,
  modelState,
  defaultExpanded = false,
}: PerformancePanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <section
      aria-label="Measured runtime performance"
      className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#272B33] dark:bg-[#14161A]"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-[#111315] transition-colors hover:bg-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C27814] dark:text-[#F3F4F6] dark:hover:bg-[#1D2026] dark:focus-visible:outline-[#E5A032]"
      >
        <span className="flex items-center gap-3">
          <span>Runtime Telemetry</span>
          <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#9CA3AF]">
            {metrics.inferenceFps.toFixed(1)} inf/s · {metrics.avgInferenceMs.toFixed(1)} ms avg
          </span>
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#52525B] dark:text-[#9CA3AF]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#52525B] dark:text-[#9CA3AF]" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#E4E4E7] px-4 py-3 text-xs dark:border-[#272B33]">
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Inference rate</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.inferenceFps.toFixed(1)} fps
            </div>
          </div>
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Overlay render rate</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.renderFps.toFixed(1)} fps
            </div>
          </div>
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Avg / Recent latency</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.avgInferenceMs.toFixed(1)} / {metrics.recentInferenceMs.toFixed(1)} ms
            </div>
          </div>
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Worst latency</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.worstInferenceMs.toFixed(1)} ms
            </div>
          </div>
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Skipped / throttled frames</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.droppedFrames}
            </div>
          </div>
          <div>
            <div className="text-[#52525B] dark:text-[#9CA3AF]">Model load time</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#111315] dark:text-[#F3F4F6]">
              {metrics.modelLoadMs !== null ? `${metrics.modelLoadMs} ms` : '—'}
              {modelState.source ? ` (${modelState.source})` : ''}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
