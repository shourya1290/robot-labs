import { clamp } from "./math";

export type ControllerMode = "bangbang" | "p" | "pd" | "pid" | "adaptive_pid" | "code" | "manual";

export interface PidConfig {
  mode: ControllerMode;
  kp: number;
  ki: number;
  kd: number;
  /** Normalized base speed [0.05, 1.0]. */
  baseSpeed: number;
  /** Normalized max speed [0.1, 1.0] used in adaptive mode on straights. */
  maxSpeed: number;
  /** How aggressively adaptive mode slows on error/curvature [0, 1]. */
  cornerSlowdown: number;
}

export const DEFAULT_PID_CONFIG: PidConfig = {
  mode: "adaptive_pid",
  kp: 0.72,
  ki: 0.02,
  kd: 0.14,
  baseSpeed: 0.42,
  maxSpeed: 0.88,
  cornerSlowdown: 0.68,
};

export interface PidState {
  integral: number;
  prevError: number;
  filteredD: number;
}

export interface ControlOutput {
  left: number;
  right: number;
  pTerm: number;
  iTerm: number;
  dTerm: number;
  targetSpeedNorm: number;
}

export function createPidState(): PidState {
  return { integral: 0, prevError: 0, filteredD: 0 };
}

export function stepBuiltInController(
  pidState: PidState,
  cfg: PidConfig,
  error: number,
  curvature: number,
  dt: number
): ControlOutput {
  if (cfg.mode === "bangbang") {
    const turn = Math.abs(error) < 0.08 ? 0 : Math.sign(error) * 0.45;
    pidState.prevError = error;
    return {
      left: clamp(cfg.baseSpeed - turn, -1, 1),
      right: clamp(cfg.baseSpeed + turn, -1, 1),
      pTerm: turn,
      iTerm: 0,
      dTerm: 0,
      targetSpeedNorm: cfg.baseSpeed,
    };
  }

  const useI = cfg.mode === "pid" || cfg.mode === "adaptive_pid";
  const useD = cfg.mode === "pd" || cfg.mode === "pid" || cfg.mode === "adaptive_pid";

  if (useI) {
    pidState.integral = clamp(pidState.integral + error * dt, -0.8, 0.8);
  } else {
    pidState.integral = 0;
  }

  const rawD = dt > 1e-6 ? (error - pidState.prevError) / dt : 0;
  // Mild low-pass filter on derivative to avoid amplifying sensor noise
  pidState.filteredD = pidState.filteredD * 0.65 + rawD * 0.35;
  pidState.prevError = error;

  const pTerm = cfg.kp * error;
  const iTerm = useI ? cfg.ki * pidState.integral : 0;
  const dTerm = useD ? cfg.kd * pidState.filteredD * 0.04 : 0;
  const steer = pTerm + iTerm + dTerm;

  let targetSpeed = cfg.baseSpeed;
  if (cfg.mode === "adaptive_pid") {
    const errFactor = clamp(Math.abs(error) * 1.35, 0, 1);
    const curvFactor = clamp(curvature * 0.35, 0, 1);
    const demand = Math.max(errFactor, curvFactor);
    const minSpeed = Math.max(0.16, cfg.baseSpeed * (1 - 0.55 * cfg.cornerSlowdown));
    targetSpeed = cfg.maxSpeed - (cfg.maxSpeed - minSpeed) * demand;
  }

  // Positive error = line is to the left -> turn left -> right faster than left
  const left = clamp(targetSpeed - steer, -1, 1);
  const right = clamp(targetSpeed + steer, -1, 1);

  return {
    left,
    right,
    pTerm,
    iTerm,
    dTerm,
    targetSpeedNorm: targetSpeed,
  };
}
