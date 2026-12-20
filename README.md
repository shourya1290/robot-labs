# Robot Labs — Line Follower Lab & Maze Solver Lab

Two standalone, zero-backend robotics simulators sharing a deterministic 240 Hz TypeScript physics & sensor core (`@robot-labs/core`) and a responsive dark/light engineering UI kit (`@robot-labs/ui-kit`).

## Apps
- **Line Follower Lab (`apps/line-follower`, port `5173`)**: Vector spline & bitmap-imported tracks, 240 Hz differential-drive motor lag + lateral tire slip, draggable 3–16 IR sensor array, Bang-Bang / P / PD / PID / Adaptive Curvature PID, PID Auto-Tune, sandboxed Web Worker JS Code Mode, Best Lap Ghost, speed heat trail, replay scrub bar, and CSV/JSON/PNG export.
- **Maze Solver Lab (`apps/maze-solver`, port `5174`)**:
  - **B1 · Line Maze**: Multi-attempt exploration (`1..10` attempts) using Left-Hand Rule + real PID + 8-sensor bar, live `L/S/R/B` folding (`LBL→S`, `LBS→R`, etc.), interactive maze editor, seeded random generator, and Final Attempt shortest-path speed-run with straightaway boost and corner braking.
  - **B2 · Grid Maze (Micromouse)**: `8×8` / `12×12` / `16×16` continuous-motion simulator with Live Flood Fill, Left-Hand, DFS, and A* comparison, flood-fill distance overlay, optional sensor noise & encoder drift, and Compare Runs bar chart.

## Quickstart
```bash
npm install
npm run dev:line-follower   # http://localhost:5173
npm run dev:maze-solver     # http://localhost:5174
```

## Build, Test & E2E
```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```
