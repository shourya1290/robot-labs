import React, { useRef, useState } from "react";

export const VirtualJoystick: React.FC<{
  onChange: (axes: { x: number; y: number }) => void;
  size?: number;
}> = ({ onChange, size = 104 }) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ dx: 0, dy: 0 });
  const maxR = size * 0.34;

  const update = (cxClient: number, cyClient: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let dx = cxClient - (rect.left + rect.width / 2);
    let dy = cyClient - (rect.top + rect.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    setKnob({ dx, dy });
    onChange({ x: Number((dx / maxR).toFixed(3)), y: Number((-dy / maxR).toFixed(3)) });
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ dx: 0, dy: 0 });
    onChange({ x: 0, y: 0 });
  };

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label="Manual control virtual joystick"
      style={{ width: size, height: size, touchAction: "none" }}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        update(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current === e.pointerId) reset();
      }}
      onPointerCancel={(e) => {
        if (pointerIdRef.current === e.pointerId) reset();
      }}
      className="relative flex select-none items-center justify-center rounded-full border border-white/20 bg-slate-950/80 shadow-xl backdrop-blur-md"
    >
      <div className="pointer-events-none absolute inset-3 rounded-full border border-dashed border-white/15" />
      <div
        style={{ transform: `translate(${knob.dx}px, ${knob.dy}px)`, width: size * 0.4, height: size * 0.4 }}
        className="pointer-events-none rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 shadow-lg shadow-cyan-500/30"
      />
    </div>
  );
};
