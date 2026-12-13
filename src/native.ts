import { Menu } from "@tauri-apps/api/menu";
import { ask, open, save } from "@tauri-apps/plugin-dialog";

export type MenuChoice = {
  text: string;
  action: () => void;
};

/** Opens a system context menu under the pointer. */
export async function popupMenu(choices: MenuChoice[]) {
  const menu = await Menu.new({ items: choices });
  await menu.popup();
}

export function confirmForget(name: string) {
  return ask("Its map and saved password are deleted from this computer. To use it again, pair it.", {
    title: `Forget ${name}?`,
    kind: "warning",
    okLabel: "Forget",
    cancelLabel: "Cancel",
  });
}

export function confirmExport() {
  return ask("Anyone with this file can control your robots. Keep it somewhere private.", {
    title: "The export contains passwords",
    kind: "warning",
    okLabel: "Export",
    cancelLabel: "Cancel",
  });
}

const FILTERS = [{ name: "Open Robot", extensions: ["toml"] }];

export const pickExportPath = () =>
  save({ defaultPath: "Open Robot.toml", filters: FILTERS });

export const pickImportPath = () => open({ multiple: false, filters: FILTERS });

export const pickLogPath = (name: string) =>
  save({ defaultPath: name, filters: [{ name: "Log", extensions: ["jsonl"] }] });

export const pickMapPath = (name: string) =>
  save({ defaultPath: `${name} map.json`, filters: [{ name: "Map", extensions: ["json"] }] });
