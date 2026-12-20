import { useEffect, useRef, useState } from "react";
import {
  Direction,
  GridAlgorithm,
  GridMazeRunMode,
  GridMazeSim,
  LINE_MAZE_PRESETS,
  LineMazeRunMode,
  LineMazeSim,
  MazeGrid,
  generateMaze,
  simplifyLsrb,
  togglePassage,
} from "@robot-labs/core";
import {
  AppShell,
  OnboardingTour,
  RollingChart,
  ShortcutsModal,
  SliderField,
  StatCard,
  useUiPrefs,
} from "@robot-labs/ui-kit";
import {
  Dices,
  Flag,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import { MazeCanvas, MazeEditorTool, MazeModeType } from "./MazeCanvas";

const BEST_TIMES_KEY = "robot_labs_maze_best_times_v1";

type SidebarTab = "run" | "maze" | "about";

export default function App() {
  const { prefs, playBeep } = useUiPrefs();

  const [mazeType, setMazeType] = useState<MazeModeType>("line_maze");
  const [lineMaze, setLineMaze] = useState<MazeGrid>(() => LINE_MAZE_PRESETS[0]);
  const [gridSize, setGridSize] = useState<8 | 12 | 16>(12);
  const [gridSeed, setGridSeed] = useState<number>(2026);
  const [lineSeed, setLineSeed] = useState<number>(104);
  const [gridMaze, setGridMaze] = useState<MazeGrid>(() =>
    generateMaze({ rows: 12, cols: 12, cellSizeM: 0.18, seed: 2026, centerGoal: true })
  );

  // Run settings
  const [totalAttempts, setTotalAttempts] = useState<number>(3);
  const [stopWhenComplete, setStopWhenComplete] = useState<boolean>(false);
  const [lineRunMode, setLineRunMode] = useState<LineMazeRunMode>("explore_then_speedrun");
  const [gridRunMode, setGridRunMode] = useState<GridMazeRunMode>("explore_then_speedrun");
  const [gridAlgo, setGridAlgo] = useState<GridAlgorithm>("flood_fill_live");
  const [straightSpeedNorm, setStraightSpeedNorm] = useState<number>(0.92);
  const [cornerSpeedNorm, setCornerSpeedNorm] = useState<number>(0.36);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1.0);
  const [timeScale, setTimeScale] = useState<number>(1.0);

  // Toggles
  const [showFloodNumbers, setShowFloodNumbers] = useState<boolean>(true);
  const [showCompareOverlay, setShowCompareOverlay] = useState<boolean>(true);
  const [sensorNoise, setSensorNoise] = useState<boolean>(false);
  const [encoderDrift, setEncoderDrift] = useState<boolean>(false);
  const [speedVariationGrid, setSpeedVariationGrid] = useState<boolean>(true);
  const [editorTool, setEditorTool] = useState<MazeEditorTool>("none");

  const [running, setRunning] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("run");
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [tourOpen, setTourOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("robot_labs_ms_tour_done") !== "1";
    } catch {
      return false;
    }
  });
  const [tourStep, setTourStep] = useState<number>(0);
  const [bestTimes, setBestTimes] = useState<Record<string, number>>(() => {
    try {
      const r = window.localStorage.getItem(BEST_TIMES_KEY);
      return r ? JSON.parse(r) : {};
    } catch {
      return {};
    }
  });
  const [, setTick] = useState(0);

  const lineSimRef = useRef<LineMazeSim | null>(null);
  const gridSimRef = useRef<GridMazeSim | null>(null);
  if (!lineSimRef.current) {
    lineSimRef.current = new LineMazeSim({ maze: lineMaze, totalAttempts, stopWhenMapComplete: stopWhenComplete, runMode: lineRunMode });
  }
  if (!gridSimRef.current) {
    gridSimRef.current = new GridMazeSim({ maze: gridMaze, algorithm: gridAlgo, runMode: gridRunMode, totalAttempts: 2 });
  }

  // Sync settings to sims
  useEffect(() => {
    const ls = lineSimRef.current!;
    ls.totalAttempts = totalAttempts;
    ls.stopWhenMapComplete = stopWhenComplete;
    ls.runMode = lineRunMode;
    ls.straightSpeedNorm = straightSpeedNorm;
    ls.cornerSpeedNorm = cornerSpeedNorm;
    ls.speedMultiplier = speedMultiplier;

    const gs = gridSimRef.current!;
    gs.algorithm = gridAlgo;
    gs.runMode = gridRunMode;
    gs.totalAttempts = Math.max(2, Math.min(10, totalAttempts));
    gs.speedMultiplier = speedMultiplier;
    gs.speedVariation = speedVariationGrid;
    gs.sensorNoise = sensorNoise;
    gs.encoderDrift = encoderDrift;
  }, [
    totalAttempts,
    stopWhenComplete,
    lineRunMode,
    gridRunMode,
    gridAlgo,
    straightSpeedNorm,
    cornerSpeedNorm,
    speedMultiplier,
    speedVariationGrid,
    sensorNoise,
    encoderDrift,
  ]);

  const activeMaze = mazeType === "line_maze" ? lineMaze : gridMaze;

  const handleReset = () => {
    setRunning(false);
    if (mazeType === "line_maze") lineSimRef.current!.reset();
    else gridSimRef.current!.reset();
    setTick((t) => t + 1);
  };

  const handleNewRandomMaze = (customSeed?: number) => {
    setRunning(false);
    const nextSeed = customSeed ?? Math.floor(Math.random() * 9000) + 100;
    if (mazeType === "line_maze") {
      setLineSeed(nextSeed);
      const m = generateMaze({
        rows: 7,
        cols: 7,
        cellSizeM: 0.28,
        seed: nextSeed,
        centerGoal: false,
        loopChance: 0,
      });
      setLineMaze(m);
      lineSimRef.current!.setMaze(m);
    } else {
      setGridSeed(nextSeed);
      const m = generateMaze({
        rows: gridSize,
        cols: gridSize,
        cellSizeM: gridSize === 16 ? 0.14 : gridSize === 12 ? 0.18 : 0.24,
        seed: nextSeed,
        centerGoal: true,
        loopChance: 0.08,
      });
      setGridMaze(m);
      gridSimRef.current!.setMaze(m);
    }
    setTick((t) => t + 1);
  };

  const handleGridSizeChange = (sz: 8 | 12 | 16) => {
    setRunning(false);
    setGridSize(sz);
    const m = generateMaze({
      rows: sz,
      cols: sz,
      cellSizeM: sz === 16 ? 0.14 : sz === 12 ? 0.18 : 0.24,
      seed: gridSeed,
      centerGoal: true,
      loopChance: 0.08,
    });
    setGridMaze(m);
    gridSimRef.current!.setMaze(m);
    setTick((t) => t + 1);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Keyboard shortcuts matching reference + accessibility
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setEditorTool("none");
        return;
      }
      if (k === " ") {
        e.preventDefault();
        setRunning((r) => !r);
      } else if (k === "n") {
        e.preventDefault();
        setRunning(false);
        const sim = mazeType === "line_maze" ? lineSimRef.current! : gridSimRef.current!;
        for (let i = 0; i < 6; i++) sim.step();
        setTick((t) => t + 1);
      } else if (k === "r") {
        e.preventDefault();
        handleReset();
      } else if (k === "m") {
        e.preventDefault();
        handleNewRandomMaze();
      } else if (k === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Main 240 Hz fixed-timestep loop
  useEffect(() => {
    if (!running) return;
    let rafId = 0;
    let last = performance.now();
    let accum = 0;

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      accum += frameDt * timeScale;

      const sim = mazeType === "line_maze" ? lineSimRef.current! : gridSimRef.current!;
      let steps = 0;
      while (accum >= sim.fixedDt && steps < 64) {
        sim.step();
        accum -= sim.fixedDt;
        steps++;
      }

      const phase = mazeType === "line_maze" ? lineSimRef.current!.getSnapshot().phase : gridSimRef.current!.getSnapshot().phase;
      if (phase === "solved") {
        setRunning(false);
        playBeep(920, 160);
        const key = `${mazeType}:${activeMaze.id}`;
        const finalTime =
          mazeType === "line_maze"
            ? lineSimRef.current!.getSnapshot().attempts.find((a) => a.isFinal)?.timeS
            : gridSimRef.current!.getSnapshot().attempts.find((a) => a.isFinal)?.timeS;
        if (finalTime !== undefined) {
          setBestTimes((prev) => {
            if (prev[key] !== undefined && prev[key] <= finalTime) return prev;
            const next = { ...prev, [key]: finalTime };
            try {
              window.localStorage.setItem(BEST_TIMES_KEY, JSON.stringify(next));
            } catch {}
            return next;
          });
        }
      }

      setTick((t) => (t + 1) % 100000);
      if (phase !== "solved") {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [running, mazeType, timeScale, activeMaze.id, playBeep]);

  const lineSnap = mazeType === "line_maze" ? lineSimRef.current!.getSnapshot() : null;
  const gridSnap = mazeType === "grid_maze" ? gridSimRef.current!.getSnapshot() : null;
  const phase = lineSnap ? lineSnap.phase : gridSnap!.phase;
  const attemptNum = lineSnap ? lineSnap.attempt : gridSnap!.attempt;
  const attemptsTotal = lineSnap ? lineSnap.totalAttempts : gridSnap!.totalAttempts;
  const isFinalBanner = phase === "speedrun" || (phase === "solved" && attemptNum === attemptsTotal);

  const handleToggleEdge = (r: number, c: number, dir: Direction) => {
    setRunning(false);
    const nextWalls = activeMaze.walls.slice();
    const currentlyOpen = (nextWalls[r * activeMaze.cols + c] & (1 << dir)) === 0;
    togglePassage(nextWalls, activeMaze.rows, activeMaze.cols, r, c, dir, !currentlyOpen);
    const updated = { ...activeMaze, id: `${activeMaze.id}_edited`, walls: nextWalls };
    if (mazeType === "line_maze") {
      setLineMaze(updated);
      lineSimRef.current!.setMaze(updated);
    } else {
      setGridMaze(updated);
      gridSimRef.current!.setMaze(updated);
    }
    setTick((t) => t + 1);
  };

  const handleSetMarker = (kind: "start" | "goal", r: number, c: number) => {
    setRunning(false);
    const updated = {
      ...activeMaze,
      id: `${activeMaze.id}_edited`,
      [kind]: { r, c },
    };
    if (mazeType === "line_maze") {
      setLineMaze(updated);
      lineSimRef.current!.setMaze(updated);
    } else {
      setGridMaze(updated);
      gridSimRef.current!.setMaze(updated);
    }
    setEditorTool("none");
    setTick((t) => t + 1);
  };

  const lsrbPreview = lineSnap ? simplifyLsrb(lineSnap.rawTurns) : null;
  const bestKey = `${mazeType}:${activeMaze.id}`;
  const bestTimeVal = bestTimes[bestKey];

  const sidebarContent = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-1">
        {(
          [
            ["run", "Solve & Speed"],
            ["maze", "Maze Editor"],
            ["about", "Algorithms"],
          ] as const
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSidebarTab(id)}
            className={`rounded-lg py-1.5 font-semibold ${
              sidebarTab === id ? "bg-cyan-500 text-slate-950" : "text-[var(--rl-muted)]"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {sidebarTab === "run" && (
        <div className="space-y-3">
          {/* Playback */}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (phase === "solved") handleReset();
                setRunning((r) => !r);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2 font-bold text-slate-950 hover:bg-cyan-400"
            >
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {running ? "Pause" : phase === "solved" ? "Run Again" : "Start"}
            </button>
            <button
              type="button"
              title="Step (N)"
              onClick={() => {
                setRunning(false);
                const sim = mazeType === "line_maze" ? lineSimRef.current! : gridSimRef.current!;
                for (let i = 0; i < 6; i++) sim.step();
                setTick((t) => t + 1);
              }}
              className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-2.5 py-2 hover:bg-white/10"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Reset (R)"
              onClick={handleReset}
              className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-2.5 py-2 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Mode & Attempts */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Attempts & Run Mode</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["explore_then_speedrun", "Explore → Speed-Run"],
                  ["speedrun_only", "Speed-Run Only"],
                ] as const
              ).map(([m, lbl]) => {
                const cur = mazeType === "line_maze" ? lineRunMode : gridRunMode;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      if (mazeType === "line_maze") {
                        setLineRunMode(m);
                        lineSimRef.current!.runMode = m;
                      } else {
                        setGridRunMode(m);
                        gridSimRef.current!.runMode = m;
                      }
                      handleReset();
                    }}
                    className={`rounded-lg border py-1.5 px-2 text-[11px] font-medium ${
                      cur === m
                        ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                        : "border-[var(--rl-border)] text-[var(--rl-muted)]"
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>

            <SliderField
              label="Total Attempts (Final = Optimal)"
              value={totalAttempts}
              min={1}
              max={10}
              step={1}
              decimals={0}
              onChange={(v) => {
                setTotalAttempts(v);
                lineSimRef.current!.totalAttempts = v;
                gridSimRef.current!.totalAttempts = Math.max(2, v);
                handleReset();
              }}
            />

            {mazeType === "line_maze" ? (
              <label className="flex items-center justify-between pt-1">
                <span>Stop exploring when map complete</span>
                <input
                  type="checkbox"
                  checked={stopWhenComplete}
                  onChange={(e) => setStopWhenComplete(e.target.checked)}
                />
              </label>
            ) : (
              <div className="space-y-2 pt-1">
                <label className="block">
                  <span className="text-[11px] text-[var(--rl-muted)]">Algorithm Comparison</span>
                  <select
                    aria-label="Grid maze algorithm"
                    value={gridAlgo}
                    onChange={(e) => {
                      const alg = e.target.value as GridAlgorithm;
                      setGridAlgo(alg);
                      gridSimRef.current!.algorithm = alg;
                      handleReset();
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--rl-border)] bg-[var(--rl-surface)] px-2 py-1.5"
                  >
                    <option value="flood_fill_live">Live Flood Fill (Replanning)</option>
                    <option value="left_hand">Left-Hand Wall Follower</option>
                    <option value="dfs">Depth-First Exploration (DFS)</option>
                    <option value="astar">A* Shortest Path</option>
                  </select>
                </label>
                <label className="flex items-center justify-between">
                  <span>Show Flood-Fill Numbers</span>
                  <input type="checkbox" checked={showFloodNumbers} onChange={(e) => setShowFloodNumbers(e.target.checked)} />
                </label>
                <label className="flex items-center justify-between">
                  <span>Sensor Noise</span>
                  <input type="checkbox" checked={sensorNoise} onChange={(e) => setSensorNoise(e.target.checked)} />
                </label>
                <label className="flex items-center justify-between">
                  <span>Encoder Drift</span>
                  <input type="checkbox" checked={encoderDrift} onChange={(e) => setEncoderDrift(e.target.checked)} />
                </label>
              </div>
            )}
          </div>

          {/* Speed Modes & Speed Variation Profile */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Speed & Variation Profile</span>
              <span className="font-mono text-[11px] text-[var(--rl-accent)]">{speedMultiplier.toFixed(2)}×</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                [0.55, "Slow"],
                [1.0, "Normal"],
                [1.45, "Fast"],
                [2.0, "Turbo"],
              ].map(([val, lbl]) => (
                <button
                  key={String(lbl)}
                  type="button"
                  onClick={() => setSpeedMultiplier(Number(val))}
                  className={`rounded-lg border py-1 font-mono text-[11px] ${
                    Math.abs(speedMultiplier - Number(val)) < 0.08
                      ? "border-cyan-400 bg-cyan-500/20 text-cyan-300"
                      : "border-[var(--rl-border)] text-[var(--rl-muted)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <SliderField label="Sim Time-Scale" value={timeScale} min={0.25} max={8} step={0.25} unit="×" onChange={setTimeScale} />
            {mazeType === "line_maze" ? (
              <>
                <SliderField label="Straightaway Speed" value={straightSpeedNorm} min={0.4} max={1.0} step={0.02} onChange={setStraightSpeedNorm} />
                <SliderField label="Corner / Junction Speed" value={cornerSpeedNorm} min={0.2} max={0.75} step={0.02} onChange={setCornerSpeedNorm} />
              </>
            ) : (
              <label className="flex items-center justify-between">
                <span>Straightaway Speed Variation</span>
                <input type="checkbox" checked={speedVariationGrid} onChange={(e) => setSpeedVariationGrid(e.target.checked)} />
              </label>
            )}
            <label className="flex items-center justify-between">
              <span>Compare Explore vs Optimal</span>
              <input type="checkbox" checked={showCompareOverlay} onChange={(e) => setShowCompareOverlay(e.target.checked)} />
            </label>
          </div>
        </div>
      )}

      {sidebarTab === "maze" && (
        <div className="space-y-3">
          {mazeType === "line_maze" ? (
            <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
              <div className="font-semibold">Line Maze Presets</div>
              <select
                aria-label="Line maze preset"
                value={lineMaze.id}
                onChange={(e) => {
                  const found = LINE_MAZE_PRESETS.find((m) => m.id === e.target.value);
                  if (found) {
                    setRunning(false);
                    setLineMaze(found);
                    lineSimRef.current!.setMaze(found);
                  }
                }}
                className="w-full rounded-lg border border-[var(--rl-border)] bg-[var(--rl-surface)] px-2 py-1.5"
              >
                {LINE_MAZE_PRESETS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
              <div className="font-semibold">Grid Size</div>
              <div className="grid grid-cols-3 gap-1.5">
                {([8, 12, 16] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => handleGridSizeChange(sz)}
                    className={`rounded-lg border py-1.5 font-mono font-semibold ${
                      gridSize === sz ? "border-cyan-400 bg-cyan-500/20 text-cyan-300" : "border-[var(--rl-border)] text-[var(--rl-muted)]"
                    }`}
                  >
                    {sz}×{sz}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Seeded Generator */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Seeded Maze Generator</div>
            <div className="flex gap-1.5">
              <input
                type="number"
                aria-label="Maze seed"
                value={mazeType === "line_maze" ? lineSeed : gridSeed}
                onChange={(e) => {
                  const s = Number(e.target.value) || 1;
                  if (mazeType === "line_maze") setLineSeed(s);
                  else setGridSeed(s);
                }}
                className="w-24 rounded-lg border border-[var(--rl-border)] bg-[var(--rl-surface)] px-2 py-1 font-mono"
              />
              <button
                type="button"
                onClick={() => handleNewRandomMaze(mazeType === "line_maze" ? lineSeed : gridSeed)}
                className="rounded-lg border border-[var(--rl-border)] px-2.5 py-1 hover:bg-white/10"
              >
                Apply Seed
              </button>
              <button
                type="button"
                onClick={() => handleNewRandomMaze()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-cyan-500/20 px-2.5 py-1 font-semibold text-cyan-300"
              >
                <Dices className="h-3.5 w-3.5" />
                New (M)
              </button>
            </div>
          </div>

          {/* Interactive Maze Editor */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Interactive Maze Editor</div>
            <p className="text-[11px] text-[var(--rl-muted)]">
              Click cell boundaries on the canvas to toggle {mazeType === "line_maze" ? "tape branches" : "walls"}, or relocate Start / Goal.
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["toggle_edge", mazeType === "line_maze" ? "Edit Lines" : "Edit Walls"],
                  ["set_start", "Set Start"],
                  ["set_goal", "Set Goal"],
                ] as const
              ).map(([tool, lbl]) => (
                <button
                  key={tool}
                  type="button"
                  onClick={() => setEditorTool((cur) => (cur === tool ? "none" : tool))}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                    editorTool === tool ? "border-cyan-400 bg-cyan-500/25 text-cyan-200" : "border-[var(--rl-border)] text-[var(--rl-muted)]"
                  }`}
                >
                  <Pencil className="mr-1 inline h-3 w-3" />
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {sidebarTab === "about" && (
        <div className="space-y-3 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3 leading-relaxed text-[var(--rl-muted)]">
          <h3 className="font-bold text-[var(--rl-text)]">LSRB & Flood Fill Explained</h3>
          <p>
            <strong className="text-[var(--rl-text)]">Left-Hand Rule + LSRB:</strong> In Line Maze mode, the robot prioritizes Left → Straight → Right → Back (<code>B</code>). Every dead end emits an <code>X B Y</code> triplet that algebraically folds away (e.g. <code>LBL → S</code>, <code>LBS → R</code>) until zero dead ends remain.
          </p>
          <p>
            <strong className="text-[var(--rl-text)]">Flood Fill (Bellman-Ford / BFS):</strong> In Micromouse mode, distance ripples outward from the center goal (<code>0</code>). As walls are discovered, distances recompute live so the robot always steps downhill toward the goal and blasts down multi-cell straights during the final speed-run.
          </p>
        </div>
      )}
    </div>
  );

  const attemptsList = lineSnap ? lineSnap.attempts : gridSnap!.attempts;
  const bottomDrawer = (
    <div className="space-y-3">
      {/* LSRB Path Memory Strip (Line Maze) */}
      {lineSnap && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-3 py-2 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-sans text-xs font-semibold text-[var(--rl-text)]">Route Memory:</span>
            <span className="text-amber-300">Raw: {lsrbPreview?.raw || "—"}</span>
            <span className="text-[var(--rl-muted)]">→</span>
            <span className="text-emerald-400 font-bold">
              Simplified: {lineSnap.simplifiedTurns || lsrbPreview?.simplified || "—"}
            </span>
          </div>
          <span className="text-[11px] text-cyan-300">
            Dead ends removed: {lineSnap.deadEndsRemoved || lsrbPreview?.deadEndsRemoved || 0}
          </span>
        </div>
      )}

      {/* Compare Runs: Table + Attempt Times Chart */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-2.5 text-xs">
          <div className="mb-1.5 font-semibold">Attempts Comparison</div>
          {attemptsList.length === 0 ? (
            <div className="text-[11px] text-[var(--rl-muted)]">
              Press Start to begin Exploration Attempt 1 of {attemptsTotal}.
            </div>
          ) : (
            <table className="w-full font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="text-left text-[10px] text-[var(--rl-muted)]">
                  <th>Attempt</th>
                  <th>Phase</th>
                  <th>Time</th>
                  <th>{lineSnap ? "Dist / Junc" : "Moves"}</th>
                </tr>
              </thead>
              <tbody>
                {attemptsList.map((a) => (
                  <tr key={a.attempt} className="border-t border-white/5">
                    <td>#{a.attempt}</td>
                    <td className={a.isFinal ? "font-bold text-emerald-400" : "text-amber-300"}>
                      {a.isFinal ? "Final Speed-Run" : "Explore"}
                    </td>
                    <td>{a.timeS.toFixed(2)}s</td>
                    <td>
                      {"distanceM" in a
                        ? `${a.distanceM.toFixed(2)}m (${a.junctionCount} junc)`
                        : `${a.moves} moves`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <RollingChart
          title="Attempt Times & Speed Profile"
          minY={0}
          series={[
            {
              label: "Attempt Time (s)",
              color: "#22d3ee",
              values: attemptsList.length > 1 ? attemptsList.map((a) => a.timeS) : [0, ...attemptsList.map((a) => a.timeS)],
            },
          ]}
        />
      </div>
    </div>
  );

  return (
    <AppShell
      title="Maze Solver Lab"
      subtitle="Multi-attempt LSRB Line Maze + continuous-motion Flood Fill Micromouse with speed variation"
      sidebarOpen={sidebarOpen}
      onToggleSidebar={() => setSidebarOpen((v) => !v)}
      sidebar={sidebarContent}
      bottomDrawer={bottomDrawer}
      isFullscreen={isFullscreen}
      onToggleFullscreen={toggleFullscreen}
      onOpenShortcuts={() => setShortcutsOpen(true)}
      onOpenTour={() => {
        setTourStep(0);
        setTourOpen(true);
      }}
      headerExtra={
        <div className="flex rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-0.5 text-xs">
          {(
            [
              ["line_maze", "B1 · Line Maze (LSRB)"],
              ["grid_maze", "B2 · Grid Maze (Flood Fill)"],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setRunning(false);
                setMazeType(id);
                setEditorTool("none");
              }}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                mazeType === id ? "bg-cyan-500 text-slate-950" : "text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      }
    >
      {/* Final Attempt / Solved Banner */}
      {isFinalBanner && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200">
          <span className="inline-flex items-center gap-1.5">
            <Flag className="h-3.5 w-3.5 text-emerald-400" />
            {phase === "solved"
              ? "SOLVED — Shortest-Path Final Attempt Complete!"
              : "FINAL ATTEMPT — Running Simplified Shortest Path with Straightaway Boost"}
          </span>
          {(lineSnap?.improvementPct ?? gridSnap?.savedPct) !== null && (
            <span className="font-mono text-emerald-300">
              Saved {lineSnap ? `${lineSnap.improvementPct}% time vs Attempt 1` : `${gridSnap!.savedPct}% moves`}
            </span>
          )}
        </div>
      )}

      {/* Stats Strip */}
      <div className="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
        <StatCard
          label="Phase"
          value={phase.toUpperCase()}
          sub={`Attempt ${attemptNum}/${attemptsTotal}`}
          accent={phase === "speedrun" || phase === "solved" ? "emerald" : "amber"}
        />
        {lineSnap ? (
          <>
            <StatCard label="Speed" value={`${lineSnap.currentSpeedMps.toFixed(2)} m/s`} sub={`target ${lineSnap.targetSpeedMps.toFixed(2)}`} accent="cyan" />
            <StatCard label="Junctions" value={lineSnap.junctionCount} sub={`wrong ${lineSnap.wrongTurns}`} />
            <StatCard label="Dead Ends Cut" value={lineSnap.deadEndsRemoved} accent="emerald" />
            <StatCard label="Saved vs Att 1" value={lineSnap.improvementPct !== null ? `${lineSnap.improvementPct}%` : "—"} accent="emerald" />
          </>
        ) : (
          <>
            <StatCard label="Explored" value={`${gridSnap!.exploredSet.size}/${activeMaze.rows * activeMaze.cols}`} sub={`${gridSnap!.explorationMoves} moves`} accent="cyan" />
            <StatCard label="Shortest Path" value={gridSnap!.shortestPathMoves > 0 ? `${gridSnap!.shortestPathMoves} moves` : "—"} accent="emerald" />
            <StatCard label="Saved" value={gridSnap!.savedPct !== null ? `${gridSnap!.savedPct}%` : "—"} accent="emerald" />
            <StatCard label="Speed" value={`${gridSnap!.currentSpeedMps.toFixed(2)} m/s`} />
          </>
        )}
        <StatCard
          label="Best Final"
          value={bestTimeVal !== undefined ? `${bestTimeVal.toFixed(2)}s` : "—"}
          sub={`Seed #${activeMaze.seed}`}
        />
      </div>

      {/* Dominant Canvas */}
      <div className={`relative w-full ${isFinalBanner ? "h-[calc(100%-6.8rem)]" : "h-[calc(100%-4.4rem)]"} min-h-[260px]`}>
        <MazeCanvas
          mazeType={mazeType}
          maze={activeMaze}
          lineSnap={lineSnap}
          gridSnap={gridSnap}
          showFloodNumbers={showFloodNumbers}
          showCompareOverlay={showCompareOverlay}
          editorTool={editorTool}
          colorBlind={prefs.colorBlind}
          lightTheme={prefs.theme === "light"}
          onToggleEdge={handleToggleEdge}
          onSetCellMarker={handleSetMarker}
        />

        {/* Legend Pill */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2 rounded-xl border border-white/15 bg-slate-950/80 px-2.5 py-1 text-[10px] text-slate-200 backdrop-blur-md">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" />Explored</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-400" />Shortest Path</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-cyan-400" />Robot</span>
        </div>
      </div>

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={[
          { keys: "Space", action: "Start / Pause" },
          { keys: "N", action: "Step forward" },
          { keys: "R", action: "Reset attempts" },
          { keys: "M", action: "Generate new seeded maze" },
          { keys: "F", action: "Toggle fullscreen" },
          { keys: "?", action: "Toggle shortcuts dialog" },
        ]}
      />

      <OnboardingTour
        open={tourOpen}
        stepIdx={tourStep}
        steps={[
          { title: "1. Two Maze Simulators in One", body: "Switch at the top between B1 Line Maze (PID + 8-sensor bar + LSRB folding) and B2 Grid Maze (continuous Micromouse Flood Fill)." },
          { title: "2. Multi-Attempt Learning", body: "Configure 1–10 attempts. Watch exploration runs map dead ends, fold them away, and launch a high-speed Final Attempt with straightaway boost." },
          { title: "3. Edit & Compare", body: "Toggle maze walls/branches interactively, compare Flood Fill vs DFS vs A*, and review attempt times in the bottom comparison drawer." },
        ]}
        onNext={() => setTourStep((s) => s + 1)}
        onClose={() => {
          setTourOpen(false);
          try { window.localStorage.setItem("robot_labs_ms_tour_done", "1"); } catch {}
        }}
      />
    </AppShell>
  );
}
