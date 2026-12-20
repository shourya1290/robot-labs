# Architecture (`robot-labs`)

## Monorepo Structure
```
robot-labs/
  packages/
    core/          # Pure TypeScript, zero DOM, 240 Hz physics, sensors, tracks, mazes, solvers
    ui-kit/        # Shared React theme variables, AppShell, RollingChart, VirtualJoystick, modals
  apps/
    line-follower/ # Project A standalone Vite + React + Canvas app
    maze-solver/   # Project B standalone Vite + React + Canvas app (B1 Line Maze + B2 Grid Maze)
  docs/            # Reference analysis, architecture, controls, algorithms, screenshots
  e2e/             # Playwright smoke tests
```

## Key Design Decisions
1. **Pure Deterministic Core (`@robot-labs/core`):** Fixed `dt = 1/240 s` physics and `SeededRng` (`Mulberry32`) guarantee identical runs for identical seeds, enabling deterministic Vitest suites and replay scrubbing.
2. **Resolution-Independent Vector Tracks (`track.ts`):** Tracks are stored as Catmull-Rom splines and polyline segments with metric widths (`m`) and styles (`solid`, `dotted`, `gap`), rather than brittle image pixels. Imported PNG tracks convert into a Chamfer Euclidean distance field.
3. **Dual-Layer Canvas Rendering:** Static track boards are cached into an offscreen canvas (`staticCanvasRef`), while the dynamic layer renders the robot, spinning wheels, glowing sensor LEDs, ghost, and speed heat trail at 60 fps.
4. **Web Worker Code Sandbox (`codeWorker.ts`):** Custom `control(sensors, state)` user scripts execute inside an isolated Blob Web Worker with zero DOM access.
