# Algorithms Explained

## 1. Weighted Centroid & PID Line Following
Each IR reflectance sensor returns `0` (white floor) to `1` (dark line). Multiplying each sensor's normalized reading by its lateral offset `y_i` and dividing by total activation gives a smooth continuous line error `e ∈ [-1, +1]`.
- **P (Proportional):** Steers immediately in proportion to `e`.
- **I (Integral):** Accumulates small persistent errors to eliminate steady-state drift.
- **D (Derivative):** Reacts to the rate of change `de/dt`, acting like a shock absorber when entering sharp corners.
- **Adaptive Speed PID:** Scales forward speed down as `|e|` or track curvature rises, then opens full throttle down straights.

## 2. LSRB Maze Simplification (Line Maze)
During exploration attempts, the robot follows the **Left-Hand Rule** (`L` > `S` > `R` > `B`) and logs every junction decision:
- `L`: turned left, `S`: went straight, `R`: turned right, `B`: hit a dead end and made a 180° U-turn.
Whenever a `B` appears between two decisions `X B Y`, the detour cancels algebraically by summing turn angles modulo 360° (e.g., `LBL → S`, `LBS → R`, `LBR → B`, `SBL → R`, `SBS → B`, `RBL → B`) until zero `B` turns remain. On the **Final Attempt**, the robot executes only the simplified optimal string and boosts speed down multi-cell straightaways while braking ahead of corners.

## 3. Flood Fill & A* (Micromouse Grid Maze)
Flood Fill assigns distance `0` to the goal cell and ripples `1, 2, 3, ...` outward through open passages via Breadth-First Search. In **Live Flood Fill**, the robot starts knowing no internal walls, discovers walls at each cell it enters, recomputes flood distances on the fly, and always steps to the lowest-cost neighbor. Once explored, the Final Speed-Run traces the guaranteed shortest path with multi-cell straightaway acceleration.
