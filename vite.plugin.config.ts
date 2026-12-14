import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

/** The same interface as a view of Open Home. It is served from a path that changes. */
export default defineConfig({
  base: "./",
  publicDir: "crates/plugin/web",
  plugins: [react()],
  resolve: { conditions: ["open-home", ...defaultClientConditions] },
  build: { outDir: "dist-plugin", target: "es2022" },
});
