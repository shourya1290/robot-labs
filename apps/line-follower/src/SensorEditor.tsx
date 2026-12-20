import React, { useRef, useState } from "react";
import { SensorArrayConfig, Vec2, getSensorLocalPositions } from "@robot-labs/core";

export const SensorEditor: React.FC<{
  config: SensorArrayConfig;
  readings: number[];
  onChange: (next: SensorArrayConfig) => void;
}> = ({ config, readings, onChange }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const locals = getSensorLocalPositions(config);
  const w = 240;
  const h = 150;
  const scale = 950; // px per meter
  const cx = w * 0.36;
  const cy = h * 0.5;

  const toSvg = (p: Vec2) => ({ sx: cx + p.x * scale, sy: cy - p.y * scale });

  const updateSensorAtClient = (clientX: number, clientY: number, idx: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * w;
    const sy = ((clientY - rect.top) / rect.height) * h;
    const lx = Math.max(0.02, Math.min(0.14, (sx - cx) / scale));
    const ly = Math.max(-0.075, Math.min(0.075, (cy - sy) / scale));
    const base = getSensorLocalPositions(config);
    base[idx] = { x: Number(lx.toFixed(4)), y: Number(ly.toFixed(4)) };
    onChange({ ...config, customOffsets: base });
  };

  return (
    <div className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[var(--rl-text)]">Drag Sensors on Chassis</span>
        {config.customOffsets && (
          <button
            type="button"
            onClick={() => onChange({ ...config, customOffsets: undefined })}
            className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-white/20"
          >
            Reset Bar
          </button>
        )}
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        className="h-36 w-full select-none rounded-lg bg-slate-950/80"
        onPointerMove={(e) => {
          if (dragIdx !== null) updateSensorAtClient(e.clientX, e.clientY, dragIdx);
        }}
        onPointerUp={() => setDragIdx(null)}
        onPointerLeave={() => setDragIdx(null)}
      >
        {/* Chassis outline */}
        <rect x={cx - 48} y={cy - 44} width={86} height={88} rx={10} fill="#1e293b" stroke="#38bdf8" strokeWidth={1.5} />
        <rect x={cx - 28} y={cy - 54} width={34} height={10} rx={2} fill="#0f172a" stroke="#94a3b8" />
        <rect x={cx - 28} y={cy + 44} width={34} height={10} rx={2} fill="#0f172a" stroke="#94a3b8" />
        <polygon points={`${cx + 26},${cy} ${cx + 4},${cy - 14} ${cx + 4},${cy + 14}`} fill="#10b981" />

        {locals.map((p, i) => {
          const { sx, sy } = toSvg(p);
          const lit = (readings[i] ?? 0) > 0.35;
          return (
            <g
              key={i}
              style={{ cursor: "grab" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragIdx(i);
              }}
            >
              <line x1={cx + 38} y1={cy} x2={sx} y2={sy} stroke="rgba(148,163,184,0.3)" strokeWidth={1} />
              <circle
                cx={sx}
                cy={sy}
                r={5.5}
                fill={lit ? "#22d3ee" : "#334155"}
                stroke="#f8fafc"
                strokeWidth={1.2}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
