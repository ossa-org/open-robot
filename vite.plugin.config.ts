import react from "@vitejs/plugin-react";
import { readdirSync, readFileSync } from "node:fs";
import { defaultClientConditions, defineConfig, type Plugin } from "vite";

const LANGUAGES = "src/languages";

/** Loads the look of the portal first, and puts the icon and the languages where the portal finds them. */
const openHome: Plugin = {
  name: "open-home",
  transformIndexHtml: () => [{ tag: "script", attrs: { src: "./open-home.js" }, injectTo: "head-prepend" }],
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "icon.svg", source: readFileSync("src-tauri/icons/logo.svg") });
    for (const file of readdirSync(LANGUAGES)) {
      this.emitFile({ type: "asset", fileName: `languages/${file}`, source: readFileSync(`${LANGUAGES}/${file}`) });
    }
  },
};

/** The same interface as a view of Open Home. It is served from a path that changes. */
export default defineConfig({
  base: "./",
  publicDir: "crates/plugin/web",
  plugins: [react(), openHome],
  resolve: { conditions: ["open-home", ...defaultClientConditions] },
  build: { outDir: "dist-plugin", target: "es2022", cssTarget: ["chrome123", "firefox120", "safari17.5"] },
});
