import { describe, expect, it } from "vitest";
import {
  DEFAULT_PID_CONFIG,
  DEFAULT_ROBOT_PARAMS,
  DEFAULT_SENSOR_CONFIG,
  GridMazeSim,
  LINE_MAZE_PRESETS,
  LineFollowerSim,
  LineMazeSim,
  TRACK_PRESETS,
  autoTunePid,
  buildDistanceFieldFromMask,
  compileTrack,
  computeFloodDistances,
  createInitialPhysicsState,
  extractShortestPath,
  generateMaze,
  getTrackPreset,
  readSensorArray,
  simplifyLsrb,
  solveAStarGrid,
  stepDifferentialPhysics,
} from "../src/index";

describe("Physics, Sensors & Line Follower Core", () => {
  it("runs deterministically with the same seed", () => {
    const track = getTrackPreset("oval");
    const run = () => {
      const sim = new LineFollowerSim({
        track,
        robotParams: DEFAULT_ROBOT_PARAMS,
        sensorConfig: DEFAULT_SENSOR_CONFIG,
        pidConfig: DEFAULT_PID_CONFIG,
        seed: 99,
      });
      for (let i = 0; i < 600; i++) sim.step();
      return sim.getSnapshot();
    };
    const a = run();
    const b = run();
    expect(a.physics.pose).toEqual(b.physics.pose);
    expect(a.physics.distanceM).toBeCloseTo(b.physics.distanceM, 10);
  });

  it("models motor time-constant lag and high-speed centrifugal slip", () => {
    let st = createInitialPhysicsState({ x: 0, y: 0, yaw: 0 });
    // After 1 tick, speed should lag behind max due to tau=0.065s
    st = stepDifferentialPhysics(st, 1, 1, DEFAULT_ROBOT_PARAMS, 1 / 240);
    expect(st.vxBody).toBeGreaterThan(0);
    expect(st.vxBody).toBeLessThan(0.2);

    // High speed tight turn triggers lateral slip when grip is low
    let slipSt = createInitialPhysicsState({ x: 0, y: 0, yaw: 0 });
    const lowGrip = { ...DEFAULT_ROBOT_PARAMS, maxRpm: 1600, gripCoeff: 0.35, enableSlip: true };
    for (let i = 0; i < 120; i++) {
      slipSt = stepDifferentialPhysics(slipSt, 0.2, 1.0, lowGrip, 1 / 240);
    }
    expect(slipSt.slipping).toBe(true);
    expect(Math.abs(slipSt.vySlip)).toBeGreaterThan(0.01);
  });

  it("evaluates sensor array geometry, digital threshold, and bitmap distance field", () => {
    const track = compileTrack(getTrackPreset("oval"));
    const cfg = { ...DEFAULT_SENSOR_CONFIG, count: 8, noiseStd: 0 };
    // Centered on line
    const centered = readSensorArray(track, track.spec.startPose, cfg);
    expect(centered.offLine).toBe(false);
    expect(Math.abs(centered.lineError)).toBeLessThan(0.08);
    expect(centered.analog[3]).toBeGreaterThan(700);

    // Shifted right (-y) -> line appears to the left (+y) -> positive error
    const shifted = readSensorArray(
      track,
      { ...track.spec.startPose, y: track.spec.startPose.y - 0.02 },
      cfg
    );
    expect(shifted.lineError).toBeGreaterThan(0.2);

    // Bitmap distance field around horizontal line at row 10
    const w = 40;
    const h = 21;
    const mask = new Array<boolean>(w * h).fill(false);
    for (let x = 0; x < w; x++) mask[10 * w + x] = true;
    const bf = buildDistanceFieldFromMask(mask, w, h, 1.0, 0.5, 0.01);
    expect(bf.distances[10 * w + 20]).toBe(0);
    expect(bf.distances[12 * w + 20]).toBeGreaterThan(0.03);
  });

  it("completes a full PID lap on all 7 reference tracks and supports autoTunePid", () => {
    for (const id of TRACK_PRESETS.map((t) => t.id)) {
      const track = getTrackPreset(id);
      const tuned = autoTunePid(track, DEFAULT_ROBOT_PARAMS, DEFAULT_SENSOR_CONFIG, DEFAULT_PID_CONFIG);
      const sim = new LineFollowerSim({
        track,
        robotParams: DEFAULT_ROBOT_PARAMS,
        sensorConfig: { ...DEFAULT_SENSOR_CONFIG, noiseStd: 0.008 },
        pidConfig: { ...tuned, mode: "adaptive_pid", baseSpeed: 0.36, maxSpeed: 0.72 },
        seed: 42,
      });
      for (let i = 0; i < 240 * 40; i++) {
        sim.step();
        if (sim.getSnapshot().currentLap > 1) break;
      }
      const snap = sim.getSnapshot();
      expect(snap.currentLap, `Track ${id} did not finish lap`).toBeGreaterThan(1);
      expect(snap.bestLapS).not.toBeNull();
    }
  });
});

describe("LSRB Simplifier & Grid Maze Solvers", () => {
  it("folds all LSRB dead-end rules accurately", () => {
    expect(simplifyLsrb("LBL").simplified).toBe("S");
    expect(simplifyLsrb("LBS").simplified).toBe("R");
    expect(simplifyLsrb("LBR").simplified).toBe("B");
    expect(simplifyLsrb("SBL").simplified).toBe("R");
    expect(simplifyLsrb("SBS").simplified).toBe("B");
    expect(simplifyLsrb("RBL").simplified).toBe("B");

    const chained = simplifyLsrb("LBLLBSRBLR");
    expect(chained.deadEndsRemoved).toBeGreaterThanOrEqual(3);
    expect(chained.simplified).not.toContain("B");
  });

  it("computes optimal flood-fill and A* paths across random seeded mazes", () => {
    for (const size of [8, 12, 16]) {
      for (let seed = 1; seed <= 5; seed++) {
        const maze = generateMaze({
          rows: size,
          cols: size,
          cellSizeM: 0.2,
          seed: seed * 37 + size,
          centerGoal: true,
        });
        const dist = computeFloodDistances(maze.rows, maze.cols, maze.walls, maze.goal);
        const floodPath = extractShortestPath(maze, maze.walls);
        const astarPath = solveAStarGrid(maze, maze.walls);

        expect(floodPath[0]).toEqual(maze.start);
        expect(floodPath[floodPath.length - 1]).toEqual(maze.goal);
        expect(astarPath.length).toBe(floodPath.length);
        expect(floodPath.length - 1).toBe(dist[maze.start.r * maze.cols + maze.start.c]);
      }
    }
  });

  it("completes multi-attempt LineMazeSim from exploration to speedrun with improvement", () => {
    const sim = new LineMazeSim({
      maze: LINE_MAZE_PRESETS[0],
      totalAttempts: 3,
      runMode: "explore_then_speedrun",
      seed: 12,
    });
    for (let i = 0; i < 240 * 120; i++) {
      sim.step();
      if (sim.getSnapshot().phase === "solved") break;
    }
    const snap = sim.getSnapshot();
    expect(snap.phase).toBe("solved");
    expect(snap.attempts.length).toBeGreaterThanOrEqual(2);
    const finalAtt = snap.attempts[snap.attempts.length - 1];
    expect(finalAtt.isFinal).toBe(true);
    expect(snap.improvementPct).not.toBeNull();
  });

  it("completes GridMazeSim exploration and flood-fill speedrun smoothly", () => {
    const maze = generateMaze({
      rows: 8,
      cols: 8,
      cellSizeM: 0.2,
      seed: 77,
      centerGoal: true,
    });
    const sim = new GridMazeSim({
      maze,
      algorithm: "flood_fill_live",
      runMode: "explore_then_speedrun",
      totalAttempts: 2,
      seed: 77,
    });
    for (let i = 0; i < 240 * 120; i++) {
      sim.step();
      if (sim.getSnapshot().phase === "solved") break;
    }
    const snap = sim.getSnapshot();
    expect(snap.phase).toBe("solved");
    expect(snap.shortestPathMoves).toBeGreaterThan(0);
    expect(snap.attempts.length).toBe(2);
  });
});
