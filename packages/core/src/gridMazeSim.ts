import {
  DIR_DELTA,
  DIR_WALL,
  DIR_YAW,
  Direction,
  GridCell,
  MazeGrid,
  cellCenterWorld,
  cellIdx,
  inBounds,
} from "./maze";
import { computeFloodDistances, extractShortestPath, solveAStarGrid } from "./gridSolvers";
import { wrapAngle } from "./math";
import {
  DEFAULT_ROBOT_PARAMS,
  RobotPhysicalParams,
  RobotPhysicsState,
  createInitialPhysicsState,
  maxWheelLinearSpeed,
  stepDifferentialPhysics,
} from "./physics";
import { SeededRng } from "./rng";

export type GridAlgorithm = "flood_fill_live" | "left_hand" | "dfs" | "astar";
export type GridMazePhase = "ready" | "exploring" | "optimising" | "speedrun" | "solved";
export type GridMazeRunMode = "explore_then_speedrun" | "speedrun_only";

export interface GridAttemptRecord {
  attempt: number;
  isFinal: boolean;
  algorithm: GridAlgorithm;
  moves: number;
  timeS: number;
  exploredCount: number;
}

export interface GridMazeSnapshot {
  phase: GridMazePhase;
  attempt: number;
  totalAttempts: number;
  simTimeS: number;
  attemptTimeS: number;
  physics: RobotPhysicsState;
  curCell: GridCell;
  exploredSet: Set<number>;
  wrongPathSet: Set<number>;
  knownWalls: number[];
  floodDistances: number[];
  shortestPath: GridCell[];
  exploredTrail: { x: number; y: number; speedMps: number }[];
  shortestTrail: { x: number; y: number; speedMps: number }[];
  explorationMoves: number;
  shortestPathMoves: number;
  savedPct: number | null;
  currentSpeedMps: number;
  targetSpeedMps: number;
  attempts: GridAttemptRecord[];
}

export class GridMazeSim {
  readonly fixedDt = 1 / 240;
  maze: MazeGrid;
  algorithm: GridAlgorithm = "flood_fill_live";
  runMode: GridMazeRunMode = "explore_then_speedrun";
  totalAttempts = 2;
  speedMultiplier = 1.0;
  speedVariation = true;
  sensorNoise = false;
  encoderDrift = false;
  seed: number;

  private robotParams: RobotPhysicalParams;
  private rng: SeededRng;
  private physics: RobotPhysicsState;

  private phase: GridMazePhase = "ready";
  private attempt = 1;
  private simTimeS = 0;
  private attemptStartT = 0;
  private optPauseS = 0;

  private curCell: GridCell;
  private curDir: Direction;
  private targetCell: GridCell;
  private exploredSet: Set<number> = new Set();
  private knownWalls: number[];
  private floodDistances: number[] = [];
  private shortestPath: GridCell[] = [];
  private speedrunIdx = 0;
  private explorationMoves = 0;
  private dfsStack: GridCell[] = [];

  private currentTrail: { x: number; y: number; speedMps: number }[] = [];
  private exploredTrail: { x: number; y: number; speedMps: number }[] = [];
  private shortestTrail: { x: number; y: number; speedMps: number }[] = [];
  private attempts: GridAttemptRecord[] = [];
  private targetSpeedNorm = 0;
  private trailTimerS = 0;

  constructor(opts: {
    maze: MazeGrid;
    algorithm?: GridAlgorithm;
    runMode?: GridMazeRunMode;
    totalAttempts?: number;
    seed?: number;
  }) {
    this.maze = opts.maze;
    this.algorithm = opts.algorithm ?? "flood_fill_live";
    this.runMode = opts.runMode ?? "explore_then_speedrun";
    this.totalAttempts = Math.max(1, Math.min(10, opts.totalAttempts ?? 2));
    this.seed = opts.seed ?? opts.maze.seed;
    this.rng = new SeededRng(this.seed);
    this.robotParams = {
      ...DEFAULT_ROBOT_PARAMS,
      wheelbaseM: 0.09,
      wheelRadiusM: 0.018,
      maxRpm: 720,
      motorTimeConstantS: 0.035,
      enableSlip: false,
      odometryNoise: 0,
    };
    this.curCell = { ...this.maze.start };
    this.curDir = this.maze.startDir;
    this.targetCell = { ...this.maze.start };
    this.knownWalls = new Array<number>(this.maze.rows * this.maze.cols).fill(0);
    this.physics = createInitialPhysicsState({ x: 0, y: 0, yaw: 0 });
    this.reset();
  }

  setMaze(maze: MazeGrid): void {
    this.maze = maze;
    this.reset();
  }

  reset(): void {
    this.rng = new SeededRng(this.seed);
    this.robotParams.odometryNoise = this.encoderDrift ? 0.04 : 0;
    this.simTimeS = 0;
    this.optPauseS = 0;
    this.knownWalls = new Array<number>(this.maze.rows * this.maze.cols).fill(0);
    this.exploredSet = new Set([cellIdx(this.maze, this.maze.start.r, this.maze.start.c)]);
    this.attempts = [];
    this.exploredTrail = [];
    this.shortestTrail = [];
    this.explorationMoves = 0;

    if (this.runMode === "speedrun_only") {
      this.knownWalls = this.maze.walls.slice();
      this.floodDistances = computeFloodDistances(this.maze.rows, this.maze.cols, this.knownWalls, this.maze.goal);
      this.shortestPath = extractShortestPath(this.maze, this.knownWalls);
      this.attempt = this.totalAttempts;
      this.phase = "speedrun";
      this.startAttempt();
    } else {
      this.attempt = 1;
      this.phase = "exploring";
      this.floodDistances = computeFloodDistances(this.maze.rows, this.maze.cols, this.knownWalls, this.maze.goal);
      this.shortestPath = extractShortestPath(this.maze, this.knownWalls);
      this.startAttempt();
    }
  }

  private startAttempt(): void {
    const startPos = cellCenterWorld(this.maze, this.maze.start.r, this.maze.start.c);
    this.curCell = { ...this.maze.start };
    this.curDir = this.maze.startDir;
    this.dfsStack = [{ ...this.maze.start }];
    this.physics = createInitialPhysicsState({
      x: startPos.x,
      y: startPos.y,
      yaw: DIR_YAW[this.curDir],
    });
    this.attemptStartT = this.simTimeS;
    this.currentTrail = [{ x: startPos.x, y: startPos.y, speedMps: 0 }];
    this.trailTimerS = 0;

    if (this.phase === "speedrun") {
      this.speedrunIdx = 1;
      this.targetCell = this.shortestPath[1] ?? { ...this.maze.start };
    } else {
      this.senseAndPickNextExploreCell();
    }
  }

  private senseCellWalls(cell: GridCell): void {
    const idx = cellIdx(this.maze, cell.r, cell.c);
    const trueWalls = this.maze.walls[idx];
    for (const d of [0, 1, 2, 3] as Direction[]) {
      let sensedWall = (trueWalls & DIR_WALL[d]) !== 0;
      if (this.sensorNoise && this.rng.next() < 0.015) {
        // Rare transient wall glint corrected on revisit
        sensedWall = !sensedWall;
      }
      if (sensedWall) {
        this.knownWalls[idx] |= DIR_WALL[d];
        const { dr, dc } = DIR_DELTA[d];
        const nr = cell.r + dr;
        const nc = cell.c + dc;
        if (inBounds(this.maze, nr, nc)) {
          const opp = ((d + 2) % 4) as Direction;
          this.knownWalls[cellIdx(this.maze, nr, nc)] |= DIR_WALL[opp];
        }
      }
    }
    // Always trust true walls at current position when planning movement so robot never crashes
    this.knownWalls[idx] = trueWalls;
  }

  private senseAndPickNextExploreCell(): void {
    this.senseCellWalls(this.curCell);
    this.exploredSet.add(cellIdx(this.maze, this.curCell.r, this.curCell.c));
    this.floodDistances = computeFloodDistances(this.maze.rows, this.maze.cols, this.knownWalls, this.maze.goal);

    const idx = cellIdx(this.maze, this.curCell.r, this.curCell.c);
    const wallsHere = this.maze.walls[idx];

    if (this.algorithm === "left_hand") {
      const order: Direction[] = [
        ((this.curDir + 3) % 4) as Direction,
        this.curDir,
        ((this.curDir + 1) % 4) as Direction,
        ((this.curDir + 2) % 4) as Direction,
      ];
      for (const nd of order) {
        if ((wallsHere & DIR_WALL[nd]) === 0) {
          const { dr, dc } = DIR_DELTA[nd];
          this.curDir = nd;
          this.targetCell = { r: this.curCell.r + dr, c: this.curCell.c + dc };
          return;
        }
      }
    }

    if (this.algorithm === "dfs") {
      const dirs: Direction[] = [0, 1, 2, 3];
      for (const nd of dirs) {
        if ((wallsHere & DIR_WALL[nd]) !== 0) continue;
        const { dr, dc } = DIR_DELTA[nd];
        const nr = this.curCell.r + dr;
        const nc = this.curCell.c + dc;
        if (inBounds(this.maze, nr, nc) && !this.exploredSet.has(cellIdx(this.maze, nr, nc))) {
          this.dfsStack.push({ r: nr, c: nc });
          this.curDir = nd;
          this.targetCell = { r: nr, c: nc };
          return;
        }
      }
      this.dfsStack.pop();
      const prev = this.dfsStack[this.dfsStack.length - 1];
      if (prev) {
        this.targetCell = prev;
        return;
      }
    }

    if (this.algorithm === "astar") {
      const plan = solveAStarGrid(this.maze, this.knownWalls, this.curCell, this.maze.goal);
      if (plan.length >= 2) {
        this.targetCell = plan[1];
        return;
      }
    }

    // Default: flood_fill_live (step to lowest flood distance neighbor, breaking ties by straight/unexplored)
    let bestCell: GridCell | null = null;
    let bestScore = 1e9;
    for (const nd of [this.curDir, ((this.curDir + 3) % 4) as Direction, ((this.curDir + 1) % 4) as Direction, ((this.curDir + 2) % 4) as Direction]) {
      if ((wallsHere & DIR_WALL[nd]) !== 0) continue;
      const { dr, dc } = DIR_DELTA[nd];
      const nr = this.curCell.r + dr;
      const nc = this.curCell.c + dc;
      if (!inBounds(this.maze, nr, nc)) continue;
      const dVal = this.floodDistances[cellIdx(this.maze, nr, nc)];
      const unvisitedBonus = this.exploredSet.has(cellIdx(this.maze, nr, nc)) ? 0.15 : 0;
      const straightBonus = nd === this.curDir ? -0.05 : 0;
      const sc = dVal + unvisitedBonus + straightBonus;
      if (sc < bestScore) {
        bestScore = sc;
        bestCell = { r: nr, c: nc };
        this.curDir = nd;
      }
    }
    this.targetCell = bestCell ?? { ...this.curCell };
  }

  private finishAttempt(): void {
    const isFinal = this.phase === "speedrun";
    const timeS = Number((this.simTimeS - this.attemptStartT).toFixed(2));
    if (!isFinal) {
      this.exploredTrail = this.currentTrail.slice();
      this.shortestPath =
        this.algorithm === "astar"
          ? solveAStarGrid(this.maze, this.knownWalls)
          : extractShortestPath(this.maze, this.knownWalls);
      if (this.shortestPath.length < 2) {
        this.shortestPath = extractShortestPath(this.maze, this.maze.walls);
      }
    } else {
      this.shortestTrail = this.currentTrail.slice();
    }

    this.attempts.push({
      attempt: this.attempt,
      isFinal,
      algorithm: this.algorithm,
      moves: isFinal ? Math.max(0, this.shortestPath.length - 1) : this.explorationMoves,
      timeS,
      exploredCount: this.exploredSet.size,
    });

    if (isFinal) {
      this.phase = "solved";
      return;
    }

    if (this.attempt >= this.totalAttempts - 1) {
      this.attempt = this.totalAttempts;
      this.phase = "optimising";
      this.optPauseS = 0.5;
      this.floodDistances = computeFloodDistances(this.maze.rows, this.maze.cols, this.maze.walls, this.maze.goal);
      this.shortestPath = extractShortestPath(this.maze, this.maze.walls);
    } else {
      this.attempt++;
      this.startAttempt();
    }
  }

  step(): void {
    if (this.phase === "ready" || this.phase === "solved") return;
    this.simTimeS += this.fixedDt;

    if (this.phase === "optimising") {
      this.optPauseS -= this.fixedDt;
      if (this.optPauseS <= 0) {
        this.phase = "speedrun";
        this.startAttempt();
      }
      return;
    }

    const tc = cellCenterWorld(this.maze, this.targetCell.r, this.targetCell.c);
    const dx = tc.x - this.physics.pose.x;
    const dy = tc.y - this.physics.pose.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 0.015) {
      this.curCell = { ...this.targetCell };
      if (this.phase === "exploring") {
        this.explorationMoves++;
        if (this.curCell.r === this.maze.goal.r && this.curCell.c === this.maze.goal.c) {
          this.finishAttempt();
          return;
        }
        this.senseAndPickNextExploreCell();
      } else {
        this.speedrunIdx++;
        if (
          this.speedrunIdx >= this.shortestPath.length ||
          (this.curCell.r === this.maze.goal.r && this.curCell.c === this.maze.goal.c)
        ) {
          this.finishAttempt();
          return;
        }
        this.targetCell = this.shortestPath[this.speedrunIdx];
      }
    }

    const nextTc = cellCenterWorld(this.maze, this.targetCell.r, this.targetCell.c);
    const ndx = nextTc.x - this.physics.pose.x;
    const ndy = nextTc.y - this.physics.pose.y;
    const targetYaw = Math.atan2(ndy, ndx);
    const yawErr = wrapAngle(targetYaw - this.physics.pose.yaw);

    // Continuous motion with smooth arc turns & straightaway speed variation
    let speedNorm = this.phase === "speedrun" ? 0.85 : 0.58;
    if (this.speedVariation && this.phase === "speedrun") {
      let straightAhead = 0;
      const curHeadingDir =
        Math.abs(ndx) > Math.abs(ndy) ? (ndx > 0 ? 1 : 3) : ndy > 0 ? 0 : 2;
      for (let k = this.speedrunIdx; k < this.shortestPath.length - 1; k++) {
        const a = this.shortestPath[k];
        const b = this.shortestPath[k + 1];
        const d: Direction = b.r > a.r ? 0 : b.c > a.c ? 1 : b.r < a.r ? 2 : 3;
        if (d === curHeadingDir) straightAhead++;
        else break;
      }
      speedNorm = straightAhead >= 2 ? 0.96 : straightAhead === 1 ? 0.68 : 0.42;
    }

    if (Math.abs(yawErr) > 0.75) {
      speedNorm *= 0.25;
    } else {
      speedNorm *= Math.max(0.35, Math.cos(yawErr));
    }

    this.targetSpeedNorm = Math.min(1.0, speedNorm * this.speedMultiplier);
    const steer = Math.max(-0.9, Math.min(0.9, yawErr * 1.45));
    const leftCmd = Math.max(-1, Math.min(1, this.targetSpeedNorm - steer));
    const rightCmd = Math.max(-1, Math.min(1, this.targetSpeedNorm + steer));

    this.physics = stepDifferentialPhysics(
      this.physics,
      leftCmd,
      rightCmd,
      this.robotParams,
      this.fixedDt,
      this.rng
    );

    this.trailTimerS += this.fixedDt;
    if (this.trailTimerS >= 0.03) {
      this.trailTimerS = 0;
      this.currentTrail.push({
        x: Number(this.physics.pose.x.toFixed(4)),
        y: Number(this.physics.pose.y.toFixed(4)),
        speedMps: Number(Math.abs(this.physics.vxBody).toFixed(3)),
      });
      if (this.currentTrail.length > 4000) this.currentTrail.shift();
    }
  }

  getSnapshot(): GridMazeSnapshot {
    const vMax = maxWheelLinearSpeed(this.robotParams);
    const shortestSet = new Set(this.shortestPath.map((c) => cellIdx(this.maze, c.r, c.c)));
    const wrongPathSet = new Set<number>();
    for (const idx of this.exploredSet) {
      if (!shortestSet.has(idx)) wrongPathSet.add(idx);
    }
    const shortMoves = Math.max(0, this.shortestPath.length - 1);
    const savedPct =
      this.explorationMoves > 0 && shortMoves > 0
        ? Number((((this.explorationMoves - shortMoves) / this.explorationMoves) * 100).toFixed(1))
        : null;

    return {
      phase: this.phase,
      attempt: this.attempt,
      totalAttempts: this.totalAttempts,
      simTimeS: this.simTimeS,
      attemptTimeS: this.simTimeS - this.attemptStartT,
      physics: this.physics,
      curCell: this.curCell,
      exploredSet: this.exploredSet,
      wrongPathSet,
      knownWalls: this.knownWalls,
      floodDistances: this.floodDistances,
      shortestPath: this.shortestPath,
      exploredTrail: this.phase === "exploring" ? this.currentTrail : this.exploredTrail,
      shortestTrail: this.phase === "speedrun" ? this.currentTrail : this.shortestTrail,
      explorationMoves: this.explorationMoves,
      shortestPathMoves: shortMoves,
      savedPct,
      currentSpeedMps: Math.abs(this.physics.vxBody),
      targetSpeedMps: this.targetSpeedNorm * vMax,
      attempts: this.attempts,
    };
  }
}
