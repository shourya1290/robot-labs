import React, { useEffect, useRef } from "react";
import {
  LineFollowerSnapshot,
  TrackSegmentStyle,
  TrackSpec,
  TrailSample,
  Vec2,
  maxWheelLinearSpeed,
  RobotPhysicalParams,
  sampleCatmullRom,
} from "@robot-labs/core";
import { drawDifferentialRobot, speedToColor } from "@robot-labs/ui-kit";

export type CanvasEditTool = "none" | "draw_solid" | "draw_dotted" | "place_start";

interface LineFollowerCanvasProps {
  track: TrackSpec;
  snapshot: LineFollowerSnapshot;
  robotParams: RobotPhysicalParams;
  editTool: CanvasEditTool;
  drawWidthMm: number;
  showGhost: boolean;
  showHeatTrail: boolean;
  zoom: number;
  colorBlind: boolean;
  lightTheme: boolean;
  replaySample: TrailSample | null;
  canvasExportRef: React.MutableRefObject<HTMLCanvasElement | null>;
  onCommitStroke: (pts: Vec2[], style: TrackSegmentStyle, widthM: number) => void;
  onPlaceStart: (x: number, y: number, yaw: number) => void;
}

export const LineFollowerCanvas: React.FC<LineFollowerCanvasProps> = ({
  track,
  snapshot,
  robotParams,
  editTool,
  drawWidthMm,
  showGhost,
  showHeatTrail,
  zoom,
  colorBlind,
  lightTheme,
  replaySample,
  canvasExportRef,
  onCommitStroke,
  onPlaceStart,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticKeyRef = useRef<string>("");
  const transformRef = useRef({ scale: 200, ox: 0, oy: 0 });
  const strokeRef = useRef<Vec2[] | null>(null);
  const placeAnchorRef = useRef<Vec2 | null>(null);

  useEffect(() => {
    canvasExportRef.current = canvasRef.current;
  }, [canvasExportRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const pad = 26;
    const baseScale = Math.min((w - pad * 2) / track.widthM, (h - pad * 2) / track.heightM);
    const scale = baseScale * zoom;
    const pose = replaySample ? { x: replaySample.x, y: replaySample.y, yaw: replaySample.yaw } : snapshot.physics.pose;

    let camX = track.widthM * 0.5;
    let camY = track.heightM * 0.5;
    if (zoom > 1.05 && editTool === "none") {
      const blend = Math.min(1, (zoom - 1.0) / 0.8);
      camX = camX * (1 - blend) + pose.x * blend;
      camY = camY * (1 - blend) + pose.y * blend;
    }

    const ox = w * 0.5 - camX * scale;
    const oy = h * 0.5 + camY * scale;
    transformRef.current = { scale, ox, oy };
    const wx = (x: number) => ox + x * scale;
    const wy = (y: number) => oy - y * scale;

    // Static layer cache (board, grid, vector track, finish gate)
    const staticKey = `${w}x${h}:${dpr}:${track.id}:${track.segments.length}:${track.startPose.x}:${track.startPose.y}:${zoom.toFixed(2)}:${camX.toFixed(2)}:${camY.toFixed(2)}:${lightTheme}:${Boolean(track.bitmapField)}`;
    if (!staticCanvasRef.current) {
      staticCanvasRef.current = document.createElement("canvas");
    }
    const sc = staticCanvasRef.current;
    if (staticKeyRef.current !== staticKey || sc.width !== canvas.width || sc.height !== canvas.height) {
      staticKeyRef.current = staticKey;
      sc.width = canvas.width;
      sc.height = canvas.height;
      const sctx = sc.getContext("2d");
      if (sctx) {
        sctx.save();
        sctx.scale(dpr, dpr);

        // Outer void
        sctx.fillStyle = lightTheme ? "#cbd5e1" : "#060911";
        sctx.fillRect(0, 0, w, h);

        // White/cream competition mat board with subtle drop shadow
        const bx = wx(0);
        const by = wy(track.heightM);
        const bw = track.widthM * scale;
        const bh = track.heightM * scale;
        sctx.shadowColor = "rgba(0,0,0,0.45)";
        sctx.shadowBlur = 18;
        sctx.fillStyle = "#f4f6f8";
        sctx.fillRect(bx, by, bw, bh);
        sctx.shadowBlur = 0;

        // 20 cm faint calibration grid
        sctx.strokeStyle = "rgba(15, 23, 42, 0.06)";
        sctx.lineWidth = 1;
        for (let gx = 0; gx <= track.widthM + 0.001; gx += 0.2) {
          sctx.beginPath();
          sctx.moveTo(wx(gx), wy(0));
          sctx.lineTo(wx(gx), wy(track.heightM));
          sctx.stroke();
        }
        for (let gy = 0; gy <= track.heightM + 0.001; gy += 0.2) {
          sctx.beginPath();
          sctx.moveTo(wx(0), wy(gy));
          sctx.lineTo(wx(track.widthM), wy(gy));
          sctx.stroke();
        }

        // Imported bitmap distance field visualization
        if (track.bitmapField) {
          const bf = track.bitmapField;
          const cw = (bf.widthM / bf.width) * scale;
          const ch = (bf.heightM / bf.height) * scale;
          sctx.fillStyle = "#0f172a";
          for (let iy = 0; iy < bf.height; iy++) {
            for (let ix = 0; ix < bf.width; ix++) {
              if ((bf.distances[iy * bf.width + ix] ?? 1) <= bf.lineHalfWidthM) {
                const worldX = (ix / bf.width) * bf.widthM;
                const worldY = (iy / bf.height) * bf.heightM;
                sctx.fillRect(wx(worldX), wy(worldY) - ch, cw + 0.6, ch + 0.6);
              }
            }
          }
        }

        // Vector track segments
        sctx.lineCap = "round";
        sctx.lineJoin = "round";
        for (const seg of track.segments) {
          if (seg.points.length < 2 || seg.style === "gap") continue;
          const pts = seg.spline
            ? sampleCatmullRom(seg.points, Boolean(seg.closed), 14)
            : seg.closed
              ? [...seg.points, seg.points[0]]
              : seg.points;
          if (pts.length < 2) continue;

          sctx.strokeStyle = "#0b0f17";
          sctx.lineWidth = Math.max(2.5, seg.widthM * scale);
          if (seg.style === "dotted") {
            sctx.setLineDash([
              Math.max(3, (seg.dashLengthM ?? 0.045) * scale),
              Math.max(3, (seg.gapLengthM ?? 0.035) * scale),
            ]);
          } else {
            sctx.setLineDash([]);
          }
          sctx.beginPath();
          sctx.moveTo(wx(pts[0].x), wy(pts[0].y));
          for (let i = 1; i < pts.length; i++) {
            sctx.lineTo(wx(pts[i].x), wy(pts[i].y));
          }
          sctx.stroke();
        }
        sctx.setLineDash([]);

        // Finish / Start Line gate
        const fl = track.finishLine;
        sctx.strokeStyle = "#10b981";
        sctx.lineWidth = 3;
        sctx.setLineDash([5, 4]);
        sctx.beginPath();
        sctx.moveTo(wx(fl.x1), wy(fl.y1));
        sctx.lineTo(wx(fl.x2), wy(fl.y2));
        sctx.stroke();
        sctx.setLineDash([]);

        sctx.restore();
      }
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(sc, 0, 0);

    ctx.save();
    ctx.scale(dpr, dpr);

    // Heat trail (colored by velocity)
    if (showHeatTrail && snapshot.trail.length >= 2) {
      const vMax = maxWheelLinearSpeed(robotParams);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      for (let i = 1; i < snapshot.trail.length; i++) {
        const a = snapshot.trail[i - 1];
        const b = snapshot.trail[i];
        ctx.strokeStyle = speedToColor(b.speedMps, vMax, colorBlind);
        ctx.beginPath();
        ctx.moveTo(wx(a.x), wy(a.y));
        ctx.lineTo(wx(b.x), wy(b.y));
        ctx.stroke();
      }
    }

    // Best lap ghost robot
    if (showGhost && snapshot.bestLapGhost.length > 0 && !replaySample) {
      const targetT = snapshot.currentLapTimeS;
      let ghost = snapshot.bestLapGhost[snapshot.bestLapGhost.length - 1];
      for (let i = 0; i < snapshot.bestLapGhost.length; i++) {
        if (snapshot.bestLapGhost[i].t >= targetT) {
          ghost = snapshot.bestLapGhost[i];
          break;
        }
      }
      drawDifferentialRobot(
        ctx,
        {
          ...snapshot.physics,
          pose: { x: ghost.x, y: ghost.y, yaw: ghost.yaw },
        },
        null,
        robotParams.wheelbaseM,
        scale,
        wx,
        wy,
        { alpha: 0.35, colorBlind }
      );
    }

    // Active robot (or scrubbed replay pose)
    const activePhys = replaySample
      ? { ...snapshot.physics, pose: { x: replaySample.x, y: replaySample.y, yaw: replaySample.yaw } }
      : snapshot.physics;
    drawDifferentialRobot(
      ctx,
      activePhys,
      replaySample ? null : snapshot.sensors,
      robotParams.wheelbaseM,
      scale,
      wx,
      wy,
      { alpha: 1.0, colorBlind }
    );

    // Live in-progress drawing stroke preview
    if (strokeRef.current && strokeRef.current.length >= 2) {
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = Math.max(2.5, (drawWidthMm / 1000) * scale);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(wx(strokeRef.current[0].x), wy(strokeRef.current[0].y));
      for (let i = 1; i < strokeRef.current.length; i++) {
        ctx.lineTo(wx(strokeRef.current[i].x), wy(strokeRef.current[i].y));
      }
      ctx.stroke();
    }

    ctx.restore();
  }, [track, snapshot, robotParams, editTool, drawWidthMm, showGhost, showHeatTrail, zoom, colorBlind, lightTheme, replaySample]);

  const toWorld = (clientX: number, clientY: number): Vec2 | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const { scale, ox, oy } = transformRef.current;
    return {
      x: Math.max(0.05, Math.min(track.widthM - 0.05, (px - ox) / scale)),
      y: Math.max(0.05, Math.min(track.heightM - 0.05, (oy - py) / scale)),
    };
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ touchAction: editTool !== "none" ? "none" : "auto" }}
      className={`block h-full w-full select-none rounded-2xl border border-[var(--rl-border)] ${
        editTool !== "none" ? "cursor-crosshair" : "cursor-default"
      }`}
      onPointerDown={(e) => {
        if (editTool === "none") return;
        const pt = toWorld(e.clientX, e.clientY);
        if (!pt) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        if (editTool === "place_start") {
          placeAnchorRef.current = pt;
        } else {
          strokeRef.current = [pt];
        }
      }}
      onPointerMove={(e) => {
        if (!strokeRef.current || (editTool !== "draw_solid" && editTool !== "draw_dotted")) return;
        const pt = toWorld(e.clientX, e.clientY);
        if (!pt) return;
        const prev = strokeRef.current[strokeRef.current.length - 1];
        if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.035) {
          strokeRef.current.push(pt);
        }
      }}
      onPointerUp={(e) => {
        if (editTool === "place_start" && placeAnchorRef.current) {
          const end = toWorld(e.clientX, e.clientY) ?? placeAnchorRef.current;
          const a = placeAnchorRef.current;
          const yaw = Math.hypot(end.x - a.x, end.y - a.y) > 0.04 ? Math.atan2(end.y - a.y, end.x - a.x) : 0;
          placeAnchorRef.current = null;
          onPlaceStart(a.x, a.y, yaw);
          return;
        }
        if (strokeRef.current && strokeRef.current.length >= 2) {
          const style: TrackSegmentStyle = editTool === "draw_dotted" ? "dotted" : "solid";
          onCommitStroke(strokeRef.current, style, drawWidthMm / 1000);
        }
        strokeRef.current = null;
      }}
    />
  );
};
