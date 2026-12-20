import React, { useEffect, useRef } from "react";

export interface ChartSeries {
  label: string;
  color: string;
  values: number[];
}

export const RollingChart: React.FC<{
  title: string;
  series: ChartSeries[];
  minY?: number;
  maxY?: number;
  height?: number;
}> = ({ title, series, minY, maxY, height = 128 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = height;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal grid
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    let lo = minY ?? Infinity;
    let hi = maxY ?? -Infinity;
    if (minY === undefined || maxY === undefined) {
      for (const s of series) {
        for (const v of s.values) {
          if (minY === undefined && v < lo) lo = v;
          if (maxY === undefined && v > hi) hi = v;
        }
      }
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        lo = -1;
        hi = 1;
      }
      if (Math.abs(hi - lo) < 1e-4) {
        lo -= 0.5;
        hi += 0.5;
      }
    }

    // Zero baseline if in range
    if (lo < 0 && hi > 0) {
      const zy = h - ((0 - lo) / (hi - lo)) * (h - 14) - 7;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, zy);
      ctx.lineTo(w, zy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const s of series) {
      if (s.values.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      const len = s.values.length;
      for (let i = 0; i < len; i++) {
        const px = (i / (len - 1)) * w;
        const norm = (s.values[i] - lo) / Math.max(1e-6, hi - lo);
        const py = h - 7 - norm * (h - 14);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    ctx.restore();
  }, [series, minY, maxY, height]);

  return (
    <div className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-2.5">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-[var(--rl-text)]">{title}</span>
        <div className="flex flex-wrap items-center gap-2.5">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--rl-muted)]">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <canvas ref={canvasRef} style={{ height }} className="block w-full" />
    </div>
  );
};
