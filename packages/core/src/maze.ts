import { SeededRng } from "./rng";
import { TrackSegment, TrackSpec } from "./track";

// Bitmask for cell walls
export const WALL_N = 1;
export const WALL_E = 2;
export const WALL_S = 4;
export const WALL_W = 8;

export type Direction = 0 | 1 | 2 | 3; // 0=N(+y), 1=E(+x), 2=S(-y), 3=W(-x)

export const DIR_WALL: Record<Direction, number> = {
  0: WALL_N,
  1: WALL_E,
  2: WALL_S,
  3: WALL_W,
};

export const DIR_OPP: Record<Direction, Direction> = {
  0: 2,
  1: 3,
  2: 0,
  3: 1,
};

export const DIR_DELTA: Record<Direction, { dr: number; dc: number }> = {
  0: { dr: 1, dc: 0 }, // N (+row = +y)
  1: { dr: 0, dc: 1 }, // E (+col = +x)
  2: { dr: -1, dc: 0 }, // S (-row = -y)
  3: { dr: 0, dc: -1 }, // W (-col = -x)
};

export const DIR_YAW: Record<Direction, number> = {
  0: Math.PI / 2,
  1: 0,
  2: -Math.PI / 2,
  3: Math.PI,
};

export interface GridCell {
  r: number;
  c: number;
}

export interface MazeGrid {
  id: string;
  name: string;
  rows: number;
  cols: number;
  cellSizeM: number;
  /** Row-major array [r * cols + c] of wall bitmasks (WALL_N|WALL_E|WALL_S|WALL_W). */
  walls: number[];
  start: GridCell;
  startDir: Direction;
  goal: GridCell;
  seed: number;
}

export function cellIdx(maze: Pick<MazeGrid, "cols">, r: number, c: number): number {
  return r * maze.cols + c;
}

export function inBounds(maze: Pick<MazeGrid, "rows" | "cols">, r: number, c: number): boolean {
  return r >= 0 && r < maze.rows && c >= 0 && c < maze.cols;
}

export function hasWall(maze: MazeGrid, r: number, c: number, dir: Direction): boolean {
  if (!inBounds(maze, r, c)) return true;
  return (maze.walls[cellIdx(maze, r, c)] & DIR_WALL[dir]) !== 0;
}

export function togglePassage(walls: number[], rows: number, cols: number, r: number, c: number, dir: Direction, open: boolean): void {
  const { dr, dc } = DIR_DELTA[dir];
  const nr = r + dr;
  const nc = c + dc;
  if (r < 0 || r >= rows || c < 0 || c >= cols || nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
    return;
  }
  const idx = r * cols + c;
  const nIdx = nr * cols + nc;
  if (open) {
    walls[idx] &= ~DIR_WALL[dir];
    walls[nIdx] &= ~DIR_WALL[DIR_OPP[dir]];
  } else {
    walls[idx] |= DIR_WALL[dir];
    walls[nIdx] |= DIR_WALL[DIR_OPP[dir]];
  }
}

export function generateMaze(opts: {
  id?: string;
  name?: string;
  rows: number;
  cols: number;
  cellSizeM: number;
  seed: number;
  centerGoal?: boolean;
  loopChance?: number;
}): MazeGrid {
  const { rows, cols, cellSizeM, seed } = opts;
  const rng = new SeededRng(seed);
  const walls = new Array<number>(rows * cols).fill(WALL_N | WALL_E | WALL_S | WALL_W);
  const visited = new Array<boolean>(rows * cols).fill(false);

  const start: GridCell = { r: 0, c: 0 };
  const goal: GridCell = opts.centerGoal
    ? { r: Math.floor(rows / 2), c: Math.floor(cols / 2) }
    : { r: rows - 1, c: cols - 1 };

  // Iterative randomized DFS spanning tree
  const stack: GridCell[] = [start];
  visited[start.r * cols + start.c] = true;

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const dirs = rng.shuffled<Direction>([0, 1, 2, 3]);
    let carved = false;
    for (const d of dirs) {
      const { dr, dc } = DIR_DELTA[d];
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr * cols + nc]) {
        togglePassage(walls, rows, cols, cur.r, cur.c, d, true);
        visited[nr * cols + nc] = true;
        stack.push({ r: nr, c: nc });
        carved = true;
        break;
      }
    }
    if (!carved) stack.pop();
  }

  // Optional braided loops for Micromouse / loop comparison mazes
  const loopChance = opts.loopChance ?? 0;
  if (loopChance > 0) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        for (const d of [0, 1] as Direction[]) {
          const { dr, dc } = DIR_DELTA[d];
          const nr = r + dr;
          const nc = c + dc;
          if (nr < rows && nc < cols && (walls[r * cols + c] & DIR_WALL[d]) !== 0) {
            if (rng.next() < loopChance) {
              togglePassage(walls, rows, cols, r, c, d, true);
            }
          }
        }
      }
    }
  }

  // Pick initial facing direction toward an open neighbor
  let startDir: Direction = 0;
  for (const d of [0, 1, 2, 3] as Direction[]) {
    if ((walls[0] & DIR_WALL[d]) === 0) {
      startDir = d;
      break;
    }
  }

  return {
    id: opts.id ?? `maze_${rows}x${cols}_${seed}`,
    name: opts.name ?? `${rows}×${cols} Seed #${seed}`,
    rows,
    cols,
    cellSizeM,
    walls,
    start,
    startDir,
    goal,
    seed,
  };
}

export function cellCenterWorld(maze: Pick<MazeGrid, "cellSizeM">, r: number, c: number): { x: number; y: number } {
  return {
    x: (c + 0.5) * maze.cellSizeM,
    y: (r + 0.5) * maze.cellSizeM,
  };
}

/**
 * Converts a MazeGrid into a vector TrackSpec where each open corridor becomes a
 * crisp 2 cm black tape line segment for real differential-drive PID following.
 */
export function mazeToTrackSpec(maze: MazeGrid): TrackSpec {
  const segments: TrackSegment[] = [];
  const cs = maze.cellSizeM;

  for (let r = 0; r < maze.rows; r++) {
    for (let c = 0; c < maze.cols; c++) {
      const p1 = cellCenterWorld(maze, r, c);
      // Add N and E corridor lines so each edge is emitted once
      if (!hasWall(maze, r, c, 0) && r + 1 < maze.rows) {
        const p2 = cellCenterWorld(maze, r + 1, c);
        segments.push({
          id: `seg_n_${r}_${c}`,
          points: [p1, p2],
          widthM: 0.02,
          style: "solid",
        });
      }
      if (!hasWall(maze, r, c, 1) && c + 1 < maze.cols) {
        const p2 = cellCenterWorld(maze, r, c + 1);
        segments.push({
          id: `seg_e_${r}_${c}`,
          points: [p1, p2],
          widthM: 0.02,
          style: "solid",
        });
      }
    }
  }

  const startPos = cellCenterWorld(maze, maze.start.r, maze.start.c);
  const goalPos = cellCenterWorld(maze, maze.goal.r, maze.goal.c);

  return {
    id: maze.id,
    name: maze.name,
    description: "Line maze converted to vector tape segments.",
    widthM: maze.cols * cs,
    heightM: maze.rows * cs,
    startPose: { x: startPos.x, y: startPos.y, yaw: DIR_YAW[maze.startDir] },
    finishLine: {
      x1: goalPos.x - 0.08,
      y1: goalPos.y,
      x2: goalPos.x + 0.08,
      y2: goalPos.y,
    },
    segments,
  };
}

export const LINE_MAZE_PRESETS: MazeGrid[] = [
  generateMaze({
    id: "classic_7x7",
    name: "Classic 7×7 Line Maze",
    rows: 7,
    cols: 7,
    cellSizeM: 0.28,
    seed: 104,
    centerGoal: false,
    loopChance: 0,
  }),
  generateMaze({
    id: "t_branch_9x9",
    name: "Technical 9×9 Maze",
    rows: 9,
    cols: 9,
    cellSizeM: 0.26,
    seed: 409,
    centerGoal: false,
    loopChance: 0,
  }),
  generateMaze({
    id: "braided_9x9",
    name: "Competition 9×9 (Loops)",
    rows: 9,
    cols: 9,
    cellSizeM: 0.26,
    seed: 812,
    centerGoal: true,
    loopChance: 0.14,
  }),
];
