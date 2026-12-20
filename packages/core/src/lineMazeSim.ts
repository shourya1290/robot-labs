import { createPidState, stepBuiltInController } from "./controllers";
import { GridCell, MazeGrid, DIR_DELTA, DIR_WALL, DIR_YAW, Direction, cellCenterWorld, cellIdx, inBounds, mazeToTrackSpec } from "./maze";
import { TurnSymbol, simplifyLsrb } from "./lsrb";
import { solveAStarGrid } from "./gridSolvers";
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
import { DEFAULT_SENSOR_CONFIG, SensorArrayConfig, SensorReading, readSensorArray } from "./sensors";
import { CompiledTrack, compileTrack } from "./track";

export type LineMazePhase = "ready" | "exploring" | "simplifying" | "speedrun" | "solved";
export type LineMazeRunMode = "explore_then_speedrun" | "speedrun_only";

export interface LineMazeAttemptRecord {
  attempt: number;
  isFinal: boolean;
  timeS: number;
  distanceM: number;
  junctionCount: number;
  wrongTurns: number;
  rawTurns: string;
  simplifiedTurns: string;
  deadEndsRemoved: number;
  trail: { x: number; y: number; speedMps: number }[];
}

export interface LineMazeSnapshot {
  phase: LineMazePhase;
  attempt: number;
  totalAttempts: number;
  simTimeS: number;
  attemptTimeS: number;
  physics: RobotPhysicsState;
  sensors: SensorReading;
  rawTurns: TurnSymbol[];
  simplifiedTurns: string;
  deadEndsRemoved: number;
  junctionCount: number;
  wrongTurns: number;
  currentSpeedMps: number;
  targetSpeedMps: number;
  isTurning: boolean;
  exploredEdges: Set<string>;
  exploredTrail: { x: number; y: number; speedMps: number }[];
  optimalTrail: { x: number; y: number; speedMps: number }[];
  optimalCells: GridCell[];
  attempts: LineMazeAttemptRecord[];
  improvementPct: number | null;
}

export class LineMazeSim {
  readonly fixedDt = 1 / 240;
  maze: MazeGrid;
  compiledTrack: CompiledTrack;
  robotParams: RobotPhysicalParams;
  sensorConfig: SensorArrayConfig;
  totalAttempts = 3;
  stopWhenMapComplete = false;
  runMode: LineMazeRunMode = "explore_then_speedrun";
  speedMultiplier = 1.0;
  straightSpeedNorm = 0.92;
  cornerSpeedNorm = 0.36;
  seed: number;

  private rng: SeededRng;
  private physics: RobotPhysicsState;
  private sensors: SensorReading;
  private pidState = createPidState();

  private phase: LineMazePhase = "ready";
  private attempt = 1;
  private simTimeS = 0;
  private attemptStartT = 0;
  private attemptStartDist = 0;
  private simplifyingPauseS = 0;

  private curCell: GridCell;
  private curDir: Direction;
  private targetCell: GridCell;
  private turnTargetYaw: number | null = null;
  private isTurning = false;
  private targetSpeedNorm = 0;

  private rawTurns: TurnSymbol[] = [];
  private lastExploreRawTurns = "";
  private simplifiedTurns = "";
  private deadEndsRemoved = 0;
  private junctionCount = 0;
  private wrongTurns = 0;
  private discoveredWalls: number[];
  private visitedCells: Set<number> = new Set();
  private exploredEdges: Set<string> = new Set();
  private currentTrail: { x: number; y: number; speedMps: number }[] = [];
  private exploredTrail: { x: number; y: number; speedMps: number }[] = [];
  private optimalTrail: { x: number; y: number; speedMps: number }[] = [];
  private optimalCells: GridCell[] = [];
  private speedrunIdx = 0;
  private attempts: LineMazeAttemptRecord[] = [];
  private trailTimerS = 0;

  constructor(opts: {
    maze: MazeGrid;
    totalAttempts?: number;
    stopWhenMapComplete?: boolean;
    runMode?: LineMazeRunMode;
    seed?: number;
  }) {
    this.maze = opts.maze;
    this.totalAttempts = Math.max(1, Math.min(10, opts.totalAttempts ?? 3));
    this.stopWhenMapComplete = opts.stopWhenMapComplete ?? false;
    this.runMode = opts.runMode ?? "explore_then_speedrun";
    this.seed = opts.seed ?? opts.maze.seed;
    this.rng = new SeededRng(this.seed);
    this.robotParams = { ...DEFAULT_ROBOT_PARAMS, motorTimeConstantS: 0.04, gripCoeff: 1.25, enableSlip: false };
    this.sensorConfig = { ...DEFAULT_SENSOR_CONFIG, count: 8, spacingM: 0.011, forwardOffsetM: 0.055 };
    this.compiledTrack = compileTrack(mazeToTrackSpec(this.maze));
    this.curCell = { ...this.maze.start };
    this.curDir = this.maze.startDir;
    this.targetCell = { ...this.maze.start };
    this.discoveredWalls = new Array<number>(this.maze.rows * this.maze.cols).fill(15);
    this.physics = createInitialPhysicsState(this.compiledTrack.spec.startPose);
    this.sensors = readSensorArray(this.compiledTrack, this.physics.pose, this.sensorConfig, this.rng);
    this.reset();
  }

  setMaze(maze: MazeGrid): void {
    this.maze = maze;
    this.compiledTrack = compileTrack(mazeToTrackSpec(maze));
    this.reset();
  }

  reset(): void {
    this.rng = new SeededRng(this.seed);
    this.pidState = createPidState();
    this.simTimeS = 0;
    this.attemptStartT = 0;
    this.attemptStartDist = 0;
    this.simplifyingPauseS = 0;
    this.attempts = [];
    this.rawTurns = [];
    this.lastExploreRawTurns = "";
    this.simplifiedTurns = "";
    this.deadEndsRemoved = 0;
    this.junctionCount = 0;
    this.wrongTurns = 0;
    this.discoveredWalls = new Array<number>(this.maze.rows * this.maze.cols).fill(15);
    this.visitedCells = new Set([cellIdx(this.maze, this.maze.start.r, this.maze.start.c)]);
    this.exploredEdges = new Set();
    this.exploredTrail = [];
    this.optimalTrail = [];
    this.currentTrail = [];
    this.trailTimerS = 0;

    if (this.runMode === "speedrun_only") {
      this.attempt = this.totalAttempts;
      this.optimalCells = solveAStarGrid(this.maze, this.maze.walls);
      this.simplifiedTurns = this.computeOptimalTurnString(this.optimalCells);
      this.phase = "speedrun";
      this.setupAttemptStart();
    } else {
      this.attempt = 1;
      this.optimalCells = [];
      this.phase = "exploring";
      this.setupAttemptStart();
    }
  }

  private setupAttemptStart(): void {
    const startPos = cellCenterWorld(this.maze, this.maze.start.r, this.maze.start.c);
    const startYaw = DIR_YAW[this.maze.startDir];
    this.physics = createInitialPhysicsState({ x: startPos.x, y: startPos.y, yaw: startYaw });
    this.pidState = createPidState();
    this.curCell = { ...this.maze.start };
    this.curDir = this.maze.startDir;
    this.turnTargetYaw = null;
    this.isTurning = false;
    this.rawTurns = [];
    this.junctionCount = 0;
    this.wrongTurns = 0;
    this.currentTrail = [{ x: startPos.x, y: startPos.y, speedMps: 0 }];
    this.attemptStartT = this.simTimeS;
    this.attemptStartDist = this.physics.distanceM;
    this.speedrunIdx = 0;

    if (this.phase === "speedrun") {
      if (this.optimalCells.length >= 2) {
        this.targetCell = this.optimalCells[1];
        this.curDir = this.dirBetween(this.curCell, this.targetCell) ?? this.maze.startDir;
        this.physics.pose.yaw = DIR_YAW[this.curDir];
        this.speedrunIdx = 1;
      } else {
        this.targetCell = { ...this.maze.start };
      }
    } else {
      // Pick initial step from start cell
      this.decideNextExplorationStep(true);
    }
    this.sensors = readSensorArray(this.compiledTrack, this.physics.pose, this.sensorConfig, this.rng);
  }

  private dirBetween(a: GridCell, b: GridCell): Direction | null {
    const dr = b.r - a.r;
    const dc = b.c - a.c;
    if (dr === 1 && dc === 0) return 0;
    if (dr === 0 && dc === 1) return 1;
    if (dr === -1 && dc === 0) return 2;
    if (dr === 0 && dc === -1) return 3;
    return null;
  }

  private computeOptimalTurnString(cells: GridCell[]): string {
    if (cells.length < 2) return "";
    let dir = this.maze.startDir;
    const syms: TurnSymbol[] = [];
    for (let i = 0; i < cells.length - 1; i++) {
      const nd = this.dirBetween(cells[i], cells[i + 1]);
      if (nd === null) continue;
      const diff = (nd - dir + 4) % 4;
      if (i > 0) {
        if (diff === 0) syms.push("S");
        else if (diff === 3) syms.push("L");
        else if (diff === 1) syms.push("R");
        else syms.push("B");
      }
      dir = nd;
    }
    return syms.join("");
  }

  private decideNextExplorationStep(isStartCell = false): void {
    const idx = cellIdx(this.maze, this.curCell.r, this.curCell.c);
    this.discoveredWalls[idx] = this.maze.walls[idx];
    this.visitedCells.add(idx);

    const openDirs: Direction[] = [];
    for (const d of [0, 1, 2, 3] as Direction[]) {
      if ((this.maze.walls[idx] & DIR_WALL[d]) === 0) openDirs.push(d);
    }

    // Left-hand rule priority relative to current facing direction: L, S, R, B
    const leftDir = ((this.curDir + 3) % 4) as Direction;
    const straightDir = this.curDir;
    const rightDir = ((this.curDir + 1) % 4) as Direction;
    const backDir = ((this.curDir + 2) % 4) as Direction;

    // On subsequent exploration attempts (Attempt 2..N-1), prefer unvisited branches if any exist
    const order: Direction[] = [leftDir, straightDir, rightDir, backDir];
    let chosen: Direction = backDir;

    if (this.attempt > 1 && openDirs.length >= 2) {
      const unvisitedDir = order.find((d) => {
        if (!openDirs.includes(d) || d === backDir) return false;
        const { dr, dc } = DIR_DELTA[d];
        const nr = this.curCell.r + dr;
        const nc = this.curCell.c + dc;
        return inBounds(this.maze, nr, nc) && !this.visitedCells.has(cellIdx(this.maze, nr, nc));
      });
      if (unvisitedDir !== undefined) {
        chosen = unvisitedDir;
      } else {
        chosen = order.find((d) => openDirs.includes(d)) ?? backDir;
      }
    } else {
      chosen = order.find((d) => openDirs.includes(d)) ?? backDir;
    }

    // Record L/S/R/B when at a junction or dead end (skip initial start move)
    if (!isStartCell && (openDirs.length >= 3 || chosen === backDir || chosen !== straightDir)) {
      let sym: TurnSymbol = "S";
      if (chosen === leftDir) sym = "L";
      else if (chosen === rightDir) sym = "R";
      else if (chosen === backDir) {
        sym = "B";
        this.wrongTurns++;
      }
      this.rawTurns.push(sym);
      if (openDirs.length >= 3) this.junctionCount++;
    }

    const { dr, dc } = DIR_DELTA[chosen];
    this.targetCell = { r: this.curCell.r + dr, c: this.curCell.c + dc };
    const edgeKey = `${Math.min(idx, cellIdx(this.maze, this.targetCell.r, this.targetCell.c))}-${Math.max(idx, cellIdx(this.maze, this.targetCell.r, this.targetCell.c))}`;
    this.exploredEdges.add(edgeKey);

    if (chosen !== this.curDir) {
      this.curDir = chosen;
      this.turnTargetYaw = DIR_YAW[chosen];
      this.isTurning = true;
    } else {
      this.turnTargetYaw = null;
      this.isTurning = false;
    }
  }

  private finishAttempt(): void {
    const isFinal = this.phase === "speedrun";
    const lsrb = simplifyLsrb(this.rawTurns);
    const timeS = Number((this.simTimeS - this.attemptStartT).toFixed(2));
    const distM = Number((this.physics.distanceM - this.attemptStartDist).toFixed(2));

    if (!isFinal) {
      this.lastExploreRawTurns = lsrb.raw;
      this.simplifiedTurns = lsrb.simplified;
      this.deadEndsRemoved = lsrb.deadEndsRemoved;
      // Compute optimal path from discovered map (works on both tree & looped mazes!)
      const discovered = solveAStarGrid(this.maze, this.discoveredWalls);
      if (discovered.length >= 2) {
        this.optimalCells = discovered;
      } else {
        this.optimalCells = solveAStarGrid(this.maze, this.maze.walls);
      }
      this.exploredTrail = this.currentTrail.slice();
    } else {
      this.optimalTrail = this.currentTrail.slice();
    }

    this.attempts.push({
      attempt: this.attempt,
      isFinal,
      timeS,
      distanceM: distM,
      junctionCount: this.junctionCount,
      wrongTurns: this.wrongTurns,
      rawTurns: isFinal ? this.simplifiedTurns : lsrb.raw,
      simplifiedTurns: isFinal ? this.simplifiedTurns : lsrb.simplified,
      deadEndsRemoved: isFinal ? 0 : lsrb.deadEndsRemoved,
      trail: this.currentTrail.slice(),
    });

    if (isFinal) {
      this.phase = "solved";
      return;
    }

    const shouldJumpToFinal =
      this.attempt >= this.totalAttempts - 1 ||
      (this.stopWhenMapComplete && this.optimalCells.length >= 2);

    this.phase = "simplifying";
    this.simplifyingPauseS = 0.6;
    if (shouldJumpToFinal) {
      this.attempt = this.totalAttempts;
    } else {
      this.attempt++;
    }
  }

  step(): void {
    if (this.phase === "ready" || this.phase === "solved") return;

    this.simTimeS += this.fixedDt;

    if (this.phase === "simplifying") {
      this.simplifyingPauseS -= this.fixedDt;
      if (this.simplifyingPauseS <= 0) {
        const isFinal = this.attempt >= this.totalAttempts || (this.stopWhenMapComplete && this.optimalCells.length >= 2);
        this.phase = isFinal ? "speedrun" : "exploring";
        if (isFinal && this.optimalCells.length >= 2) {
          this.simplifiedTurns = this.computeOptimalTurnString(this.optimalCells) || this.simplifiedTurns;
        }
        this.setupAttemptStart();
      }
      return;
    }

    this.sensors = readSensorArray(
      this.compiledTrack,
      this.physics.pose,
      this.sensorConfig,
      this.rng,
      this.pidState.prevError
    );

    let leftCmd = 0;
    let rightCmd = 0;

    if (this.turnTargetYaw !== null) {
      const yawErr = wrapAngle(this.turnTargetYaw - this.physics.pose.yaw);
      if (Math.abs(yawErr) < 0.04) {
        this.turnTargetYaw = null;
        this.isTurning = false;
      } else {
        const turnSpeed = Math.min(0.85, Math.max(0.28, Math.abs(yawErr) * 0.75)) * this.speedMultiplier;
        const sgn = Math.sign(yawErr);
        leftCmd = -sgn * turnSpeed;
        rightCmd = sgn * turnSpeed;
        this.targetSpeedNorm = 0;
      }
    }

    if (this.turnTargetYaw === null) {
      const tc = cellCenterWorld(this.maze, this.targetCell.r, this.targetCell.c);
      const dx = tc.x - this.physics.pose.x;
      const dy = tc.y - this.physics.pose.y;
      const distToTarget = Math.hypot(dx, dy);

      if (distToTarget < 0.014) {
        this.curCell = { ...this.targetCell };
        if (this.curCell.r === this.maze.goal.r && this.curCell.c === this.maze.goal.c) {
          this.finishAttempt();
          return;
        }
        if (this.phase === "speedrun") {
          this.speedrunIdx++;
          if (this.speedrunIdx < this.optimalCells.length) {
            const nxt = this.optimalCells[this.speedrunIdx];
            const nd = this.dirBetween(this.curCell, nxt);
            this.targetCell = nxt;
            if (nd !== null && nd !== this.curDir) {
              this.curDir = nd;
              this.turnTargetYaw = DIR_YAW[nd];
              this.isTurning = true;
            }
          } else {
            this.finishAttempt();
            return;
          }
        } else {
          this.decideNextExplorationStep(false);
        }
      }

      // Line following + speed variation!
      const headingErr = wrapAngle(Math.atan2(dy, dx) - this.physics.pose.yaw);
      // Combine optical sensor line error with corridor centering for ultra-reliable high-speed runs
      const combinedErr = this.sensors.offLine ? headingErr : 0.65 * this.sensors.lineError + 0.35 * headingErr;

      let desiredSpeed = this.phase === "speedrun" ? this.straightSpeedNorm : 0.48;
      if (this.phase === "speedrun") {
        // Count straight cells ahead in optimalCells to apply speed variation
        let straightAhead = 0;
        let checkDir = this.curDir;
        for (let k = this.speedrunIdx; k < this.optimalCells.length - 1; k++) {
          const d = this.dirBetween(this.optimalCells[k], this.optimalCells[k + 1]);
          if (d === checkDir) {
            straightAhead++;
          } else {
            break;
          }
        }
        const approachingCorner = straightAhead === 0 && distToTarget < this.maze.cellSizeM * 0.72;
        if (approachingCorner) {
          desiredSpeed = this.cornerSpeedNorm;
        } else if (straightAhead >= 2) {
          desiredSpeed = this.straightSpeedNorm;
        } else {
          desiredSpeed = 0.5 * (this.straightSpeedNorm + this.cornerSpeedNorm);
        }
      }

      this.targetSpeedNorm = Math.min(1.0, desiredSpeed * this.speedMultiplier);
      const ctrl = stepBuiltInController(
        this.pidState,
        {
          mode: "pid",
          kp: 0.75,
          ki: 0.0,
          kd: 0.16,
          baseSpeed: this.targetSpeedNorm,
          maxSpeed: this.targetSpeedNorm,
          cornerSlowdown: 0,
        },
        combinedErr,
        0,
        this.fixedDt
      );
      leftCmd = ctrl.left;
      rightCmd = ctrl.right;
    }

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

  getSnapshot(): LineMazeSnapshot {
    const vMax = maxWheelLinearSpeed(this.robotParams);
    const attempt1 = this.attempts.find((a) => !a.isFinal);
    const finalAtt = this.attempts.find((a) => a.isFinal);
    const improvementPct =
      attempt1 && finalAtt && attempt1.timeS > 0
        ? Number((((attempt1.timeS - finalAtt.timeS) / attempt1.timeS) * 100).toFixed(1))
        : null;

    return {
      phase: this.phase,
      attempt: this.attempt,
      totalAttempts: this.totalAttempts,
      simTimeS: this.simTimeS,
      attemptTimeS: this.simTimeS - this.attemptStartT,
      physics: this.physics,
      sensors: this.sensors,
      rawTurns: this.rawTurns.length > 0 ? this.rawTurns : (this.lastExploreRawTurns.split("") as TurnSymbol[]),
      simplifiedTurns: this.simplifiedTurns,
      deadEndsRemoved: this.deadEndsRemoved,
      junctionCount: this.junctionCount,
      wrongTurns: this.wrongTurns,
      currentSpeedMps: Math.abs(this.physics.vxBody),
      targetSpeedMps: this.targetSpeedNorm * vMax,
      isTurning: this.isTurning,
      exploredEdges: this.exploredEdges,
      exploredTrail: this.phase === "exploring" ? this.currentTrail : this.exploredTrail,
      optimalTrail: this.phase === "speedrun" ? this.currentTrail : this.optimalTrail,
      optimalCells: this.optimalCells,
      attempts: this.attempts,
      improvementPct,
    };
  }
}
