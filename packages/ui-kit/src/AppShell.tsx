import React from "react";
import {
  Eye,
  HelpCircle,
  Maximize2,
  Minimize2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useUiPrefs } from "./UiPrefsContext";

export const AppShell: React.FC<{
  title: string;
  subtitle: string;
  headerExtra?: React.ReactNode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  sidebar: React.ReactNode;
  bottomDrawer?: React.ReactNode;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenShortcuts: () => void;
  onOpenTour: () => void;
  children: React.ReactNode;
}> = ({
  title,
  subtitle,
  headerExtra,
  sidebarOpen,
  onToggleSidebar,
  sidebar,
  bottomDrawer,
  isFullscreen,
  onToggleFullscreen,
  onOpenShortcuts,
  onOpenTour,
  children,
}) => {
  const { prefs, setPrefs } = useUiPrefs();

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[var(--rl-bg)] text-[var(--rl-text)]">
      {/* Top Engineering Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rl-border)] bg-[var(--rl-surface)] px-3 py-2 sm:px-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-xs font-black text-slate-950 shadow">
            RL
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight sm:text-base">{title}</h1>
            <p className="hidden truncate text-[11px] text-[var(--rl-muted)] md:block">{subtitle}</p>
          </div>
          {headerExtra}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title="Toggle Light / Dark theme"
            aria-label="Toggle theme"
            onClick={() => setPrefs((p) => ({ ...p, theme: p.theme === "dark" ? "light" : "dark" }))}
            className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
          >
            {prefs.theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Color-blind safe palette"
            aria-label="Toggle color-blind palette"
            onClick={() => setPrefs((p) => ({ ...p, colorBlind: !p.colorBlind }))}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
              prefs.colorBlind
                ? "border-cyan-400 bg-cyan-500/20 text-cyan-300"
                : "border-[var(--rl-border)] bg-[var(--rl-card)] text-[var(--rl-muted)]"
            }`}
          >
            <Eye className="inline h-3.5 w-3.5 mr-1" />
            CB
          </button>
          <button
            type="button"
            title="Toggle sound effects"
            aria-label="Toggle sound"
            onClick={() => setPrefs((p) => ({ ...p, soundEnabled: !p.soundEnabled }))}
            className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
          >
            {prefs.soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-cyan-400" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Guided 3-step tour"
            aria-label="Start tour"
            onClick={onOpenTour}
            className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            onClick={onOpenShortcuts}
            className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
          {onToggleFullscreen && (
            <button
              type="button"
              title="Fullscreen (F)"
              aria-label="Toggle fullscreen"
              onClick={onToggleFullscreen}
              className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            title="Toggle control sidebar"
            aria-label="Toggle control sidebar"
            onClick={onToggleSidebar}
            className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] p-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
          >
            {sidebarOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Workspace Body */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Dominant Simulation Stage + Bottom Drawer */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-[300px] flex-1 p-2 sm:p-3">{children}</div>
          {bottomDrawer && (
            <div className="max-h-60 overflow-y-auto border-t border-[var(--rl-border)] bg-[var(--rl-surface)] p-2.5 sm:p-3">
              {bottomDrawer}
            </div>
          )}
        </div>

        {/* Collapsible Right Control Sidebar */}
        {sidebarOpen && (
          <aside className="h-80 w-full shrink-0 overflow-y-auto border-t border-[var(--rl-border)] bg-[var(--rl-surface)] p-3 lg:h-auto lg:w-96 lg:border-l lg:border-t-0">
            {sidebar}
          </aside>
        )}
      </div>
    </div>
  );
};
