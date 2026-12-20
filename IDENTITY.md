# IDENTITY.md — Robot Labs: Magnetic-Tape Factory AGV & Rescue-Robot Maze Nav

- **Scenario:** High-speed 240 Hz magnetic-tape factory AGV line follower (PID auto-tune) and autonomous rescue-robot maze navigation (LSRB + Micromouse Flood Fill/A*).
- **Standards:** VDA 5050 AGV concepts, RoboCup Rescue maze benchmark rules.
- **KPIs:** Lap time (`s`), RMS lateral tracking error (`mm`), exploration-to-speedrun improvement (`%`).
- **Visual Identity:** Crisp lab instrumentation UI with dark/light toggle and live IR sensor array overlay.
- **Showpiece Script:** `npm run typecheck && npm test -- --run` (7-track PID auto-tune + LSRB/Flood-Fill speedruns).
- **Validation Dataset:** 7 deterministic seeded reference tracks (`packages/core/test/core.test.ts`).
