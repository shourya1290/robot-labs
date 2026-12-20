import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@robot-labs/core": path.resolve(__dirname, "../../packages/core/src/index.ts"),
      "@robot-labs/ui-kit": path.resolve(__dirname, "../../packages/ui-kit/src/index.ts"),
    },
  },
});
