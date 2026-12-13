import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "workbench",
  cacheDir: "../node_modules/.vite-workbench",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 1430,
    strictPort: true,
    open: true,
    fs: { allow: [".."] },
  },
});
