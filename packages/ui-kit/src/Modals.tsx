import React from "react";
import { X } from "lucide-react";

export interface ShortcutItem {
  keys: string;
  action: string;
}

export const ShortcutsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  shortcuts: ShortcutItem[];
}> = ({ open, onClose, shortcuts }) => {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--rl-border)] bg-[var(--rl-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--rl-text)]">Keyboard Shortcuts</h2>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--rl-muted)] hover:bg-white/10 hover:text-[var(--rl-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-2">
          {shortcuts.map((s) => (
            <div
              key={s.keys}
              className="flex items-center justify-between rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] px-3 py-2 text-xs"
            >
              <span className="text-[var(--rl-muted)]">{s.action}</span>
              <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--rl-accent)]">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export interface TourStep {
  title: string;
  body: string;
}

export const OnboardingTour: React.FC<{
  open: boolean;
  steps: TourStep[];
  stepIdx: number;
  onNext: () => void;
  onClose: () => void;
}> = ({ open, steps, stepIdx, onNext, onClose }) => {
  if (!open || !steps[stepIdx]) return null;
  const step = steps[stepIdx];
  const isLast = stepIdx >= steps.length - 1;
  return (
    <div
      role="dialog"
      aria-label="Quick tour"
      className="fixed bottom-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-cyan-400/50 bg-[var(--rl-surface)] p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--rl-accent)]">
        <span>
          TOUR {stepIdx + 1} / {steps.length}
        </span>
        <button type="button" onClick={onClose} className="text-[var(--rl-muted)] hover:text-[var(--rl-text)]">
          Skip
        </button>
      </div>
      <h3 className="mt-1 text-sm font-bold text-[var(--rl-text)]">{step.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-[var(--rl-muted)]">{step.body}</p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={isLast ? onClose : onNext}
          className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
        >
          {isLast ? "Get Started" : "Next"}
        </button>
      </div>
    </div>
  );
};
