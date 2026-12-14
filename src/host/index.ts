export type MenuChoice = { text: string; action: () => void; isDanger?: boolean };

export type Question = { title: string; text: string; action: string; isDanger?: boolean };

/** A kind of file, with the endings its name can have. The first one is used for a new file. */
export type FileKind = { name: string; endings: string[] };

/**
 * What the interface needs from the place it runs in. `keeper` is who keeps the data, as it is called
 * in a sentence. `ask` fails with an object that has a `code` and a `message`. `onRobotChanged` hears
 * the id of a robot, or null when any of them could have changed. `popupMenu` opens at the pointer.
 * `saveText` resolves to false when the person changed their mind, and so does `importAll`. Only a
 * desktop has a `menuBar` and moves its own data, the portal does both by itself. Only
 * the portal has `openRobot`, which goes from a widget to the whole page of its robot.
 */
export type Host = {
  keeper: string;
  ask: <T>(command: string, input?: object) => Promise<T>;
  onRobotChanged: (heard: (robotId: string | null) => void) => () => void;
  mayAdd: () => Promise<boolean>;
  popupMenu: (choices: MenuChoice[]) => void;
  confirm: (question: Question) => Promise<boolean>;
  saveText: (name: string, kind: FileKind, contents: string) => Promise<boolean>;
  openRobot?: () => void;
  menuBar?: {
    onItem: (chosen: (id: string) => void) => () => void;
    exportAll: () => Promise<void>;
    importAll: () => Promise<boolean>;
  };
};
