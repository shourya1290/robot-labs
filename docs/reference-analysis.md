# Reference Analysis & Architectural Plan

> **Strict Originality Policy:** All code, vector tracks, mazes, robot art, UI components, and educational copy in `robot-labs` are written 100% originally. The cloned repositories in `reference/` are read-only conceptual references and are gitignored (`reference/`).

---

## 1. Cloned Repositories (`reference/`)

### 1.1 `yanvgf/line-follower-simulator` (`reference/yanvgf-lfs`)
- **License:** **No `LICENSE` file present** in repository (all rights reserved by default; zero code/assets copied).
- **Stack:** Python 3.12, `pygame 2.5.2`, `numpy 1.26.0`.
- **Architecture:** Two-script flow (`setup.py` + `main.py`), `classes.py` (`Motor`, `Sensor`, `Robot`), `utils.py`.
- **Strengths:**
  - Visual interactive setup (`setup.py`) where users click on the arena to place/rotate the robot and left-click to place individual sensors, persisting to `setup.txt`.
  - Clean separation of `Motor` (RPM + wheel radius), `Sensor` (rotated offset in robot frame), and `Robot` differential-drive kinematics.
- **Weaknesses & Missing Features:**
  - Desktop-only `pygame` window; no browser/phone support or URL sharing.
  - Binary pixel thresholding (`pygame.Surface.get_at()` against gray `127.5`) on a static `map.png`, making sensing resolution-dependent and brittle to anti-aliasing.
  - No motor acceleration lag, inertia, torque limit, or tire slip; instantaneous RPM changes.
  - No track editor, no lap timer, no sensor noise/ambient bias, no telemetry charts, no replay/export, and robot/track parameters require editing code or `setup.txt`.

### 1.2 `team-raiju/line-follower-simulator` (`reference/raiju-lfs`)
- **License:** **No `LICENSE` file present** in repository (zero code/assets/track images copied).
- **Stack:** Python, `pygame`, `numpy`, `matplotlib`, `opencv-python`.
- **Architecture:** `simulator.py` orchestrating `robot.py`, `motor.py`, `load_track.py`, `map_configs.py`, and pluggable `robot_programs/` (`base_logic.py`, `manual_logic.py`, `bitbang_logic.py`, `pid_logic.py`, `map_track_logic.py`, `optimized_run_logic.py`, `pure_pursuit_logic.py`), plus `image_conversion/map_from_img.py`.
- **Strengths:**
  - **Realistic DC motor dynamics (`motor.py`):** models battery resistance, `kv`, `kt`, gear ratio, inertia, normal force/brushless suction, time constant `τ`, and exponential velocity response `v(t) = v_inf · (1 - e^{-t/τ})`.
  - **16-sensor array + 4 side markers (`robot.py`):** supports dense front bar + left/right lap/curvature markers, encoder pulses (`ENCODER_PPR`), and hooks for odometry/IMU standard deviation.
  - **Multi-strategy brain interface (`RobotLogic`):** compares bang-bang, PID, curvature-mapping + curvature-adaptive speed (`OptimizedRunLogic`), and `PurePursuitLogic`.
- **Weaknesses & Missing Features:**
  - Configuration requires editing Python files and uncommenting `SELECTED_LOGIC` / `map_selected` in `simulator.py`.
  - Still pixel-based sensing on PNG files (`LINE_COLOR_THRESHOLD = 150`) with `cm_per_pixel` scaling.
  - Curvature optimization requires an offline pre-run saving text files and running `draw_mapped_file.py` externally.
  - Zero in-app UI controls, live PID sliders, real-time graphs, interactive track drawing, or mobile support.

---

## 2. Reference Websites (`https://roboticsprojecthub.com/...`)

### 2.1 `maze-solver-simulator/`
- **Observed Behavior:** 12×12 grid (144 cells), start bottom-left, center goal. Modes (`Explore, then speed-run`, `Speed-run only`), speed presets (`Slow`, `Normal`, `Fast`), controls (`Start`, `Pause`, `Step`, `Reset`, `New maze`, `Full screen`) with keyboard shortcuts (`Space`, `N`, `R`, `M`, `F`). Phase 1 explores depth-first with left-hand rule; Phase 2 runs flood-fill from goal and executes shortest path. Displays 6 stats (`Phase`, `Explored`, `Exploration`, `Shortest path`, `Saved`, `Maze` ID) and legend.
- **Limitations to Improve On:** Perfect teleporting cell-by-cell motion, perfect noiseless sensors, precomputed stats shown before exploration finishes, no multi-attempt progression, no algorithm comparison dropdown, no flood-fill distance overlay toggle, and narrow stat cards wrap awkwardly.

### 2.2 `line-maze-simulator/`
- **Observed Behavior:** 7×7 grid rendered as thick rounded black tape with `S` start and `F` finish, 8-sensor bar lighting up over tape, live `Route memory` strip recording `L/S/R/B`, live `Simplifying` animation folding 3-symbol windows around `B` tokens, then `Speed-run` along simplified path.
- **Limitations to Improve On:** Fixed 7×7 grid only, single explore+speed-run pass rather than configurable multi-attempt learning (`1..10` attempts) with attempt comparison table/chart, no custom maze editor, no straight-vs-corner speed variation profile.

### 2.3 `line-follower-simulator/`
- **Observed Behavior:** 800×500 canvas with 3 presets + custom mouse-drawn track (`Draw track`, `Clear track`), `Start/Pause/Step/Reset`, sliders (`Speed`, `Sensor count 3–9`, `Sensor spacing`, `Zoom`, `P`, `I`, `D`), 5 metric cards (`Elapsed`, `Distance`, `Line error`, `Steering`, `Track contact`).
- **Limitations to Improve On:** No motor lag/physics limits (doesn't realistically overshoot/spin out at excessive speeds), no vector spline editor (sharp 90°, gaps, dotted lines, intersections, start/finish gate), no lap timer/best lap ghost/heat trail, no live rolling charts, no auto-tune, no sandboxed custom user code mode, and blocking native `confirm()` dialogs.

---

## 3. Improvements in `robot-labs`

1. **Pure Deterministic `packages/core` (Zero DOM):** 240 Hz fixed-timestep physics, seeded PRNG (`mulberry32`), first-order DC motor time-constant + torque/inertia + high-speed lateral slip, shared across both apps and unit-tested in Vitest.
2. **Resolution-Independent Vector Track + Image Import:** Analytic polyline/spline distance-field evaluation (width, intersections, 90° corners, gaps, dotted lines, finish line) plus client-side PNG/bitmap-to-distance-field importer.
3. **Interactive Visual Editors & Tuners:** Drag sensors directly on the robot diagram, draw/edit spline/grid tracks & line mazes, live PID + Adaptive Speed tuning with Ziegler-Nichols/coordinate auto-tune, and sandboxed Web Worker `control(sensors, state)` JS code mode.
4. **True Multi-Attempt Line Maze & Continuous Grid Maze:** Configurable `1..10` attempts with LSRB path simplification table, straight/corner curvature speed variation, continuous-motion Micromouse with arc turns + sensor/odom noise + flood-fill number overlay + algorithm comparison (`Left-hand`, `DFS`, `Flood Fill`, `Live Flood Fill`, `A*`).
5. **God-Level Telemetry & UX:** Rolling P/I/D & speed charts, best-lap ghost, speed-colored heat trail, scrubbable run replay, JSON/URL sharing, CSV/JSON/PNG export, dark/light/color-blind themes, `?` shortcut modal, 3-step onboarding tour, optional Web Audio feedback, and mobile virtual joystick.
