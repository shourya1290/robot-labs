import {
  ControlOutput,
  PidConfig,
  PidState,
  createPidState,
  stepBuiltInController,
} from "./controllers";
import { segmentsIntersect } from "./math";
import {
  RobotPhysicalParams,
  RobotPhysicsState,
  createInitialPhysicsState,
  maxWheelLinearSpeed,
  stepDifferentialPhysics,
} from "./physics";
import { SeededRng } from "./rng";
import { SensorArrayConfig, SensorReading, readSensorArray } from "./sensors";
import { CompiledTrack, TrackSpec, compileTrack } from "./track";

export interface TelemetryPoint {
  t: number;
  error: number;
  pTerm: number;
  iTerm: number;
  dTerm: number;
  leftCmd: number;
  rightCmd: number;
  targetSpeedMps: number;
  actualSpeedMps: number;
}

export interface TrailSample {
  x: number;
  y: number;
  yaw: number;
  speedMps: number;
  t: number;
}

export interface LapRecord {
  lap: number;
  timeS: number;
  avgSpeedMps: number;
  offLineCount: number;
}

export interface LineFollowerSnapshot {
  simTimeS: number;
  physics: RobotPhysicsState;
  sensors: SensorReading;
  control: ControlOutput;
  currentLap: number;
  currentLapTimeS: number;
  bestLapS: number | null;
  offLineCount: number;
  laps: LapRecord[];
  telemetry: TelemetryPoint[];
  trail: TrailSample[];
  bestLapGhost: TrailSample[];
}

export class LineFollowerSim {
  readonly fixedDt = 1 / 240;
  trackSpec: TrackSpec;
  compiledTrack: CompiledTrack;
  robotParams: RobotPhysicalParams;
  sensorConfig: SensorArrayConfig;
  pidConfig: PidConfig;
  seed: number;

  private rng: SeededRng;
  private physics: RobotPhysicsState;
  private pidState: PidState;
  private lastSensors: SensorReading;
  private lastControl: ControlOutput;

  private simTimeS = 0;
  private currentLap = 1;
  private lapStartTimeS = 0;
  private lapStartDistM = 0;
  private bestLapS: number | null = null;
  private offLineCount = 0;
  private wasOffLine = false;
  private laps: LapRecord[] = [];
  private telemetry: TelemetryPoint[] = [];
  private trail: TrailSample[] = [];
  private currentLapTrail: TrailSample[] = [];
  private bestLapGhost: TrailSample[] = [];
  private lastTelemetryRecordT = -1;
  private lastTrailRecordT = -1;

  manualCmd: { left: number; right: number } = { left: 0, right: 0 };
  customCodeCmd: { left: number; right: number } | null = null;
  speedMultiplier = 1.0;

  constructor(opts: {
    track: TrackSpec;
    robotParams: RobotPhysicalParams;
    sensorConfig: SensorArrayConfig;
    pidConfig: PidConfig;
    seed?: number;
  }) {
    this.trackSpec = opts.track;
    this.compiledTrack = compileTrack(opts.track);
    this.robotParams = { ...opts.robotParams };
    this.sensorConfig = { ...opts.sensorConfig };
    this.pidConfig = { ...opts.pidConfig };
    this.seed = opts.seed ?? 42;
    this.rng = new SeededRng(this.seed);
    this.physics = createInitialPhysicsState(opts.track.startPose);
    this.pidState = createPidState();
    this.lastSensors = readSensorArray(this.compiledTrack, this.physics.pose, this.sensorConfig, this.rng);
    this.lastControl = { left: 0, right: 0, pTerm: 0, iTerm: 0, dTerm: 0, targetSpeedNorm: 0 };
  }

  setTrack(track: TrackSpec): void {
    this.trackSpec = track;
    this.compiledTrack = compileTrack(track);
    this.reset(true);
  }

  reset(clearBest = false): void {
    this.rng = new SeededRng(this.seed);
    this.physics = createInitialPhysicsState(this.trackSpec.startPose);
    this.pidState = createPidState();
    this.simTimeS = 0;
    this.currentLap = 1;
    this.lapStartTimeS = 0;
    this.lapStartDistM = 0;
    this.offLineCount = 0;
    this.wasOffLine = false;
    this.laps = [];
    this.telemetry = [];
    this.trail = [];
    this.currentLapTrail = [];
    this.lastTelemetryRecordT = -1;
    this.lastTrailRecordT = -1;
    if (clearBest) {
      this.bestLapS = null;
      this.bestLapGhost = [];
    }
    this.lastSensors = readSensorArray(this.compiledTrack, this.physics.pose, this.sensorConfig, this.rng);
    this.lastControl = { left: 0, right: 0, pTerm: 0, iTerm: 0, dTerm: 0, targetSpeedNorm: 0 };
  }

  step(): void {
    const prevPose = this.physics.pose;
    const sensors = readSensorArray(
      this.compiledTrack,
      prevPose,
      this.sensorConfig,
      this.rng,
      this.pidState.prevError
    );
    this.lastSensors = sensors;

    if (sensors.offLine && !this.wasOffLine) {
      this.offLineCount++;
    }
    this.wasOffLine = sensors.offLine;

    let ctrl: ControlOutput;
    if (this.pidConfig.mode === "manual") {
      ctrl = {
        left: this.manualCmd.left,
        right: this.manualCmd.right,
        pTerm: 0,
        iTerm: 0,
        dTerm: 0,
        targetSpeedNorm: 0.5 * (this.manualCmd.left + this.manualCmd.right),
      };
    } else if (this.pidConfig.mode === "code" && this.customCodeCmd) {
      ctrl = {
        left: this.customCodeCmd.left,
        right: this.customCodeCmd.right,
        pTerm: 0,
        iTerm: 0,
        dTerm: 0,
        targetSpeedNorm: 0.5 * (this.customCodeCmd.left + this.customCodeCmd.right),
      };
    } else {
      const scaledCfg: PidConfig = {
        ...this.pidConfig,
        baseSpeed: Math.min(1, this.pidConfig.baseSpeed * this.speedMultiplier),
        maxSpeed: Math.min(1, this.pidConfig.maxSpeed * this.speedMultiplier),
      };
      ctrl = stepBuiltInController(
        this.pidState,
        scaledCfg,
        sensors.lineError,
        sensors.curvature,
        this.fixedDt
      );
    }

    this.lastControl = ctrl;
    this.physics = stepDifferentialPhysics(
      this.physics,
      ctrl.left,
      ctrl.right,
      this.robotParams,
      this.fixedDt,
      this.rng
    );
    this.simTimeS += this.fixedDt;

    // Lap completion check: crossed finish line after traveling >= 0.8 m
    const fl = this.trackSpec.finishLine;
    const distThisLap = this.physics.distanceM - this.lapStartDistM;
    if (
      distThisLap > 0.8 &&
      segmentsIntersect(prevPose.x, prevPose.y, this.physics.pose.x, this.physics.pose.y, fl.x1, fl.y1, fl.x2, fl.y2)
    ) {
      const lapTime = this.simTimeS - this.lapStartTimeS;
      this.laps.unshift({
        lap: this.currentLap,
        timeS: Number(lapTime.toFixed(3)),
        avgSpeedMps: Number((distThisLap / Math.max(0.05, lapTime)).toFixed(2)),
        offLineCount: this.offLineCount,
      });
      if (this.laps.length > 20) this.laps.pop();

      if (this.bestLapS === null || lapTime < this.bestLapS) {
        this.bestLapS = Number(lapTime.toFixed(3));
        this.bestLapGhost = this.currentLapTrail.slice();
      }
      this.currentLap++;
      this.lapStartTimeS = this.simTimeS;
      this.lapStartDistM = this.physics.distanceM;
      this.currentLapTrail = [];
    }

    const vMax = maxWheelLinearSpeed(this.robotParams);
    if (this.simTimeS - this.lastTelemetryRecordT >= 0.04) {
      this.lastTelemetryRecordT = this.simTimeS;
      this.telemetry.push({
        t: Number(this.simTimeS.toFixed(2)),
        error: Number(sensors.lineError.toFixed(3)),
        pTerm: Number(ctrl.pTerm.toFixed(3)),
        iTerm: Number(ctrl.iTerm.toFixed(3)),
        dTerm: Number(ctrl.dTerm.toFixed(3)),
        leftCmd: Number(ctrl.left.toFixed(3)),
        rightCmd: Number(ctrl.right.toFixed(3)),
        targetSpeedMps: Number((ctrl.targetSpeedNorm * vMax).toFixed(3)),
        actualSpeedMps: Number(Math.abs(this.physics.vxBody).toFixed(3)),
      });
      if (this.telemetry.length > 300) this.telemetry.shift();
    }

    if (this.simTimeS - this.lastTrailRecordT >= 0.03) {
      this.lastTrailRecordT = this.simTimeS;
      const sample: TrailSample = {
        x: Number(this.physics.pose.x.toFixed(4)),
        y: Number(this.physics.pose.y.toFixed(4)),
        yaw: Number(this.physics.pose.yaw.toFixed(4)),
        speedMps: Number(Math.abs(this.physics.vxBody).toFixed(3)),
        t: Number((this.simTimeS - this.lapStartTimeS).toFixed(3)),
      };
      this.trail.push(sample);
      if (this.trail.length > 900) this.trail.shift();
      this.currentLapTrail.push(sample);
      if (this.currentLapTrail.length > 2500) this.currentLapTrail.shift();
    }
  }

  getSnapshot(): LineFollowerSnapshot {
    return {
      simTimeS: this.simTimeS,
      physics: this.physics,
      sensors: this.lastSensors,
      control: this.lastControl,
      currentLap: this.currentLap,
      currentLapTimeS: this.simTimeS - this.lapStartTimeS,
      bestLapS: this.bestLapS,
      offLineCount: this.offLineCount,
      laps: this.laps,
      telemetry: this.telemetry,
      trail: this.trail,
      bestLapGhost: this.bestLapGhost,
    };
  }
}

/**
 * Runs a fast deterministic PID auto-tuner over candidate gains on the given track.
 */
export function autoTunePid(
  track: TrackSpec,
  robotParams: RobotPhysicalParams,
  sensorConfig: SensorArrayConfig,
  baseConfig: PidConfig
): PidConfig {
  const candidates = [
    { kp: 0.55, ki: 0.01, kd: 0.1 },
    { kp: 0.72, ki: 0.02, kd: 0.14 },
    { kp: 0.88, ki: 0.02, kd: 0.18 },
    { kp: 1.05, ki: 0.03, kd: 0.24 },
  ];

  let bestScore = -1e9;
  let bestGain = candidates[1];

  for (const g of candidates) {
    const sim = new LineFollowerSim({
      track,
      robotParams,
      sensorConfig,
      pidConfig: {
        ...baseConfig,
        mode: "pid",
        kp: g.kp,
        ki: g.ki,
        kd: g.kd,
      },
      seed: 7,
    });

    let errSum = 0;
    const steps = 1200; // 5 seconds at 240 Hz
    for (let i = 0; i < steps; i++) {
      sim.step();
      const snap = sim.getSnapshot();
      errSum += Math.abs(snap.sensors.lineError);
    }
    const snap = sim.getSnapshot();
    const score = snap.physics.distanceM * 4 - snap.offLineCount * 5 - errSum * 0.004;
    if (score > bestScore) {
      bestScore = score;
      bestGain = g;
    }
  }

  return {
    ...baseConfig,
    kp: bestGain.kp,
    ki: bestGain.ki,
    kd: bestGain.kd,
  };
}
