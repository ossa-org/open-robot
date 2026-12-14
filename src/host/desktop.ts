import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback } from "@tauri-apps/api/event";
import { Menu } from "@tauri-apps/api/menu";
import { ask as confirm, open, save } from "@tauri-apps/plugin-dialog";
import type { Host } from ".";

const BACKUP = { name: "Open Robot", extensions: ["openhome"] };
const OLDER_BACKUP = { name: "Open Robot", extensions: ["openhome", "toml"] };

function hear<T>(event: string, heard: EventCallback<T>) {
  const listening = listen<T>(event, heard);
  return () => void listening.then((stop) => stop());
}

async function popup(items: Parameters<Host["popupMenu"]>[0]) {
  const menu = await Menu.new({ items: items.map(({ text, action }) => ({ text, action })) });
  await menu.popup();
}

/** The desktop app, with the menus and file pickers of the system. */
export const host: Host = {
  keeper: "this computer",
  ask: (command, input) => invoke("ask", { request: { command, input } }),
  onRobotChanged: (heard) => hear<string>("robot-changed", ({ payload }) => heard(payload)),
  mayAdd: () => Promise.resolve(true),
  popupMenu: (choices) => void popup(choices),
  confirm: ({ title, text, action }) =>
    confirm(text, { title, kind: "warning", okLabel: action, cancelLabel: "Cancel" }),
  saveText: async (name, { name: kind, endings }, contents) => {
    const path = await save({
      defaultPath: `${name}.${endings[0]}`,
      filters: [{ name: kind, extensions: endings }],
    });
    if (path) {
      await invoke("export_text", { path, contents });
    }
    return path !== null;
  },
  menuBar: {
    onItem: (chosen) => hear<string>("menu", ({ payload }) => chosen(payload)),
    exportAll: async () => {
      const path = await save({ defaultPath: "Open Robot.openhome", filters: [BACKUP] });
      if (path) {
        await invoke("export_robots", { path });
      }
    },
    importAll: async () => {
      const path = await open({ multiple: false, filters: [OLDER_BACKUP] });
      if (path) {
        await invoke("import_robots", { path });
      }
      return path !== null;
    },
  },
};
