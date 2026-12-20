import React, { useEffect, useRef } from "react";
import {
  Direction,
  GridMazeSnapshot,
  LineMazeSnapshot,
  MazeGrid,
  WALL_E,
  WALL_N,
  WALL_S,
  WALL_W,
  cellCenterWorld,
} from "@robot-labs/core";
import { drawDifferentialRobot, speedToColor } from "@robot-labs/ui-kit";

export type MazeModeType = "line_maze" | "grid_maze";
export type MazeEditorTool = "none" | "toggle_edge" | "set_start" | "set_goal";

interface MazeCanvasProps {
  mazeType: MazeModeType;
  maze: MazeGrid;
  lineSnap: LineMazeSnapshot | null;
  gridSnap: GridMazeSnapshot | null;
  showFloodNumbers: boolean;
  showCompareOverlay: boolean;
  editorTool: MazeEditorTool;
  colorBlind: boolean;
  lightTheme: boolean;
  onToggleEdge: (r: number, c: number, dir: Direction) => void;
  onSetCellMarker: (kind: "start" | "goal", r: number, c: number) => void;
}

export const MazeCanvas: React.FC<MazeCanvasProps> = ({
  mazeType,
  maze,
  lineSnap,
  gridSnap,
  showFloodNumbers,
  showCompareOverlay,
  editorTool,
  colorBlind,
  lightTheme,
  onToggleEdge,
  onSetCellMarker,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef({ scale: 120, ox: 0, oy: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const totalW = maze.cols * maze.cellSizeM;
    const totalH = maze.rows * maze.cellSizeM;
    const pad = 24;
    const scale = Math.min((w - pad * 2) / totalW, (h - pad * 2) / totalH);
    const ox = (w - totalW * scale) * 0.5;
    const oy = (h + totalH * scale) * 0.5;
    viewRef.current = { scale, ox, oy };

    const wx = (x: number) => ox + x * scale;
    const wy = (y: number) => oy - y * scale;
    const csPx = maze.cellSizeM * scale;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = lightTheme ? "#cbd5e1" : "#060911";
    ctx.fillRect(0, 0, w, h);

    const bx = wx(0);
    const by = wy(totalH);
    ctx.fillStyle = mazeType === "line_maze" ? "#f4f6f8" : lightTheme ? "#f8fafc" : "#0e1628";
    ctx.fillRect(bx, by, totalW * scale, totalH * scale);

    if (mazeType === "grid_maze" && gridSnap) {
      // Explored & wrong path cell shading
      for (let r = 0; r < maze.rows; r++) {
        for (let c = 0; c < maze.cols; c++) {
          const idx = r * maze.cols + c;
          const x0 = wx(c * maze.cellSizeM);
          const y0 = wy((r + 1) * maze.cellSizeM);
          if (gridSnap.exploredSet.has(idx)) {
            ctx.fillStyle = gridSnap.wrongPathSet.has(idx)
              ? colorBlind
                ? "rgba(230, 159, 0, 0.20)"
                : "rgba(245, 158, 11, 0.16)"
              : colorBlind
                ? "rgba(86, 180, 233, 0.22)"
                : "rgba(34, 211, 238, 0.16)";
            ctx.fillRect(x0 + 1, y0 + 1, csPx - 2, csPx - 2);
          }
        }
      }

      // Goal bullseye cell
      const gc = cellCenterWorld(maze, maze.goal.r, maze.goal.c);
      ctx.fillStyle = colorBlind ? "rgba(0, 158, 115, 0.30)" : "rgba(16, 185, 129, 0.26)";
      ctx.fillRect(wx(maze.goal.c * maze.cellSizeM), wy((maze.goal.r + 1) * maze.cellSizeM), csPx, csPx);
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(wx(gc.x), wy(gc.y), Math.max(4, csPx * 0.18), 0, Math.PI * 2);
      ctx.fill();

      // Start marker
      const sc = cellCenterWorld(maze, maze.start.r, maze.start.c);
      ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
      ctx.fillRect(wx(sc.x) - csPx * 0.2, wy(sc.y) - csPx * 0.2, csPx * 0.4, csPx * 0.4);

      // Flood fill numbers overlay
      if (showFloodNumbers && gridSnap.floodDistances.length === maze.rows * maze.cols) {
        ctx.fillStyle = lightTheme ? "rgba(15, 23, 42, 0.68)" : "rgba(226, 232, 240, 0.72)";
        ctx.font = `600 ${Math.max(8, Math.min(13, csPx * 0.32))}px ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let r = 0; r < maze.rows; r++) {
          for (let c = 0; c < maze.cols; c++) {
            const d = gridSnap.floodDistances[r * maze.cols + c];
            if (d < 999) {
              const p = cellCenterWorld(maze, r, c);
              ctx.fillText(String(d), wx(p.x), wy(p.y));
            }
          }
        }
      }

      // Maze walls with rounded caps
      ctx.strokeStyle = lightTheme ? "#0f172a" : "#cbd5e1";
      ctx.lineWidth = Math.max(2, csPx * 0.11);
      ctx.lineCap = "round";
      for (let r = 0; r < maze.rows; r++) {
        for (let c = 0; c < maze.cols; c++) {
          const wMask = maze.walls[r * maze.cols + c];
          const xL = wx(c * maze.cellSizeM);
          const xR = wx((c + 1) * maze.cellSizeM);
          const yB = wy(r * maze.cellSizeM);
          const yT = wy((r + 1) * maze.cellSizeM);
          ctx.beginPath();
          if (wMask & WALL_N) {
            ctx.moveTo(xL, yT);
            ctx.lineTo(xR, yT);
          }
          if (wMask & WALL_E) {
            ctx.moveTo(xR, yT);
            ctx.lineTo(xR, yB);
          }
          if (r === 0 && (wMask & WALL_S)) {
            ctx.moveTo(xL, yB);
            ctx.lineTo(xR, yB);
          }
          if (c === 0 && (wMask & WALL_W)) {
            ctx.moveTo(xL, yT);
            ctx.lineTo(xL, yB);
          }
          ctx.stroke();
        }
      }

      // Compare / Exploration vs Shortest path trails
      if (showCompareOverlay && gridSnap.exploredTrail.length >= 2) {
        ctx.strokeStyle = colorBlind ? "rgba(230, 159, 0, 0.72)" : "rgba(245, 158, 11, 0.65)";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(wx(gridSnap.exploredTrail[0].x), wy(gridSnap.exploredTrail[0].y));
        for (let i = 1; i < gridSnap.exploredTrail.length; i++) {
          ctx.lineTo(wx(gridSnap.exploredTrail[i].x), wy(gridSnap.exploredTrail[i].y));
        }
        ctx.stroke();
      }

      if (gridSnap.shortestPath.length >= 2 && (gridSnap.phase === "speedrun" || gridSnap.phase === "solved" || showCompareOverlay)) {
        ctx.strokeStyle = colorBlind ? "#009e73" : "#10b981";
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        const p0 = cellCenterWorld(maze, gridSnap.shortestPath[0].r, gridSnap.shortestPath[0].c);
        ctx.moveTo(wx(p0.x), wy(p0.y));
        for (let i = 1; i < gridSnap.shortestPath.length; i++) {
          const p = cellCenterWorld(maze, gridSnap.shortestPath[i].r, gridSnap.shortestPath[i].c);
          ctx.lineTo(wx(p.x), wy(p.y));
        }
        ctx.stroke();
      }

      // Micromouse triangle/chassis robot
      drawDifferentialRobot(ctx, gridSnap.physics, null, 0.09, scale, wx, wy, { colorBlind });
    } else if (mazeType === "line_maze" && lineSnap) {
      // Faint grid cells for editor clarity
      ctx.strokeStyle = "rgba(15, 23, 42, 0.06)";
      ctx.lineWidth = 1;
      for (let r = 0; r <= maze.rows; r++) {
        ctx.beginPath();
        ctx.moveTo(wx(0), wy(r * maze.cellSizeM));
        ctx.lineTo(wx(totalW), wy(r * maze.cellSizeM));
        ctx.stroke();
      }
      for (let c = 0; c <= maze.cols; c++) {
        ctx.beginPath();
        ctx.moveTo(wx(c * maze.cellSizeM), wy(0));
        ctx.lineTo(wx(c * maze.cellSizeM), wy(totalH));
        ctx.stroke();
      }

      // Tape corridors (thick rounded black lines)
      ctx.strokeStyle = "#0b0f17";
      ctx.lineWidth = Math.max(4, 0.02 * scale);
      ctx.lineCap = "round";
      for (let r = 0; r < maze.rows; r++) {
        for (let c = 0; c < maze.cols; c++) {
          const wMask = maze.walls[r * maze.cols + c];
          const p1 = cellCenterWorld(maze, r, c);
          if ((wMask & WALL_N) === 0 && r + 1 < maze.rows) {
            const p2 = cellCenterWorld(maze, r + 1, c);
            ctx.beginPath();
            ctx.moveTo(wx(p1.x), wy(p1.y));
            ctx.lineTo(wx(p2.x), wy(p2.y));
            ctx.stroke();
          }
          if ((wMask & WALL_E) === 0 && c + 1 < maze.cols) {
            const p2 = cellCenterWorld(maze, r, c + 1);
            ctx.beginPath();
            ctx.moveTo(wx(p1.x), wy(p1.y));
            ctx.lineTo(wx(p2.x), wy(p2.y));
            ctx.stroke();
          }
        }
      }

      // Start (S) and Goal (F) markers
      const sp = cellCenterWorld(maze, maze.start.r, maze.start.c);
      const gp = cellCenterWorld(maze, maze.goal.r, maze.goal.c);
      const boxS = Math.max(16, csPx * 0.42);
      ctx.fillStyle = "#475569";
      ctx.fillRect(wx(sp.x) - boxS / 2, wy(sp.y) - boxS / 2, boxS, boxS);
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.max(10, boxS * 0.6)}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("S", wx(sp.x), wy(sp.y));

      ctx.fillStyle = "#10b981";
      ctx.fillRect(wx(gp.x) - boxS / 2, wy(gp.y) - boxS / 2, boxS, boxS);
      ctx.fillStyle = "#052e16";
      ctx.fillText("F", wx(gp.x), wy(gp.y));

      // Exploration trail vs Optimal speed-run trail (speed colored!)
      if (showCompareOverlay || lineSnap.phase === "exploring") {
        if (lineSnap.exploredTrail.length >= 2) {
          ctx.strokeStyle = colorBlind ? "rgba(230, 159, 0, 0.85)" : "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(wx(lineSnap.exploredTrail[0].x), wy(lineSnap.exploredTrail[0].y));
          for (let i = 1; i < lineSnap.exploredTrail.length; i++) {
            ctx.lineTo(wx(lineSnap.exploredTrail[i].x), wy(lineSnap.exploredTrail[i].y));
          }
          ctx.stroke();
        }
      }

      if (lineSnap.optimalTrail.length >= 2) {
        ctx.lineWidth = 3.4;
        for (let i = 1; i < lineSnap.optimalTrail.length; i++) {
          const a = lineSnap.optimalTrail[i - 1];
          const b = lineSnap.optimalTrail[i];
          ctx.strokeStyle = speedToColor(b.speedMps, 1.5, colorBlind);
          ctx.beginPath();
          ctx.moveTo(wx(a.x), wy(a.y));
          ctx.lineTo(wx(b.x), wy(b.y));
          ctx.stroke();
        }
      }

      // Differential robot with rotating wheels + 8 glowing IR sensors
      drawDifferentialRobot(ctx, lineSnap.physics, lineSnap.sensors, 0.14, scale, wx, wy, { colorBlind });
    }

    ctx.restore();
  }, [mazeType, maze, lineSnap, gridSnap, showFloodNumbers, showCompareOverlay, colorBlind, lightTheme]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (editorTool === "none") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { scale, ox, oy } = viewRef.current;
    const worldX = (px - ox) / scale;
    const worldY = (oy - py) / scale;
    const c = Math.floor(worldX / maze.cellSizeM);
    const r = Math.floor(worldY / maze.cellSizeM);
    if (r < 0 || r >= maze.rows || c < 0 || c >= maze.cols) return;

    if (editorTool === "set_start") {
      onSetCellMarker("start", r, c);
      return;
    }
    if (editorTool === "set_goal") {
      onSetCellMarker("goal", r, c);
      return;
    }

    // Determine nearest cell edge to toggle corridor/wall
    const fx = worldX / maze.cellSizeM - c;
    const fy = worldY / maze.cellSizeM - r;
    const dists: [Direction, number][] = [
      [0, 1 - fy], // N
      [1, 1 - fx], // E
      [2, fy],     // S
      [3, fx],     // W
    ];
    dists.sort((a, b) => a[1] - b[1]);
    onToggleEdge(r, c, dists[0][0]);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className={`block h-full w-full select-none rounded-2xl border border-[var(--rl-border)] ${
        editorTool !== "none" ? "cursor-crosshair" : "cursor-default"
      }`}
    />
  );
};
