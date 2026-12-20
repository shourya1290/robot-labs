import { Pose2D, Vec2, clamp } from "./math";
import { SeededRng } from "./rng";
import { CompiledTrack, sampleTrackAt } from "./track";

export interface SensorArrayConfig {
  count: number; // 3..16
  spacingM: number;
  forwardOffsetM: number;
  spotRadiusM: number;
  noiseStd: number; // 0..0.15 normalized
  ambientBias: number; // -0.2..0.2
  digitalMode: boolean;
  digitalThreshold: number; // 0..1023
  /** Optional custom per-sensor offsets in robot body frame (+x forward, +y left). */
  customOffsets?: Vec2[];
}

export const DEFAULT_SENSOR_CONFIG: SensorArrayConfig = {
  count: 8,
  spacingM: 0.013,
  forwardOffsetM: 0.072,
  spotRadiusM: 0.006,
  noiseStd: 0.015,
  ambientBias: 0.0,
  digitalMode: false,
  digitalThreshold: 512,
};

export interface SensorReading {
  /** World coordinates of each sensor element. */
  worldPositions: Vec2[];
  /** Body-local coordinates of each sensor element. */
  localPositions: Vec2[];
  /** Analog values in [0, 1023] (higher = darker line). */
  analog: number[];
  /** Normalized readings in [0, 1]. */
  normalized: number[];
  /** Digital values (0 or 1). */
  digital: number[];
  /** Weighted line centroid error in [-1, 1] (+1 = line is to the left). */
  lineError: number;
  /** Fraction [0, 1] of sensors seeing the line. */
  contactRatio: number;
  /** Local curvature under strongest sensor. */
  curvature: number;
  /** True if no sensor detects the line. */
  offLine: boolean;
}

export function getSensorLocalPositions(cfg: SensorArrayConfig): Vec2[] {
  const n = clamp(Math.round(cfg.count), 3, 16);
  if (cfg.customOffsets && cfg.customOffsets.length === n) {
    return cfg.customOffsets.map((p) => ({ x: p.x, y: p.y }));
  }
  const out: Vec2[] = [];
  const half = (n - 1) * 0.5;
  for (let i = 0; i < n; i++) {
    // Index 0 = leftmost (+y), index n-1 = rightmost (-y)
    const lat = (half - i) * cfg.spacingM;
    out.push({ x: cfg.forwardOffsetM, y: lat });
  }
  return out;
}

export function readSensorArray(
  track: CompiledTrack,
  pose: Pose2D,
  cfg: SensorArrayConfig,
  rng?: SeededRng,
  prevError = 0
): SensorReading {
  const localPositions = getSensorLocalPositions(cfg);
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);

  const worldPositions: Vec2[] = [];
  const analog: number[] = [];
  const normalized: number[] = [];
  const digital: number[] = [];

  let weightedSum = 0;
  let weightTotal = 0;
  let maxCurv = 0;
  let activeCount = 0;

  const halfSpan = Math.max(
    1e-4,
    localPositions.reduce((acc, p) => Math.max(acc, Math.abs(p.y)), 0)
  );

  for (let i = 0; i < localPositions.length; i++) {
    const lp = localPositions[i];
    const wx = pose.x + lp.x * c - lp.y * s;
    const wy = pose.y + lp.x * s + lp.y * c;
    worldPositions.push({ x: wx, y: wy });

    const sample = sampleTrackAt(track, wx, wy, cfg.spotRadiusM);
    const noise = cfg.noiseStd > 0 && rng ? rng.nextGaussian(0, cfg.noiseStd) : 0;
    const rawNorm = clamp(sample.intensity + cfg.ambientBias + noise, 0, 1);
    const rawAnalog = Math.round(rawNorm * 1023);
    const isHit = rawAnalog >= cfg.digitalThreshold ? 1 : 0;

    const effectiveNorm = cfg.digitalMode ? isHit : rawNorm;
    analog.push(cfg.digitalMode ? isHit * 1023 : rawAnalog);
    normalized.push(effectiveNorm);
    digital.push(isHit);

    if (isHit) activeCount++;
    if (sample.curvature > maxCurv && effectiveNorm > 0.25) {
      maxCurv = sample.curvature;
    }

    const w = Math.max(0, effectiveNorm - 0.12);
    if (w > 0) {
      weightedSum += (lp.y / halfSpan) * w;
      weightTotal += w;
    }
  }

  const offLine = activeCount === 0 && weightTotal < 0.05;
  const lineError = offLine
    ? Math.sign(prevError) || 0
    : clamp(weightedSum / Math.max(1e-6, weightTotal), -1, 1);

  return {
    worldPositions,
    localPositions,
    analog,
    normalized,
    digital,
    lineError,
    contactRatio: activeCount / localPositions.length,
    curvature: maxCurv,
    offLine,
  };
}
