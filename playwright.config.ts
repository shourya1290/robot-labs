import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  use: {
    headless: true,
    viewport: { width: 1366, height: 840 },
  },
  webServer: [
    {
      command: "npm --workspace=@robot-labs/line-follower run preview -- --port 4173 --host 127.0.0.1",
      port: 4173,
      reuseExistingServer: true,
    },
    {
      command: "npm --workspace=@robot-labs/maze-solver run preview -- --port 4174 --host 127.0.0.1",
      port: 4174,
      reuseExistingServer: true,
    },
  ],
});
