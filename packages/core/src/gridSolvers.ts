import {
  DIR_DELTA,
  DIR_WALL,
  Direction,
  GridCell,
  MazeGrid,
  cellIdx,
  inBounds,
} from "./maze";

/**
 * Computes BFS flood-fill distances to `goal` using only passages NOT known to be walled.
 * Pass `knownWalls` (same length as maze.walls, initially 0) for live exploration,
 * or `maze.walls` for full-map optimal flood fill.
 */
export function computeFloodDistances(
  rows: number,
  cols: number,
  wallsMask: readonly number[],
  goal: GridCell
): number[] {
  const INF = 999999;
  const dist = new Array<number>(rows * cols).fill(INF);
  const queue: GridCell[] = [goal];
  dist[goal.r * cols + goal.c] = 0;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curD = dist[cur.r * cols + cur.c];
    for (const d of [0, 1, 2, 3] as Direction[]) {
      if ((wallsMask[cur.r * cols + cur.c] & DIR_WALL[d]) !== 0) continue;
      const { dr, dc } = DIR_DELTA[d];
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const nIdx = nr * cols + nc;
      if (dist[nIdx] > curD + 1) {
        dist[nIdx] = curD + 1;
        queue.push({ r: nr, c: nc });
      }
    }
  }
  return dist;
}

export function extractShortestPath(
  maze: MazeGrid,
  wallsMask: readonly number[],
  start: GridCell = maze.start,
  goal: GridCell = maze.goal
): GridCell[] {
  const dist = computeFloodDistances(maze.rows, maze.cols, wallsMask, goal);
  const path: GridCell[] = [{ ...start }];
  let cur = { ...start };
  const limit = maze.rows * maze.cols + 5;

  while ((cur.r !== goal.r || cur.c !== goal.c) && path.length < limit) {
    const curD = dist[cellIdx(maze, cur.r, cur.c)];
    if (curD >= 999999) break;
    let bestNext: GridCell | null = null;
    let bestD = curD;
    for (const d of [0, 1, 2, 3] as Direction[]) {
      if ((wallsMask[cellIdx(maze, cur.r, cur.c)] & DIR_WALL[d]) !== 0) continue;
      const { dr, dc } = DIR_DELTA[d];
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (!inBounds(maze, nr, nc)) continue;
      const nd = dist[cellIdx(maze, nr, nc)];
      if (nd < bestD) {
        bestD = nd;
        bestNext = { r: nr, c: nc };
      }
    }
    if (!bestNext) break;
    path.push(bestNext);
    cur = bestNext;
  }
  return path;
}

/**
 * A* shortest path on a MazeGrid over `wallsMask`.
 */
export function solveAStarGrid(
  maze: MazeGrid,
  wallsMask: readonly number[],
  start: GridCell = maze.start,
  goal: GridCell = maze.goal
): GridCell[] {
  const key = (r: number, c: number) => r * maze.cols + c;
  const h = (r: number, c: number) => Math.abs(r - goal.r) + Math.abs(c - goal.c);
  const startK = key(start.r, start.c);
  const goalK = key(goal.r, goal.c);

  const open: number[] = [startK];
  const gScore = new Map<number, number>([[startK, 0]]);
  const fScore = new Map<number, number>([[startK, h(start.r, start.c)]]);
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();

  while (open.length > 0) {
    let bestIdx = 0;
    let bestF = fScore.get(open[0]) ?? 1e9;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i]) ?? 1e9;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }
    const curK = open.splice(bestIdx, 1)[0];
    if (curK === goalK) {
      const out: GridCell[] = [];
      let trace: number | undefined = curK;
      while (trace !== undefined) {
        out.push({ r: Math.floor(trace / maze.cols), c: trace % maze.cols });
        trace = cameFrom.get(trace);
      }
      out.reverse();
      return out;
    }

    closed.add(curK);
    const cr = Math.floor(curK / maze.cols);
    const cc = curK % maze.cols;
    const curG = gScore.get(curK) ?? 0;

    for (const d of [0, 1, 2, 3] as Direction[]) {
      if ((wallsMask[curK] & DIR_WALL[d]) !== 0) continue;
      const { dr, dc } = DIR_DELTA[d];
      const nr = cr + dr;
      const nc = cc + dc;
      if (!inBounds(maze, nr, nc)) continue;
      const nk = key(nr, nc);
      if (closed.has(nk)) continue;
      const tentative = curG + 1;
      if (tentative < (gScore.get(nk) ?? 1e9)) {
        cameFrom.set(nk, curK);
        gScore.set(nk, tentative);
        fScore.set(nk, tentative + h(nr, nc));
        if (!open.includes(nk)) open.push(nk);
      }
    }
  }
  return [];
}

/**
 * Generates an exploration cell sequence using Left-Hand Rule or DFS.
 */
export function generateLeftHandExploration(
  maze: MazeGrid,
  start: GridCell = maze.start,
  startDir: Direction = maze.startDir,
  goal: GridCell = maze.goal,
  exploreFullMaze = true
): { cells: GridCell[]; moves: number } {
  const cells: GridCell[] = [{ ...start }];
  const visited = new Set<number>([cellIdx(maze, start.r, start.c)]);
  let cur = { ...start };
  let dir = startDir;
  const maxSteps = maze.rows * maze.cols * 6;
  const totalCells = maze.rows * maze.cols;

  for (let step = 0; step < maxSteps; step++) {
    if (!exploreFullMaze && cur.r === goal.r && cur.c === goal.c) break;
    if (exploreFullMaze && visited.size >= totalCells && (cur.r === goal.r && cur.c === goal.c)) break;

    // Left-hand rule order: Left, Straight, Right, Back
    const candidates: Direction[] = [
      ((dir + 3) % 4) as Direction,
      dir,
      ((dir + 1) % 4) as Direction,
      ((dir + 2) % 4) as Direction,
    ];
    let moved = false;
    for (const nd of candidates) {
      if ((maze.walls[cellIdx(maze, cur.r, cur.c)] & DIR_WALL[nd]) === 0) {
        const { dr, dc } = DIR_DELTA[nd];
        const nr = cur.r + dr;
        const nc = cur.c + dc;
        if (inBounds(maze, nr, nc)) {
          cur = { r: nr, c: nc };
          dir = nd;
          cells.push(cur);
          visited.add(cellIdx(maze, nr, nc));
          moved = true;
          break;
        }
      }
    }
    if (!moved) break;
    if (!exploreFullMaze && cur.r === goal.r && cur.c === goal.c) break;
    if (exploreFullMaze && visited.size >= totalCells) break;
  }

  return { cells, moves: Math.max(0, cells.length - 1) };
}
