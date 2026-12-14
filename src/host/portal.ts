import type { Host, MenuChoice, Question } from ".";
import { t } from "../words";

const EDGE = 8;
const pointer = { x: 0, y: 0 };

for (const event of ["pointerdown", "contextmenu"] as const) {
  window.addEventListener(
    event,
    ({ clientX, clientY }) => Object.assign(pointer, { x: clientX, y: clientY }),
    true,
  );
}

async function ask<T>(command: string, input?: object): Promise<T> {
  const answer = await fetch("api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ command, input }),
  }).catch(() => {
    throw { code: "away", message: t("Open Home doesn’t answer") };
  });
  if (answer.ok) {
    return (await answer.json()) as T;
  }
  throw await answer.json().catch(() => ({
    code: "other",
    message: answer.status === 401 ? t("Open this page again to go on") : t("Something went wrong"),
  }));
}

function onRobotChanged(heard: (robotId: string | null) => void) {
  const changes = new EventSource("api/changes");
  changes.addEventListener("message", ({ data }) => heard(String(data)));
  changes.addEventListener("open", () => heard(null));
  return () => changes.close();
}

/** The arrow keys go round the items, as they do in a menu of the system. */
function popupMenu(choices: MenuChoice[]) {
  if (choices.length === 0) {
    return;
  }
  const menu = document.createElement("div");
  menu.className = "menu";
  menu.popover = "auto";
  menu.role = "menu";
  const items = choices.map(({ text, action, isDanger }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.role = "menuitem";
    item.textContent = text;
    item.classList.toggle("danger", isDanger ?? false);
    item.addEventListener("click", () => {
      menu.hidePopover();
      action();
    });
    return item;
  });
  menu.append(...items);
  menu.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (step) {
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(at + step + items.length) % items.length].focus();
    }
  });
  menu.addEventListener("toggle", (event) => event.newState === "closed" && menu.remove());
  document.body.append(menu);
  menu.showPopover();
  const fit = (at: number, size: number, room: number) =>
    `${Math.max(EDGE, Math.min(at, room - size - EDGE))}px`;
  menu.style.left = fit(pointer.x, menu.offsetWidth, window.innerWidth);
  menu.style.top = fit(pointer.y, menu.offsetHeight, window.innerHeight);
  items[0].focus();
}

function confirm({ title, text, action, isDanger }: Question): Promise<boolean> {
  const dialog = document.createElement("dialog");
  dialog.className = "dialog";
  const body = document.createElement("form");
  body.className = "dialog-body";
  body.method = "dialog";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const words = document.createElement("p");
  words.textContent = text;
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const button = (label: string, className: string, value: string) => {
    const made = document.createElement("button");
    Object.assign(made, { textContent: label, className, value });
    return made;
  };
  actions.append(button(t("Cancel"), "push", ""), button(action, isDanger ? "push push-danger" : "push push-main", "yes"));
  body.append(heading, words, actions);
  dialog.append(body);
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((answer) =>
    dialog.addEventListener("close", () => {
      dialog.remove();
      answer(dialog.returnValue === "yes");
    }),
  );
}

function saveText(name: string, ending: string, contents: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents]));
  link.download = `${name}.${ending}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The view inside Open Home. It has no cookies and no storage, and the portal checks every request. */
export const host: Host = {
  keeper: "Open Home",
  ask,
  onRobotChanged,
  mayAdd: async () => {
    const answer = await fetch("api/me");
    return answer.ok && ((await answer.json()) as { adds: boolean }).adds;
  },
  popupMenu,
  openRobot: () => window.parent.postMessage({ openHome: 1, open: true }, "*"),
  confirm,
  saveText: async (name, { endings }, contents) => {
    saveText(name, endings[0], contents);
    return true;
  },
};
