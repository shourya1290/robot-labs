import { useEffect, useMemo, useRef, useState } from "react";
import {
  ControllerMode,
  DEFAULT_PID_CONFIG,
  DEFAULT_ROBOT_PARAMS,
  DEFAULT_SENSOR_CONFIG,
  LineFollowerSim,
  PidConfig,
  RobotPhysicalParams,
  SensorArrayConfig,
  TRACK_PRESETS,
  TrackSegmentStyle,
  TrackSpec,
  Vec2,
  autoTunePid,
  buildDistanceFieldFromMask,
  decodeTrackFromJson,
  encodeTrackToJson,
  getTrackPreset,
  maxWheelLinearSpeed,
} from "@robot-labs/core";
import {
  AppShell,
  OnboardingTour,
  RollingChart,
  ShortcutsModal,
  SliderField,
  StatCard,
  VirtualJoystick,
  useUiPrefs,
} from "@robot-labs/ui-kit";
import {
  Download,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  SkipForward,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { CanvasEditTool, LineFollowerCanvas } from "./LineFollowerCanvas";
import { SensorEditor } from "./SensorEditor";
import { EXAMPLE_SCRIPTS, SandboxedControlWorker } from "./codeWorker";

type SidebarTab = "control" | "robot" | "track" | "about";

const STORAGE_KEY = "robot_labs_line_follower_settings_v1";

export default function App() {
  const { prefs, playBeep } = useUiPrefs();

  const initialTrack = useMemo(() => {
    try {
      const hash = window.location.hash;
      if (hash.startsWith("#track=")) {
        const decoded = decodeTrackFromJson(decodeURIComponent(hash.slice(7)));
        if (decoded) return decoded;
      }
    } catch {
      // ignore
    }
    return getTrackPreset("oval");
  }, []);

  const [track, setTrack] = useState<TrackSpec>(initialTrack);
  const [robotParams, setRobotParams] = useState<RobotPhysicalParams>(() => {
    try {
      const s = window.localStorage.getItem(STORAGE_KEY);
      if (s) return { ...DEFAULT_ROBOT_PARAMS, ...JSON.parse(s).robotParams };
    } catch {
      // ignore
    }
    return DEFAULT_ROBOT_PARAMS;
  });
  const [sensorConfig, setSensorConfig] = useState<SensorArrayConfig>(() => {
    try {
      const s = window.localStorage.getItem(STORAGE_KEY);
      if (s) return { ...DEFAULT_SENSOR_CONFIG, ...JSON.parse(s).sensorConfig };
    } catch {
      // ignore
    }
    return DEFAULT_SENSOR_CONFIG;
  });
  const [pidConfig, setPidConfig] = useState<PidConfig>(() => {
    try {
      const s = window.localStorage.getItem(STORAGE_KEY);
      if (s) return { ...DEFAULT_PID_CONFIG, ...JSON.parse(s).pidConfig };
    } catch {
      // ignore
    }
    return DEFAULT_PID_CONFIG;
  });

  const simRef = useRef<LineFollowerSim | null>(null);
  if (!simRef.current) {
    simRef.current = new LineFollowerSim({
      track: initialTrack,
      robotParams,
      sensorConfig,
      pidConfig,
      seed: 42,
    });
  }

  const [running, setRunning] = useState(false);
  const [timeScale, setTimeScale] = useState(1.0);
  const [speedMultiplier, setSpeedMultiplier] = useState(1.0);
  const [zoom, setZoom] = useState(1.0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("control");
  const [editTool, setEditTool] = useState<CanvasEditTool>("none");
  const [drawWidthMm, setDrawWidthMm] = useState(22);
  const [showGhost, setShowGhost] = useState(true);
  const [showHeatTrail, setShowHeatTrail] = useState(true);
  const [replayIdx, setReplayIdx] = useState<number | null>(null);
  const [userCode, setUserCode] = useState(EXAMPLE_SCRIPTS[0].code);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => {
    try {
      return window.localStorage.getItem("robot_labs_lf_tour_done") !== "1";
    } catch {
      return false;
    }
  });
  const [tourStep, setTourStep] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [, setTick] = useState(0);

  const workerRef = useRef<SandboxedControlWorker | null>(null);
  const canvasExportRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const joyRef = useRef({ x: 0, y: 0 });
  const prevLapCountRef = useRef(0);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  // Sync config changes into sim + localStorage
  useEffect(() => {
    const sim = simRef.current!;
    sim.robotParams = { ...robotParams };
    sim.sensorConfig = { ...sensorConfig };
    sim.pidConfig = { ...pidConfig };
    sim.speedMultiplier = speedMultiplier;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ robotParams, sensorConfig, pidConfig })
      );
    } catch {
      // ignore
    }
  }, [robotParams, sensorConfig, pidConfig, speedMultiplier]);

  // Compile user JS worker when in code mode
  useEffect(() => {
    if (!workerRef.current) workerRef.current = new SandboxedControlWorker();
    if (pidConfig.mode === "code") {
      const err = workerRef.current.compile(userCode);
      setCodeErr(err);
    }
    return () => {
      if (pidConfig.mode !== "code") workerRef.current?.terminate();
    };
  }, [pidConfig.mode, userCode]);

  // Keyboard shortcuts & manual drive keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setEditTool("none");
        return;
      }
      if (k === " ") {
        e.preventDefault();
        setReplayIdx(null);
        setRunning((r) => !r);
        return;
      }
      if (k === "n") {
        e.preventDefault();
        setRunning(false);
        for (let i = 0; i < 4; i++) simRef.current!.step();
        setTick((t) => t + 1);
        return;
      }
      if (k === "r") {
        e.preventDefault();
        setRunning(false);
        setReplayIdx(null);
        simRef.current!.reset(false);
        setTick((t) => t + 1);
        return;
      }
      if (k === "f") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      keysRef.current.add(k);
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Fixed-timestep animation loop (240 Hz internal * timeScale, 60 fps display)
  useEffect(() => {
    if (!running) return;
    let rafId = 0;
    let lastTime = performance.now();
    let accum = 0;
    const sim = simRef.current!;

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      accum += frameDt * timeScale;

      if (pidConfig.mode === "manual") {
        const ks = keysRef.current;
        const j = joyRef.current;
        const fwd = (ks.has("w") || ks.has("arrowup") ? 1 : 0) - (ks.has("s") || ks.has("arrowdown") ? 1 : 0) + j.y;
        const turn = (ks.has("a") || ks.has("arrowleft") ? 1 : 0) - (ks.has("d") || ks.has("arrowright") ? 1 : 0) - j.x;
        const base = Math.max(-1, Math.min(1, fwd)) * 0.65 * speedMultiplier;
        const steer = Math.max(-1, Math.min(1, turn)) * 0.45 * speedMultiplier;
        sim.manualCmd = {
          left: Math.max(-1, Math.min(1, base - steer)),
          right: Math.max(-1, Math.min(1, base + steer)),
        };
      } else if (pidConfig.mode === "code" && workerRef.current) {
        const s = sim.getSnapshot();
        const res = workerRef.current.requestStep(s.sensors.normalized, {
          error: s.sensors.lineError,
          prevError: s.telemetry[s.telemetry.length - 1]?.error ?? 0,
          speed: Math.abs(s.physics.vxBody),
          distance: s.physics.distanceM,
          simTime: s.simTimeS,
        });
        if (res) sim.customCodeCmd = res;
        const err = workerRef.current.getError();
        if (err) setCodeErr(err);
      }

      let steps = 0;
      while (accum >= sim.fixedDt && steps < 48) {
        sim.step();
        accum -= sim.fixedDt;
        steps++;
      }

      const snapNow = sim.getSnapshot();
      if (snapNow.laps.length > prevLapCountRef.current) {
        prevLapCountRef.current = snapNow.laps.length;
        playBeep(880, 120);
      }
      setTick((t) => (t + 1) % 100000);
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [running, timeScale, pidConfig.mode, speedMultiplier, playBeep]);

  const snap = simRef.current!.getSnapshot();
  const vMax = maxWheelLinearSpeed(robotParams);
  const replaySample = replayIdx !== null && snap.trail[replayIdx] ? snap.trail[replayIdx] : null;

  const selectPresetTrack = (id: string) => {
    const t = getTrackPreset(id);
    setTrack(t);
    setRunning(false);
    setReplayIdx(null);
    simRef.current!.setTrack(t);
    setTick((x) => x + 1);
  };

  const handleAutoTune = () => {
    const tuned = autoTunePid(track, robotParams, sensorConfig, pidConfig);
    setPidConfig(tuned);
    setShareToast(`Auto-tuned: Kp=${tuned.kp}, Ki=${tuned.ki}, Kd=${tuned.kd}`);
    window.setTimeout(() => setShareToast(null), 2800);
  };

  const handleCommitStroke = (pts: Vec2[], style: TrackSegmentStyle, widthM: number) => {
    const next: TrackSpec = {
      ...track,
      id: "custom",
      name: "Custom Track",
      segments: [
        ...track.segments,
        {
          id: `user_${Date.now()}`,
          points: pts,
          widthM,
          style,
          spline: pts.length >= 4,
        },
      ],
    };
    setTrack(next);
    simRef.current!.compiledTrack = { ...simRef.current!.compiledTrack };
    simRef.current!.trackSpec = next;
    simRef.current!.setTrack(next);
    setTick((x) => x + 1);
  };

  const handlePlaceStart = (x: number, y: number, yaw: number) => {
    const nx = -Math.sin(yaw);
    const ny = Math.cos(yaw);
    const next: TrackSpec = {
      ...track,
      startPose: { x, y, yaw },
      finishLine: { x1: x - nx * 0.16, y1: y - ny * 0.16, x2: x + nx * 0.16, y2: y + ny * 0.16 },
    };
    setTrack(next);
    simRef.current!.setTrack(next);
    setEditTool("none");
    setTick((v) => v + 1);
  };

  const handleImportImage = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const gw = 160;
        const gh = 110;
        const off = document.createElement("canvas");
        off.width = gw;
        off.height = gh;
        const ctx = off.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, gw, gh);
        ctx.drawImage(img, 0, 0, gw, gh);
        const data = ctx.getImageData(0, 0, gw, gh).data;
        const mask = new Array<boolean>(gw * gh).fill(false);
        for (let y = 0; y < gh; y++) {
          for (let x = 0; x < gw; x++) {
            // Flip y for world +y up
            const srcRow = gh - 1 - y;
            const p = (srcRow * gw + x) * 4;
            const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
            mask[y * gw + x] = lum < 110;
          }
        }
        const bf = buildDistanceFieldFromMask(mask, gw, gh, track.widthM, track.heightM, 0.01);
        const next: TrackSpec = {
          ...track,
          id: "imported_image",
          name: `Image: ${file.name}`,
          segments: [],
          bitmapField: bf,
        };
        setTrack(next);
        simRef.current!.setTrack(next);
        setTick((v) => v + 1);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const exportData = (fmt: "csv" | "json" | "png") => {
    if (fmt === "png") {
      const url = canvasExportRef.current?.toDataURL("image/png");
      if (!url) return;
      const a = document.createElement("a");
      a.href = url;
      a.download = `line-follower-${track.id}.png`;
      a.click();
      return;
    }
    const content =
      fmt === "json"
        ? JSON.stringify({ track, pidConfig, laps: snap.laps, telemetry: snap.telemetry }, null, 2)
        : [
            "t,error,pTerm,iTerm,dTerm,leftCmd,rightCmd,targetSpeedMps,actualSpeedMps",
            ...snap.telemetry.map(
              (pt) => `${pt.t},${pt.error},${pt.pTerm},${pt.iTerm},${pt.dTerm},${pt.leftCmd},${pt.rightCmd},${pt.targetSpeedMps},${pt.actualSpeedMps}`
            ),
          ].join("\n");
    const blob = new Blob([content], { type: fmt === "json" ? "application/json" : "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `line-follower-${track.id}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const shareTrackUrl = () => {
    const encoded = encodeURIComponent(encodeTrackToJson(track));
    const url = `${window.location.origin}${window.location.pathname}#track=${encoded}`;
    window.history.replaceState({}, "", `#track=${encoded}`);
    navigator.clipboard?.writeText(url).catch(() => {});
    setShareToast("Track URL copied to clipboard!");
    window.setTimeout(() => setShareToast(null), 2600);
  };

  const sidebarContent = (
    <div className="space-y-3 text-xs">
      {/* Sidebar Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-1">
        {(
          [
            ["control", "Tune"],
            ["robot", "Sensors"],
            ["track", "Track"],
            ["about", "About"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSidebarTab(id)}
            className={`rounded-lg py-1.5 font-semibold transition ${
              sidebarTab === id ? "bg-cyan-500 text-slate-950" : "text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sidebarTab === "control" && (
        <div className="space-y-3">
          {/* Playback Bar */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setReplayIdx(null);
                setRunning((r) => !r);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2 font-bold text-slate-950 hover:bg-cyan-400"
            >
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {running ? "Pause" : "Start"}
            </button>
            <button
              type="button"
              title="Step (N)"
              onClick={() => {
                setRunning(false);
                for (let i = 0; i < 4; i++) simRef.current!.step();
                setTick((t) => t + 1);
              }}
              className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-2.5 py-2 hover:bg-white/10"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Reset (R)"
              onClick={() => {
                setRunning(false);
                setReplayIdx(null);
                simRef.current!.reset(false);
                setTick((t) => t + 1);
              }}
              className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] px-2.5 py-2 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Speed Variation + Time Scale */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Speed Modes</span>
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
            <SliderField
              label="Continuous Speed"
              value={speedMultiplier}
              min={0.3}
              max={2.5}
              step={0.05}
              unit="×"
              onChange={setSpeedMultiplier}
            />
            <SliderField
              label="Sim Time-Scale"
              value={timeScale}
              min={0.25}
              max={8}
              step={0.25}
              unit="×"
              tooltip="Speeds up or slows down simulation time independently of robot physics."
              onChange={setTimeScale}
            />
          </div>

          {/* Controller Strategy & PID Tuner */}
          <div className="space-y-2.5 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Controller</span>
              <select
                aria-label="Controller strategy"
                value={pidConfig.mode}
                onChange={(e) => setPidConfig((c) => ({ ...c, mode: e.target.value as ControllerMode }))}
                className="rounded-lg border border-[var(--rl-border)] bg-[var(--rl-surface)] px-2 py-1 font-mono text-[11px]"
              >
                <option value="adaptive_pid">Adaptive PID (Curvature)</option>
                <option value="pid">Standard PID</option>
                <option value="pd">PD</option>
                <option value="p">Proportional (P)</option>
                <option value="bangbang">Bang-Bang</option>
                <option value="code">Code Mode (JS Worker)</option>
                <option value="manual">Manual (WASD / Joystick)</option>
              </select>
            </div>

            <SliderField label="Kp (Proportional)" value={pidConfig.kp} min={0} max={2.0} step={0.02} onChange={(kp) => setPidConfig((c) => ({ ...c, kp }))} />
            <SliderField label="Ki (Integral)" value={pidConfig.ki} min={0} max={0.3} step={0.005} decimals={3} onChange={(ki) => setPidConfig((c) => ({ ...c, ki }))} />
            <SliderField label="Kd (Derivative)" value={pidConfig.kd} min={0} max={0.6} step={0.01} onChange={(kd) => setPidConfig((c) => ({ ...c, kd }))} />
            <SliderField label="Base Speed" value={pidConfig.baseSpeed} min={0.1} max={1.0} step={0.02} onChange={(baseSpeed) => setPidConfig((c) => ({ ...c, baseSpeed }))} />
            <SliderField label="Max Straight Speed" value={pidConfig.maxSpeed} min={0.15} max={1.0} step={0.02} onChange={(maxSpeed) => setPidConfig((c) => ({ ...c, maxSpeed }))} />

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleAutoTune}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/15 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Auto-Tune
              </button>
              <button
                type="button"
                onClick={() => setPidConfig(DEFAULT_PID_CONFIG)}
                className="rounded-lg border border-[var(--rl-border)] px-2.5 py-1.5 text-[var(--rl-muted)] hover:text-[var(--rl-text)]"
              >
                Reset PID
              </button>
            </div>
          </div>

          {/* Overlays */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setShowHeatTrail((v) => !v)}
              className={`flex-1 rounded-lg border py-1.5 font-medium ${
                showHeatTrail ? "border-cyan-400 bg-cyan-500/20 text-cyan-300" : "border-[var(--rl-border)] text-[var(--rl-muted)]"
              }`}
            >
              Speed Heat Trail
            </button>
            <button
              type="button"
              onClick={() => setShowGhost((v) => !v)}
              className={`flex-1 rounded-lg border py-1.5 font-medium ${
                showGhost ? "border-cyan-400 bg-cyan-500/20 text-cyan-300" : "border-[var(--rl-border)] text-[var(--rl-muted)]"
              }`}
            >
              Best Lap Ghost
            </button>
          </div>
        </div>
      )}

      {sidebarTab === "robot" && (
        <div className="space-y-3">
          <SensorEditor
            config={sensorConfig}
            readings={snap.sensors.normalized}
            onChange={(next) => setSensorConfig(next)}
          />
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <SliderField label="Sensor Count" value={sensorConfig.count} min={3} max={16} step={1} decimals={0} onChange={(count) => setSensorConfig((s) => ({ ...s, count, customOffsets: undefined }))} />
            <SliderField label="Spacing (mm)" value={sensorConfig.spacingM * 1000} min={5} max={28} step={1} decimals={0} onChange={(v) => setSensorConfig((s) => ({ ...s, spacingM: v / 1000, customOffsets: undefined }))} />
            <SliderField label="Forward Offset (mm)" value={sensorConfig.forwardOffsetM * 1000} min={25} max={130} step={2} decimals={0} onChange={(v) => setSensorConfig((s) => ({ ...s, forwardOffsetM: v / 1000, customOffsets: undefined }))} />
            <SliderField label="Sensor Noise" value={sensorConfig.noiseStd} min={0} max={0.12} step={0.005} decimals={3} onChange={(noiseStd) => setSensorConfig((s) => ({ ...s, noiseStd }))} />
            <SliderField label="Ambient Light Bias" value={sensorConfig.ambientBias} min={-0.15} max={0.15} step={0.01} onChange={(ambientBias) => setSensorConfig((s) => ({ ...s, ambientBias }))} />
            <label className="flex items-center justify-between pt-1">
              <span>Digital Mode (Threshold)</span>
              <input
                type="checkbox"
                checked={sensorConfig.digitalMode}
                onChange={(e) => setSensorConfig((s) => ({ ...s, digitalMode: e.target.checked }))}
              />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Chassis & Motor Physics</div>
            <SliderField label="Max Motor RPM" value={robotParams.maxRpm} min={200} max={1400} step={20} decimals={0} onChange={(maxRpm) => setRobotParams((p) => ({ ...p, maxRpm }))} />
            <SliderField label="Motor Time Constant τ (ms)" value={robotParams.motorTimeConstantS * 1000} min={10} max={250} step={5} decimals={0} onChange={(v) => setRobotParams((p) => ({ ...p, motorTimeConstantS: v / 1000 }))} />
            <SliderField label="Wheelbase (mm)" value={robotParams.wheelbaseM * 1000} min={80} max={240} step={5} decimals={0} onChange={(v) => setRobotParams((p) => ({ ...p, wheelbaseM: v / 1000 }))} />
            <SliderField label="Tire Grip μ" value={robotParams.gripCoeff} min={0.35} max={1.5} step={0.05} onChange={(gripCoeff) => setRobotParams((p) => ({ ...p, gripCoeff }))} />
            <label className="flex items-center justify-between pt-1">
              <span>High-Speed Corner Slip</span>
              <input
                type="checkbox"
                checked={robotParams.enableSlip}
                onChange={(e) => setRobotParams((p) => ({ ...p, enableSlip: e.target.checked }))}
              />
            </label>
          </div>
        </div>
      )}

      {sidebarTab === "track" && (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Track Presets</div>
            <select
              aria-label="Track preset"
              value={track.id}
              onChange={(e) => selectPresetTrack(e.target.value)}
              className="w-full rounded-lg border border-[var(--rl-border)] bg-[var(--rl-surface)] px-2.5 py-1.5 font-medium"
            >
              {TRACK_PRESETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {!TRACK_PRESETS.some((t) => t.id === track.id) && (
                <option value={track.id}>{track.name}</option>
              )}
            </select>
            <p className="text-[11px] text-[var(--rl-muted)]">{track.description}</p>
          </div>

          {/* Interactive Track Editor */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="font-semibold">Vector Track Editor</div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["draw_solid", "Draw Solid"],
                  ["draw_dotted", "Draw Dotted"],
                  ["place_start", "Set Start"],
                ] as const
              ).map(([tool, lbl]) => (
                <button
                  key={tool}
                  type="button"
                  onClick={() => setEditTool((cur) => (cur === tool ? "none" : tool))}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                    editTool === tool
                      ? "border-cyan-400 bg-cyan-500/25 text-cyan-200"
                      : "border-[var(--rl-border)] text-[var(--rl-muted)]"
                  }`}
                >
                  <Pencil className="mr-1 inline h-3 w-3" />
                  {lbl}
                </button>
              ))}
            </div>
            <SliderField label="Line Width (mm)" value={drawWidthMm} min={10} max={42} step={2} decimals={0} onChange={setDrawWidthMm} />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  const blank: TrackSpec = {
                    ...track,
                    id: "blank",
                    name: "Custom Blank Board",
                    segments: [],
                    bitmapField: undefined,
                  };
                  setTrack(blank);
                  simRef.current!.setTrack(blank);
                  setEditTool("draw_solid");
                }}
                className="flex-1 rounded-lg border border-[var(--rl-border)] py-1.5 text-[11px] hover:bg-white/10"
              >
                Blank Board
              </button>
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--rl-border)] py-1.5 text-[11px] hover:bg-white/10"
              >
                <Upload className="h-3 w-3" />
                Import Image
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleImportImage(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={shareTrackUrl}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] text-cyan-300"
              >
                <Share2 className="h-3 w-3" />
                Share
              </button>
            </div>
          </div>

          {/* In-Browser Sandboxed JS Code Mode */}
          <div className="space-y-2 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Code Mode (Web Worker)</span>
              <select
                aria-label="Example script"
                onChange={(e) => {
                  const found = EXAMPLE_SCRIPTS.find((s) => s.id === e.target.value);
                  if (found) setUserCode(found.code);
                }}
                className="rounded border border-[var(--rl-border)] bg-[var(--rl-surface)] px-1.5 py-0.5 text-[10px]"
              >
                {EXAMPLE_SCRIPTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              aria-label="Custom controller JavaScript code"
              value={userCode}
              onChange={(e) => setUserCode(e.target.value)}
              rows={8}
              spellCheck={false}
              className="w-full rounded-lg border border-[var(--rl-border)] bg-slate-950 p-2 font-mono text-[11px] text-cyan-200 focus:border-cyan-400 focus:outline-none"
            />
            {codeErr && <div className="rounded bg-rose-500/20 p-1.5 font-mono text-[10px] text-rose-300">{codeErr}</div>}
            <button
              type="button"
              onClick={() => {
                setPidConfig((c) => ({ ...c, mode: "code" }));
                setRunning(true);
              }}
              className="w-full rounded-lg bg-cyan-500 py-1.5 font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Run Script
            </button>
          </div>
        </div>
      )}

      {sidebarTab === "about" && (
        <div className="space-y-3 rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-3 leading-relaxed text-[var(--rl-muted)]">
          <h3 className="font-bold text-[var(--rl-text)]">How Line Following Works</h3>
          <p>
            <strong className="text-[var(--rl-text)]">1. Optical Sensor Bar:</strong> An array of IR reflectance sensors measures line darkness beneath the robot nose, outputting a weighted centroid error from <code className="text-cyan-300">-1</code> (right) to <code className="text-cyan-300">+1</code> (left).
          </p>
          <p>
            <strong className="text-[var(--rl-text)]">2. PID Control:</strong> Proportional gain steers toward the line, Derivative damps oscillation on curve entries, and Integral eliminates steady bias.
          </p>
          <p>
            <strong className="text-[var(--rl-text)]">3. Motor Physics & Slip:</strong> Motors have first-order response lag (τ) and torque limits. In <em>Adaptive PID</em>, target speed drops into tight curves and accelerates down straights—exceeding tire grip (μ) causes realistic centrifugal slide!
          </p>
        </div>
      )}
    </div>
  );

  const bottomDrawer = (
    <div className="space-y-3">
      {/* Live Sensor Bar + Replay + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[var(--rl-muted)]">Sensors:</span>
          {snap.sensors.analog.map((val, i) => (
            <div key={i} className="flex flex-col items-center">
              <div className="h-6 w-3 overflow-hidden rounded bg-slate-800">
                <div
                  className="w-full bg-cyan-400 transition-all duration-75"
                  style={{ height: `${Math.round((val / 1023) * 100)}%`, marginTop: `${100 - Math.round((val / 1023) * 100)}%` }}
                />
              </div>
              <span className="font-mono text-[9px] text-[var(--rl-muted)]">{i + 1}</span>
            </div>
          ))}
        </div>

        {snap.trail.length > 2 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[11px] text-[var(--rl-muted)]">Replay:</span>
            <input
              type="range"
              aria-label="Replay scrub"
              min={0}
              max={snap.trail.length - 1}
              value={replayIdx ?? snap.trail.length - 1}
              onChange={(e) => {
                setRunning(false);
                setReplayIdx(Number(e.target.value));
              }}
              className="w-32 accent-cyan-400"
            />
            {replayIdx !== null && (
              <button
                type="button"
                onClick={() => setReplayIdx(null)}
                className="rounded border border-[var(--rl-border)] px-2 py-0.5 text-[10px]"
              >
                Live
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {(["csv", "json", "png"] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => exportData(fmt)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--rl-border)] bg-[var(--rl-card)] px-2.5 py-1 text-[11px] hover:bg-white/10"
            >
              <Download className="h-3 w-3" />
              {fmt.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Telemetry Rolling Charts + Lap History */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <RollingChart
          title="Line Error & PID Terms"
          minY={-1.2}
          maxY={1.2}
          series={[
            { label: "Error", color: "#f43f5e", values: snap.telemetry.map((d) => d.error) },
            { label: "P", color: "#22d3ee", values: snap.telemetry.map((d) => d.pTerm) },
            { label: "D", color: "#a855f7", values: snap.telemetry.map((d) => d.dTerm) },
          ]}
        />
        <RollingChart
          title="Target vs Actual Speed (m/s)"
          minY={0}
          maxY={Number((vMax * 1.1).toFixed(2))}
          series={[
            { label: "Target", color: "#fbbf24", values: snap.telemetry.map((d) => d.targetSpeedMps) },
            { label: "Actual", color: "#10b981", values: snap.telemetry.map((d) => d.actualSpeedMps) },
          ]}
        />
        <div className="rounded-xl border border-[var(--rl-border)] bg-[var(--rl-card)] p-2.5 text-xs">
          <div className="mb-1.5 font-semibold">Lap History</div>
          {snap.laps.length === 0 ? (
            <div className="text-[11px] text-[var(--rl-muted)]">Complete a full loop across the green start gate to record lap times.</div>
          ) : (
            <table className="w-full font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="text-left text-[10px] text-[var(--rl-muted)]">
                  <th>Lap</th>
                  <th>Time</th>
                  <th>Avg m/s</th>
                  <th>Off-line</th>
                </tr>
              </thead>
              <tbody>
                {snap.laps.slice(0, 4).map((l) => (
                  <tr key={l.lap} className="border-t border-white/5">
                    <td>#{l.lap}</td>
                    <td className="text-emerald-400">{l.timeS.toFixed(2)}s</td>
                    <td>{l.avgSpeedMps.toFixed(2)}</td>
                    <td>{l.offLineCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <AppShell
      title="Line Follower Lab"
      subtitle="Vector spline track, 240 Hz DC-motor dynamics, 3–16 IR array, adaptive PID & JS Worker code mode"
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
        <span className="hidden rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] text-cyan-300 sm:inline">
          {track.name}
        </span>
      }
    >
      {/* Live HUD Strip */}
      <div className="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
        <StatCard label="Speed" value={`${Math.abs(snap.physics.vxBody).toFixed(2)} m/s`} sub={snap.physics.slipping ? "SLIPPING" : `max ${vMax.toFixed(2)}`} accent={snap.physics.slipping ? "amber" : "cyan"} />
        <StatCard label="Error" value={snap.sensors.lineError.toFixed(3)} sub={`contact ${Math.round(snap.sensors.contactRatio * 100)}%`} accent={snap.sensors.offLine ? "rose" : "default"} />
        <StatCard label="Motors L/R" value={`${snap.control.left.toFixed(2)} / ${snap.control.right.toFixed(2)}`} />
        <StatCard label="Lap" value={`#${snap.currentLap}`} sub={`${snap.currentLapTimeS.toFixed(2)} s`} />
        <StatCard label="Best Lap" value={snap.bestLapS !== null ? `${snap.bestLapS.toFixed(2)} s` : "—"} accent="emerald" />
        <StatCard label="Off-Line" value={snap.offLineCount} accent={snap.offLineCount > 0 ? "amber" : "default"} />
      </div>

      {/* Main Canvas Stage */}
      <div className="relative h-[calc(100%-4.4rem)] min-h-[260px] w-full">
        <LineFollowerCanvas
          track={track}
          snapshot={snap}
          robotParams={robotParams}
          editTool={editTool}
          drawWidthMm={drawWidthMm}
          showGhost={showGhost}
          showHeatTrail={showHeatTrail}
          zoom={zoom}
          colorBlind={prefs.colorBlind}
          lightTheme={prefs.theme === "light"}
          replaySample={replaySample}
          canvasExportRef={canvasExportRef}
          onCommitStroke={handleCommitStroke}
          onPlaceStart={handlePlaceStart}
        />

        {/* Zoom Controls */}
        <div className="absolute right-3 top-3 flex flex-col gap-1">
          <button type="button" onClick={() => setZoom((z) => Math.min(2.2, z + 0.2))} className="h-7 w-7 rounded-lg border border-white/20 bg-slate-950/80 text-xs font-bold text-white">+</button>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.75, z - 0.2))} className="h-7 w-7 rounded-lg border border-white/20 bg-slate-950/80 text-xs font-bold text-white">−</button>
          <button type="button" onClick={() => setZoom(1.0)} className="h-7 w-7 rounded-lg border border-white/20 bg-slate-950/80 text-[10px] font-bold text-white">1×</button>
        </div>

        {/* Manual Drive Touch Joystick */}
        {pidConfig.mode === "manual" && (
          <div className="absolute bottom-3 left-3">
            <VirtualJoystick onChange={(axes) => { joyRef.current = axes; }} />
          </div>
        )}

        {shareToast && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-emerald-400/50 bg-emerald-950/90 px-4 py-1 text-xs font-semibold text-emerald-200 shadow-lg">
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
            {shareToast}
          </div>
        )}
      </div>

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={[
          { keys: "Space", action: "Start / Pause simulation" },
          { keys: "N", action: "Step forward" },
          { keys: "R", action: "Reset robot to start gate" },
          { keys: "F", action: "Toggle fullscreen" },
          { keys: "W A S D / Arrows", action: "Drive in Manual mode" },
          { keys: "?", action: "Toggle shortcuts dialog" },
        ]}
      />

      <OnboardingTour
        open={tourOpen}
        stepIdx={tourStep}
        steps={[
          { title: "1. Pick or Draw a Track", body: "Choose from 7 competition spline tracks, draw custom solid/dotted tracks, or import any black-line image." },
          { title: "2. Tune PID & Sensors", body: "Adjust Kp/Ki/Kd or click Auto-Tune. Drag individual sensors on the chassis diagram in the Sensors tab." },
          { title: "3. Race & Analyze", body: "Compare Adaptive PID corner braking, inspect rolling P/I/D charts, race your Best Lap Ghost, or write custom JS in Code Mode." },
        ]}
        onNext={() => setTourStep((s) => s + 1)}
        onClose={() => {
          setTourOpen(false);
          try { window.localStorage.setItem("robot_labs_lf_tour_done", "1"); } catch {}
        }}
      />
    </AppShell>
  );
}
