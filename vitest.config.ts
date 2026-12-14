import { mergeConfig } from "vite";
import { defineConfig } from "vitest/config";
import app from "./vite.config";

export default mergeConfig(
  app,
  defineConfig({
    test: {
      environment: "happy-dom",
      setupFiles: ["src/testing/setup.ts"],
      restoreMocks: true,
      coverage: {
        provider: "istanbul",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/*.test.{ts,tsx}", "src/testing/**", "src/**/*.d.ts"],
        reporter: ["text", "html", "lcov"],
        thresholds: {
          lines: 59,
          functions: 62,
          branches: 56,
          "src/host/portal.ts": { lines: 100, functions: 100, branches: 85 },
          "src/AddRobot.tsx": { lines: 100, functions: 100, branches: 95 },
        },
      },
    },
  }),
);
