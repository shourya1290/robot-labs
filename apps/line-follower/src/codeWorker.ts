export const EXAMPLE_SCRIPTS: { id: string; name: string; code: string }[] = [
  {
    id: "pd",
    name: "1. Classic PD Follower",
    code: `// sensors: array of normalized values [0..1] (left to right)
// state: { error, prevError, speed, distance, simTime }
function control(sensors, state) {
  const kp = 0.72;
  const kd = 0.16;
  const d = (state.error - state.prevError) * 12;
  const steer = kp * state.error + kd * d;
  const base = 0.45;
  return {
    left: Math.max(-1, Math.min(1, base - steer)),
    right: Math.max(-1, Math.min(1, base + steer)),
  };
}`,
  },
  {
    id: "adaptive",
    name: "2. Adaptive Corner Speed",
    code: `// Accelerates on straights and brakes smoothly in curves
function control(sensors, state) {
  const errAbs = Math.abs(state.error);
  const base = errAbs < 0.14 ? 0.85 : Math.max(0.28, 0.75 - errAbs * 0.65);
  const d = (state.error - state.prevError) * 14;
  const steer = 0.78 * state.error + 0.15 * d;
  return {
    left: Math.max(-1, Math.min(1, base - steer)),
    right: Math.max(-1, Math.min(1, base + steer)),
  };
}`,
  },
  {
    id: "weighted",
    name: "3. Custom Weighted Array",
    code: `// Computes custom centroid directly from raw sensor bar
function control(sensors, state) {
  const n = sensors.length;
  let sum = 0, wSum = 0;
  for (let i = 0; i < n; i++) {
    const pos = ((n - 1) / 2 - i) / Math.max(1, (n - 1) / 2);
    const val = Math.max(0, sensors[i] - 0.15);
    sum += pos * val;
    wSum += val;
  }
  const err = wSum > 0.05 ? sum / wSum : Math.sign(state.prevError || 0);
  const steer = 0.75 * err + 0.12 * (err - state.prevError) * 10;
  return { left: 0.48 - steer, right: 0.48 + steer };
}`,
  },
];

export class SandboxedControlWorker {
  private worker: Worker | null = null;
  private latestResult: { left: number; right: number } | null = null;
  private lastError: string | null = null;
  private pending = false;

  compile(userCode: string): string | null {
    this.terminate();
    this.lastError = null;
    try {
      const workerBody = `
        "use strict";
        let fn = null;
        try {
          fn = (0, eval)("(" + ${JSON.stringify(
            `function(__sensors, __state) { ${userCode}\n return typeof control === "function" ? control(__sensors, __state) : { left: 0, right: 0 }; }`
          )} + ")");
        } catch (err) {
          self.postMessage({ error: String(err) });
        }
        self.onmessage = function(e) {
          if (!fn) return;
          try {
            const res = fn(e.data.sensors, e.data.state);
            const left = Number(res && res.left) || 0;
            const right = Number(res && res.right) || 0;
            self.postMessage({ left: Math.max(-1, Math.min(1, left)), right: Math.max(-1, Math.min(1, right)) });
          } catch (err) {
            self.postMessage({ error: String(err) });
          }
        };
      `;
      const blob = new Blob([workerBody], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      const w = new Worker(url);
      URL.revokeObjectURL(url);
      w.onmessage = (ev) => {
        this.pending = false;
        if (ev.data.error) {
          this.lastError = String(ev.data.error);
        } else {
          this.latestResult = { left: ev.data.left, right: ev.data.right };
          this.lastError = null;
        }
      };
      w.onerror = (err) => {
        this.pending = false;
        this.lastError = err.message || "Worker runtime error";
      };
      this.worker = w;
      return null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return this.lastError;
    }
  }

  requestStep(sensors: number[], state: Record<string, number>): { left: number; right: number } | null {
    if (this.worker && !this.pending) {
      this.pending = true;
      this.worker.postMessage({ sensors, state });
    }
    return this.latestResult;
  }

  getError(): string | null {
    return this.lastError;
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending = false;
  }
}
