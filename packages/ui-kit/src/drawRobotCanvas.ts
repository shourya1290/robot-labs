import { RobotPhysicsState, SensorReading } from "@robot-labs/core";

export function speedToColor(speedMps: number, maxSpeedMps: number, colorBlind = false): string {
  const t = Math.max(0, Math.min(1, speedMps / Math.max(0.1, maxSpeedMps)));
  if (colorBlind) {
    // Okabe-Ito safe ramp: deep blue -> sky -> orange
    const r = Math.round(30 + t * 220);
    const g = Math.round(90 + (1 - Math.abs(t - 0.5) * 2) * 90);
    const b = Math.round(220 - t * 200);
    return `rgb(${r},${g},${b})`;
  }
  // Emerald/Cyan -> Amber -> Rose/Bright
  const r = Math.round(16 + t * 230);
  const g = Math.round(210 - t * 70);
  const b = Math.round(220 - t * 180);
  return `rgb(${r},${g},${b})`;
}

/**
 * Draws an anti-aliased top-down differential-drive robot with rotating wheel treads,
 * chassis trim, heading vector, and glowing optical sensor array dots.
 */
export function drawDifferentialRobot(
  ctx: CanvasRenderingContext2D,
  physics: RobotPhysicsState,
  sensors: SensorReading | null,
  wheelbaseM: number,
  scale: number,
  wx: (x: number) => number,
  wy: (y: number) => number,
  opts?: { alpha?: number; colorBlind?: boolean; label?: string }
): void {
  const { pose, leftWheelAngleRad, rightWheelAngleRad, slipping } = physics;
  const alpha = opts?.alpha ?? 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(wx(pose.x), wy(pose.y));
  ctx.rotate(-pose.yaw);

  const wb = wheelbaseM * scale;
  const bodyL = Math.max(22, wb * 1.15);
  const bodyW = Math.max(18, wb * 0.92);
  const wheelW = Math.max(5, bodyL * 0.36);
  const wheelH = Math.max(4, wb * 0.16);

  // Wheels with rotating tread ticks
  for (const [sideY, wAngle] of [
    [-wb * 0.5, leftWheelAngleRad],
    [wb * 0.5, rightWheelAngleRad],
  ] as const) {
    ctx.save();
    ctx.translate(-bodyL * 0.12, sideY);
    ctx.fillStyle = slipping ? "#f97316" : "#0f172a";
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-wheelW / 2, -wheelH / 2, wheelW, wheelH, 2);
    ctx.fill();
    ctx.stroke();

    // Animated tread bar cycling with wheel angle
    const phase = ((wAngle / (Math.PI * 2)) % 1 + 1) % 1;
    const treadX = -wheelW * 0.38 + phase * wheelW * 0.76;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(treadX, -wheelH * 0.42);
    ctx.lineTo(treadX, wheelH * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  // Main chassis
  ctx.fillStyle = "#1e293b";
  ctx.strokeStyle = opts?.colorBlind ? "#56b4e9" : "#22d3ee";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-bodyL * 0.45, -bodyW * 0.5, bodyL, bodyW, 5);
  ctx.fill();
  ctx.stroke();

  // Sensor boom arm
  if (sensors && sensors.localPositions.length > 0) {
    const first = sensors.localPositions[0];
    const last = sensors.localPositions[sensors.localPositions.length - 1];
    ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bodyL * 0.42, 0);
    ctx.lineTo(first.x * scale, 0);
    ctx.moveTo(first.x * scale, -first.y * scale);
    ctx.lineTo(last.x * scale, -last.y * scale);
    ctx.stroke();
  }

  // Heading chevron
  ctx.fillStyle = opts?.colorBlind ? "#e69f00" : "#10b981";
  ctx.beginPath();
  ctx.moveTo(bodyL * 0.35, 0);
  ctx.lineTo(bodyL * 0.05, -bodyW * 0.24);
  ctx.lineTo(bodyL * 0.05, bodyW * 0.24);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Glowing sensor LEDs in world space so readings stay crisp
  if (sensors && alpha > 0.6) {
    for (let i = 0; i < sensors.worldPositions.length; i++) {
      const sp = sensors.worldPositions[i];
      const val = sensors.normalized[i] ?? 0;
      const px = wx(sp.x);
      const py = wy(sp.y);
      ctx.save();
      if (val > 0.35) {
        ctx.shadowColor = opts?.colorBlind ? "#e69f00" : "#22d3ee";
        ctx.shadowBlur = 7;
        ctx.fillStyle = opts?.colorBlind ? "#e69f00" : "#22d3ee";
      } else {
        ctx.fillStyle = "#334155";
      }
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.6, Math.min(4.8, scale * 0.004)), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }
  }
}
