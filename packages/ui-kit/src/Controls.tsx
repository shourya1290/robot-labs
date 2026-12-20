import React from "react";

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  sub?: string;
  accent?: "default" | "cyan" | "emerald" | "amber" | "rose";
}> = ({ label, value, sub, accent = "default" }) => {
  const accentCls =
    accent === "cyan"
      ? "text-cyan-400"
      : accent === "emerald"
        ? "text-emerald-400"
        : accent === "amber"
          ? "text-amber-400"
          : accent === "rose"
            ? "text-rose-400"
            : "text-[var(--rl-text)]";

  return (
    <div className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-3 py-2">
      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[var(--rl-muted)]">
        {label}
      </div>
      <div className={`mt-0.5 truncate font-mono text-sm font-bold tabular-nums ${accentCls}`}>
        {value}
      </div>
      {sub && <div className="truncate font-mono text-[10px] text-[var(--rl-muted)]">{sub}</div>}
    </div>
  );
};

export const SliderField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  tooltip?: string;
  decimals?: number;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step, unit = "", tooltip, decimals = 2, onChange }) => (
  <label className="block space-y-1 text-xs" title={tooltip}>
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium text-[var(--rl-text)]">{label}</span>
      <span className="font-mono text-[11px] tabular-nums text-[var(--rl-accent)]">
        {value.toFixed(decimals)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-cyan-400"
    />
  </label>
);
