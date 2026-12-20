import { Pose2D, Vec2, closestPointOnSegment, sampleCatmullRom } from "./math";

export type TrackSegmentStyle = "solid" | "dotted" | "gap";

export interface TrackSegment {
  id: string;
  points: Vec2[];
  closed?: boolean;
  spline?: boolean;
  widthM: number;
  style: TrackSegmentStyle;
  dashLengthM?: number;
  gapLengthM?: number;
}

export interface BitmapDistanceField {
  width: number;
  height: number;
  widthM: number;
  heightM: number;
  /** Signed or unsigned distance (m) from each cell center to the nearest dark line pixel. */
  distances: number[];
  lineHalfWidthM: number;
}

export interface TrackSpec {
  id: string;
  name: string;
  description: string;
  widthM: number;
  heightM: number;
  startPose: Pose2D;
  finishLine: { x1: number; y1: number; x2: number; y2: number };
  segments: TrackSegment[];
  bitmapField?: BitmapDistanceField;
}

interface CompiledSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cumStart: number;
  length: number;
  halfWidth: number;
  style: TrackSegmentStyle;
  dashLen: number;
  gapLen: number;
  curvature: number;
}

export interface CompiledTrack {
  spec: TrackSpec;
  primitives: CompiledSegment[];
}

export interface TrackSample {
  /** Signed distance outside line edge (<= 0 means inside line, > 0 outside). */
  edgeDistanceM: number;
  /** Distance from centerline (m). */
  centerDistanceM: number;
  /** Line intensity in [0, 1] where 1 = pure black line, 0 = white background. */
  intensity: number;
  /** Nearest centerline point. */
  closestX: number;
  closestY: number;
  /** Estimated local curvature (1/m) at nearest segment. */
  curvature: number;
}

export function compileTrack(spec: TrackSpec): CompiledTrack {
  const primitives: CompiledSegment[] = [];

  for (const seg of spec.segments) {
    if (seg.points.length < 2) continue;
    const pts = seg.spline
      ? sampleCatmullRom(seg.points, Boolean(seg.closed), 14)
      : seg.closed
        ? [...seg.points, seg.points[0]]
        : seg.points;

    let cum = 0;
    const halfW = Math.max(0.004, seg.widthM * 0.5);
    const dashLen = seg.dashLengthM ?? 0.045;
    const gapLen = seg.gapLengthM ?? 0.035;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;

      let curvature = 0;
      if (i > 0 && i < pts.length - 1) {
        const pPrev = pts[i - 1];
        const a1 = Math.atan2(a.y - pPrev.y, a.x - pPrev.x);
        const a2 = Math.atan2(b.y - a.y, b.x - a.x);
        let dAng = a2 - a1;
        while (dAng > Math.PI) dAng -= 2 * Math.PI;
        while (dAng < -Math.PI) dAng += 2 * Math.PI;
        curvature = Math.abs(dAng) / Math.max(0.02, len);
      }

      primitives.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        cumStart: cum,
        length: len,
        halfWidth: halfW,
        style: seg.style,
        dashLen,
        gapLen,
        curvature,
      });
      cum += len;
    }
  }

  return { spec, primitives };
}

export function sampleTrackAt(
  compiled: CompiledTrack,
  x: number,
  y: number,
  spotRadiusM = 0.006
): TrackSample {
  let bestCenterDist = 1e9;
  let bestEdgeDist = 1e9;
  let bestX = x;
  let bestY = y;
  let bestCurv = 0;

  for (let i = 0; i < compiled.primitives.length; i++) {
    const seg = compiled.primitives[i];
    if (seg.style === "gap") continue;

    const cp = closestPointOnSegment(x, y, seg.x1, seg.y1, seg.x2, seg.y2);

    if (seg.style === "dotted") {
      const arc = seg.cumStart + cp.t * seg.length;
      const period = seg.dashLen + seg.gapLen;
      const phase = arc % period;
      if (phase > seg.dashLen) {
        // Compute distance to end of previous dash or start of next dash
        const distInGap = Math.min(phase - seg.dashLen, period - phase);
        const effCenter = Math.hypot(cp.dist, distInGap);
        const edge = effCenter - seg.halfWidth;
        if (edge < bestEdgeDist) {
          bestEdgeDist = edge;
          bestCenterDist = effCenter;
          bestX = cp.x;
          bestY = cp.y;
          bestCurv = seg.curvature;
        }
        continue;
      }
    }

    const edge = cp.dist - seg.halfWidth;
    if (edge < bestEdgeDist) {
      bestEdgeDist = edge;
      bestCenterDist = cp.dist;
      bestX = cp.x;
      bestY = cp.y;
      bestCurv = seg.curvature;
    }
  }

  // Optional imported bitmap distance field lookup (bilinear)
  const bf = compiled.spec.bitmapField;
  if (bf && x >= 0 && x <= bf.widthM && y >= 0 && y <= bf.heightM) {
    const fx = (x / bf.widthM) * (bf.width - 1);
    const fy = (y / bf.heightM) * (bf.height - 1);
    const ix = Math.max(0, Math.min(bf.width - 2, Math.floor(fx)));
    const iy = Math.max(0, Math.min(bf.height - 2, Math.floor(fy)));
    const tx = fx - ix;
    const ty = fy - iy;
    const d00 = bf.distances[iy * bf.width + ix] ?? 1;
    const d10 = bf.distances[iy * bf.width + ix + 1] ?? 1;
    const d01 = bf.distances[(iy + 1) * bf.width + ix] ?? 1;
    const d11 = bf.distances[(iy + 1) * bf.width + ix + 1] ?? 1;
    const dist =
      (d00 * (1 - tx) + d10 * tx) * (1 - ty) + (d01 * (1 - tx) + d11 * tx) * ty;
    const edge = dist - bf.lineHalfWidthM;
    if (edge < bestEdgeDist) {
      bestEdgeDist = edge;
      bestCenterDist = dist;
    }
  }

  // Smooth sensor spot overlap over line edge
  let intensity = 0;
  if (bestEdgeDist <= -spotRadiusM) {
    intensity = 1;
  } else if (bestEdgeDist >= spotRadiusM) {
    intensity = 0;
  } else {
    const t = (spotRadiusM - bestEdgeDist) / (2 * spotRadiusM);
    intensity = t * t * (3 - 2 * t);
  }

  return {
    edgeDistanceM: bestEdgeDist,
    centerDistanceM: bestCenterDist,
    intensity,
    closestX: bestX,
    closestY: bestY,
    curvature: bestCurv,
  };
}

/**
 * Converts a monochrome binary mask (true = black line) into an approximate Euclidean
 * distance field using a 2-pass Chamfer distance transform (zero DOM required).
 */
export function buildDistanceFieldFromMask(
  mask: readonly boolean[],
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  lineHalfWidthM = 0.008
): BitmapDistanceField {
  const n = width * height;
  const dist = new Float64Array(n);
  const INF = 1e6;
  const cellW = widthM / Math.max(1, width);
  const cellH = heightM / Math.max(1, height);
  const stepOrtho = 0.5 * (cellW + cellH);
  const stepDiag = Math.hypot(cellW, cellH);

  for (let i = 0; i < n; i++) {
    dist[i] = mask[i] ? 0 : INF;
  }

  // Forward pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + stepOrtho);
      if (y > 0) d = Math.min(d, dist[i - width] + stepOrtho);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - width - 1] + stepDiag);
      if (x < width - 1 && y > 0) d = Math.min(d, dist[i - width + 1] + stepDiag);
      dist[i] = d;
    }
  }

  // Backward pass
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let d = dist[i];
      if (x < width - 1) d = Math.min(d, dist[i + 1] + stepOrtho);
      if (y < height - 1) d = Math.min(d, dist[i + width] + stepOrtho);
      if (x < width - 1 && y < height - 1) d = Math.min(d, dist[i + width + 1] + stepDiag);
      if (x > 0 && y < height - 1) d = Math.min(d, dist[i + width - 1] + stepDiag);
      dist[i] = d;
    }
  }

  return {
    width,
    height,
    widthM,
    heightM,
    distances: Array.from(dist),
    lineHalfWidthM,
  };
}

// ---------------------------------------------------------------------------
// Built-in Vector Track Presets
// ---------------------------------------------------------------------------

function alignTrackStart(spec: TrackSpec): TrackSpec {
  const firstSeg = spec.segments[0];
  if (!firstSeg || firstSeg.points.length < 2) return spec;
  const pts = firstSeg.spline
    ? sampleCatmullRom(firstSeg.points, Boolean(firstSeg.closed), 14)
    : firstSeg.closed
      ? [...firstSeg.points, firstSeg.points[0]]
      : firstSeg.points;
  if (pts.length < 2) return spec;

  let bestI = 0;
  let bestD = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i].x - spec.startPose.x, pts[i].y - spec.startPose.y);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  const p = pts[bestI];
  const nxt = pts[Math.min(pts.length - 1, bestI + 1)];
  const yaw = Math.atan2(nxt.y - p.y, nxt.x - p.x);
  const nx = -Math.sin(yaw);
  const ny = Math.cos(yaw);
  const gateHalf = 0.16;
  return {
    ...spec,
    startPose: { x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)), yaw: Number(yaw.toFixed(4)) },
    finishLine: {
      x1: Number((p.x - nx * gateHalf).toFixed(4)),
      y1: Number((p.y - ny * gateHalf).toFixed(4)),
      x2: Number((p.x + nx * gateHalf).toFixed(4)),
      y2: Number((p.y + ny * gateHalf).toFixed(4)),
    },
  };
}

export const TRACK_PRESETS: TrackSpec[] = ([
  {
    id: "oval",
    name: "Speed Oval",
    description: "Wide high-speed stadium oval ideal for tuning base PID and straight acceleration.",
    widthM: 3.2,
    heightM: 2.2,
    startPose: { x: 1.6, y: 0.42, yaw: 0 },
    finishLine: { x1: 1.6, y1: 0.25, x2: 1.6, y2: 0.59 },
    segments: [
      {
        id: "main",
        spline: true,
        closed: true,
        widthM: 0.022,
        style: "solid",
        points: [
          { x: 0.85, y: 0.42 },
          { x: 2.35, y: 0.42 },
          { x: 2.78, y: 1.1 },
          { x: 2.35, y: 1.78 },
          { x: 0.85, y: 1.78 },
          { x: 0.42, y: 1.1 },
        ],
      },
    ],
  },
  {
    id: "figure8",
    name: "Figure-8 Crossover",
    description: "Classic figure-8 loop with a central crossing intersection testing sensor momentum.",
    widthM: 3.2,
    heightM: 2.2,
    startPose: { x: 1.15, y: 0.45, yaw: 0.2 },
    finishLine: { x1: 1.15, y1: 0.28, x2: 1.15, y2: 0.62 },
    segments: [
      {
        id: "loop",
        spline: true,
        closed: true,
        widthM: 0.022,
        style: "solid",
        points: [
          { x: 0.45, y: 1.1 },
          { x: 0.85, y: 1.78 },
          { x: 1.6, y: 1.1 },
          { x: 2.35, y: 0.42 },
          { x: 2.78, y: 1.1 },
          { x: 2.35, y: 1.78 },
          { x: 1.6, y: 1.1 },
          { x: 0.85, y: 0.42 },
        ],
      },
    ],
  },
  {
    id: "scurves",
    name: "S-Curves Sweeper",
    description: "Flowing sinusoidal S-curves rewarding smooth derivative damping and adaptive speed.",
    widthM: 3.4,
    heightM: 2.2,
    startPose: { x: 1.7, y: 0.36, yaw: 0 },
    finishLine: { x1: 1.7, y1: 0.2, x2: 1.7, y2: 0.52 },
    segments: [
      {
        id: "s_loop",
        spline: true,
        closed: true,
        widthM: 0.02,
        style: "solid",
        points: [
          { x: 0.8, y: 0.36 },
          { x: 2.6, y: 0.36 },
          { x: 2.95, y: 0.85 },
          { x: 2.35, y: 1.15 },
          { x: 2.85, y: 1.62 },
          { x: 2.25, y: 1.88 },
          { x: 1.65, y: 1.45 },
          { x: 1.05, y: 1.88 },
          { x: 0.45, y: 1.55 },
          { x: 0.85, y: 1.05 },
          { x: 0.42, y: 0.65 },
        ],
      },
    ],
  },
  {
    id: "hairpins",
    name: "Hairpin Challenge",
    description: "Long high-speed straights into tight 180-degree hairpins; going too fast causes spinout.",
    widthM: 3.4,
    heightM: 2.2,
    startPose: { x: 1.4, y: 0.34, yaw: 0 },
    finishLine: { x1: 1.4, y1: 0.18, x2: 1.4, y2: 0.5 },
    segments: [
      {
        id: "hp",
        spline: true,
        closed: true,
        widthM: 0.02,
        style: "solid",
        points: [
          { x: 0.55, y: 0.34 },
          { x: 2.85, y: 0.34 },
          { x: 3.05, y: 0.65 },
          { x: 2.55, y: 0.86 },
          { x: 1.35, y: 0.86 },
          { x: 1.1, y: 1.12 },
          { x: 1.4, y: 1.38 },
          { x: 2.85, y: 1.38 },
          { x: 3.02, y: 1.68 },
          { x: 2.7, y: 1.9 },
          { x: 0.65, y: 1.9 },
          { x: 0.38, y: 1.4 },
          { x: 0.72, y: 1.05 },
          { x: 0.36, y: 0.65 },
        ],
      },
    ],
  },
  {
    id: "chicane",
    name: "Chicane & Variable Width",
    description: "Rapid left-right chicane transitions with thin technical tape and a dotted bridge.",
    widthM: 3.4,
    heightM: 2.2,
    startPose: { x: 1.5, y: 0.36, yaw: 0 },
    finishLine: { x1: 1.5, y1: 0.2, x2: 1.5, y2: 0.52 },
    segments: [
      {
        id: "main",
        spline: true,
        closed: false,
        widthM: 0.022,
        style: "solid",
        points: [
          { x: 1.2, y: 0.36 },
          { x: 2.75, y: 0.36 },
          { x: 2.98, y: 0.9 },
          { x: 2.55, y: 1.75 },
          { x: 1.9, y: 1.82 },
          { x: 1.65, y: 1.35 },
          { x: 1.35, y: 1.82 },
          { x: 1.05, y: 1.35 },
          { x: 0.75, y: 1.82 },
          { x: 0.42, y: 1.3 },
          { x: 0.45, y: 0.55 },
          { x: 0.85, y: 0.36 },
        ],
      },
      {
        id: "dotted_bridge",
        spline: false,
        closed: false,
        widthM: 0.018,
        style: "dotted",
        dashLengthM: 0.045,
        gapLengthM: 0.03,
        points: [
          { x: 0.85, y: 0.36 },
          { x: 1.2, y: 0.36 },
        ],
      },
    ],
  },
  {
    id: "grid90",
    name: "90° Technical Grid",
    description: "Sharp 90-degree corners plus a dotted line segment requiring tight sensor tracking.",
    widthM: 3.2,
    heightM: 2.2,
    startPose: { x: 1.3, y: 0.38, yaw: 0 },
    finishLine: { x1: 1.3, y1: 0.22, x2: 1.3, y2: 0.54 },
    segments: [
      {
        id: "rect_path",
        spline: false,
        closed: false,
        widthM: 0.022,
        style: "solid",
        points: [
          { x: 0.55, y: 0.38 },
          { x: 2.65, y: 0.38 },
          { x: 2.65, y: 1.05 },
          { x: 1.95, y: 1.05 },
          { x: 1.95, y: 1.82 },
          { x: 0.55, y: 1.82 },
          { x: 0.55, y: 1.15 },
          { x: 1.25, y: 1.15 },
          { x: 1.25, y: 0.75 },
          { x: 0.55, y: 0.75 },
          { x: 0.55, y: 0.38 },
        ],
      },
    ],
  },
  {
    id: "competition",
    name: "RoboCup Grand Prix",
    description: "Competition circuit mixing fast straights, sweeping curves, sharp 90° turns, and crossover.",
    widthM: 3.6,
    heightM: 2.4,
    startPose: { x: 1.5, y: 0.35, yaw: 0 },
    finishLine: { x1: 1.5, y1: 0.18, x2: 1.5, y2: 0.52 },
    segments: [
      {
        id: "gp",
        spline: true,
        closed: true,
        widthM: 0.02,
        style: "solid",
        points: [
          { x: 0.6, y: 0.35 },
          { x: 2.95, y: 0.35 },
          { x: 3.25, y: 0.75 },
          { x: 2.85, y: 1.18 },
          { x: 2.05, y: 0.92 },
          { x: 1.85, y: 1.45 },
          { x: 2.95, y: 1.58 },
          { x: 3.18, y: 2.04 },
          { x: 2.35, y: 2.12 },
          { x: 1.7, y: 1.82 },
          { x: 1.05, y: 2.1 },
          { x: 0.42, y: 1.85 },
          { x: 0.52, y: 1.22 },
          { x: 1.15, y: 0.98 },
          { x: 0.42, y: 0.72 },
        ],
      },
    ],
  },
] as TrackSpec[]).map(alignTrackStart);

export function getTrackPreset(id: string): TrackSpec {
  return TRACK_PRESETS.find((t) => t.id === id) ?? TRACK_PRESETS[0];
}

export function encodeTrackToJson(spec: TrackSpec): string {
  const clean: TrackSpec = { ...spec, bitmapField: undefined };
  return JSON.stringify(clean);
}

export function decodeTrackFromJson(raw: string): TrackSpec | null {
  try {
    const parsed = JSON.parse(raw) as TrackSpec;
    if (!parsed || typeof parsed.widthM !== "number" || !Array.isArray(parsed.segments)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
