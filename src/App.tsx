import { host } from "#host";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { AddRobot } from "./AddRobot";
import {
  connectRobot,
  controlRobot,
  discoverRobots,
  errorMessage,
  forgetRobot,
  getDashboard,
  getLayout,
  getRuns,
  listRobots,
  recognizeRooms,
  type SurveyReport,
  renameRobot,
  saveLayout,
} from "./api";
import { BuildMap } from "./BuildMap";
import { RecognizeRooms } from "./RecognizeRooms";
import { labelsOf, roomsOfHome } from "./roomsOfHome";
import { Details } from "./Details";
import { NO_LAYOUT, type Layout } from "./layout";
import { mapFile } from "./mapFile";
import { ignoredText, may, robotName, runsOnMap } from "./model";
import { RobotPicture } from "./robot/RobotPicture";
import { RobotView } from "./RobotView";
import { Sidebar } from "./Sidebar";
import { Splash } from "./Splash";
import { storedView, storeView, type View } from "./view";
import type { Command, Dashboard, Notice, PairedRobot, Run } from "./types";
import { t } from "./words";

const MESSAGE_MS = 6000;
const LABELS_MS = 1500;
const ADVICE_MS = 10 * 60 * 1000;
const SURVEY_POLL_MS = 3000;
const MAP_FILE = { name: "Map", endings: ["json"] };

const asked = () => new URLSearchParams(window.location.search).get("robot");

type Sheet = { kind: "add"; target: PairedRobot | null } | { kind: "map" } | { kind: "rooms"; thorough: boolean } | null;

export function App() {
  const [robots, setRobots] = useState<PairedRobot[] | null>(null);
  const [selectedId, setSelectedId] = useState(asked);
  const [dashboards, setDashboards] = useState<Record<string, Dashboard>>({});
  const [runs, setRuns] = useState<Run[]>([]);
  const [kept, setKept] = useState<{ key: string; layout: Layout } | null>(null);
  const [pending, setPending] = useState<Command | null>(null);
  const [message, setMessage] = useState<Notice | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [opened, setOpened] = useState(host.menuBar === undefined);
  const [finding, setFinding] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [sidebarHidden, setSidebarHidden] = useState(host.menuBar === undefined);
  const [mayAdd, setMayAdd] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [view, setView] = useState(storedView);

  const selected = robots?.find((robot) => robot.id === selectedId) ?? null;
  const dashboard = selectedId ? dashboards[selectedId] : undefined;
  const live = dashboard?.run ?? null;
  const runId = live?.id;
  const mapId = dashboard?.mapId ?? null;
  const liveMap = live?.mapId;
  const past = useMemo(() => runsOnMap(runs, live, mapId).past, [runs, runId, liveMap, mapId]);
  const current = useMemo(() => runsOnMap(runs, live, mapId).current, [runs, live, mapId]);
  const floor = useMemo(() => ({ past, current }), [past, current]);
  const layoutMap = mapId ?? runs.find((run) => run.mapId !== null)?.mapId ?? null;
  const layoutKey = `${selectedId} ${layoutMap}`;
  const layout = kept?.key === layoutKey ? kept.layout : NO_LAYOUT;
  const survey = dashboard?.survey ?? null;
  const hasMap = floor.past.length + floor.current.length > 0;
  const hasRooms = hasMap && (dashboard?.keepsMaps ?? false);
  const hasNumbers = hasRooms && layout.numbers.length > 0;

  const warn = useCallback((title: string) => {
    setMessage({ level: "warning", title, detail: null });
  }, []);

  const refresh = useCallback(async (robotId: string) => {
    const next = await getDashboard(robotId).catch(() => null);
    if (next) {
      setDashboards((all) => ({ ...all, [robotId]: next }));
    }
  }, []);

  const connect = useCallback(
    async (robotId: string) => {
      await connectRobot(robotId).catch(() => undefined);
      await refresh(robotId);
    },
    [refresh],
  );

  const reload = useCallback(async () => {
    try {
      const listed = await listRobots();
      setRobots(listed);
      setSelectedId((current) =>
        listed.some((robot) => robot.id === current) ? current : (listed[0]?.id ?? null),
      );
    } catch (error) {
      setRobots([]);
      warn(errorMessage(error));
    }
  }, [warn]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    host.mayAdd().then(setMayAdd, () => undefined);
  }, []);

  const onChange = useEffectEvent((robotId: string | null) => {
    for (const id of robotId ? [robotId] : Object.keys(dashboards)) {
      void refresh(id);
    }
  });

  useEffect(() => host.onRobotChanged(onChange), []);

  useEffect(() => {
    setMessage(null);
    setRuns([]);
    if (selectedId) {
      void connect(selectedId);
    }
  }, [selectedId, connect]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    let active = true;
    getRuns(selectedId)
      .then((stored) => active && setRuns(stored))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [selectedId, runId]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    let active = true;
    getLayout(selectedId, layoutMap)
      .then((found) => active && setKept({ key: layoutKey, layout: found }))
      .catch((error) => active && warn(errorMessage(error)));
    return () => {
      active = false;
    };
  }, [selectedId, layoutMap, layoutKey, survey?.found, warn]);

  useEffect(() => {
    if (!selectedId || !survey) {
      return;
    }
    const timer = window.setInterval(() => void refresh(selectedId), SURVEY_POLL_MS);
    return () => window.clearInterval(timer);
  }, [selectedId, survey !== null, refresh]);

  /** A layout that was not read yet must not be replaced by an empty one. */
  async function arrange(next: Layout) {
    if (!selectedId || kept?.key !== layoutKey) {
      return;
    }
    setKept({ key: layoutKey, layout: next });
    try {
      await saveLayout(selectedId, layoutMap, next);
    } catch (error) {
      setKept(kept);
      warn(errorMessage(error));
    }
  }

  const label = useEffectEvent(() => {
    const labels = labelsOf(roomsOfHome(floor.past, floor.current, layout));
    if (JSON.stringify(labels) !== JSON.stringify(layout.labels)) {
      void arrange({ ...layout, labels });
    }
  });

  useEffect(() => {
    if (!selected || !may(selected, "control") || layout.numbers.length === 0) {
      return;
    }
    const timer = window.setTimeout(label, LABELS_MS);
    return () => window.clearTimeout(timer);
  }, [selected?.id, layout, past]);

  useEffect(() => {
    if (!message) {
      return;
    }
    const timer = window.setTimeout(() => setMessage(null), message.detail ? ADVICE_MS : MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function command(name: Command, regionId?: string) {
    if (!selectedId) {
      return;
    }
    setPending(name);
    setMessage(null);
    try {
      const accepted = await controlRobot(selectedId, name, regionId);
      await refresh(selectedId);
      if (!accepted) {
        warn(ignoredText(name));
      }
    } catch (error) {
      warn(errorMessage(error));
    } finally {
      setPending(null);
    }
  }

  async function recognize(thorough: boolean) {
    if (!selectedId) {
      return;
    }
    const robotId = selectedId;
    const { rooms } = roomsOfHome(floor.past, floor.current, layout);
    setMessage(null);
    window.setTimeout(() => void refresh(robotId), 300);
    try {
      const { end, found, rooms: all } = await recognizeRooms(
        robotId,
        rooms.map(({ cells }) => cells.map(([x, y]) => [Math.round(x), Math.round(y)])),
        thorough,
      );
      if (end !== "stopped") {
        setMessage(surveyResult(end, found, all, thorough));
      }
    } catch (error) {
      warn(errorMessage(error));
    } finally {
      await refresh(robotId);
    }
  }

  /** The rooms the robot can be sent to, by the names a person gave them. */
  function chooseRoom() {
    const known = dashboard?.rooms ?? [];
    const { names, numbers } = roomsOfHome(floor.past, floor.current, layout);
    const linked = known.flatMap((room) => {
      const at = numbers.findIndex((all) => all.includes(Number(room.id)));
      return at < 0 ? [] : [{ ...room, name: names[at] ?? room.name }];
    });
    host.popupMenu(
      (linked.length > 0 ? linked : known).map((room) => ({
        text: room.name,
        action: () => void command("start", room.id),
      })),
    );
  }

  async function find() {
    if (!selectedId) {
      return;
    }
    setFinding(true);
    setMessage(null);
    try {
      if (dashboard?.trouble === "refusing") {
        await connect(selectedId);
        return;
      }
      const found = await discoverRobots();
      if (!found.some((robot) => robot.id === selectedId)) {
        setMessage({
          level: "warning",
          title: t("The robot isn’t on this network"),
          detail: t("Check that it has power and is on the same network as {{keeper}}.", { keeper: t(host.keeper) }),
        });
      }
      await reload();
      await connect(selectedId);
    } catch (error) {
      warn(errorMessage(error));
    } finally {
      setFinding(false);
    }
  }

  async function rename(id: string, name: string | null) {
    setRenamingId(null);
    if (name) {
      await renameRobot(id, name).catch((error) => warn(errorMessage(error)));
      await reload();
    }
  }

  function show(next: View) {
    setView(next);
    storeView(next);
  }

  async function forget(robot: PairedRobot) {
    const isSure = await host.confirm({
      title: t("Forget {{name}}?", { name: robotName(robot) }),
      text: t("Its map and saved password are deleted from {{keeper}}. To use it again, pair it.", { keeper: t(host.keeper) }),
      action: t("Forget"),
      isDanger: true,
    });
    if (isSure) {
      await forgetRobot(robot.id).catch((error) => warn(errorMessage(error)));
      await reload();
    }
  }

  async function exportAll() {
    const isSure = await host.confirm({
      title: t("The export contains passwords"),
      text: t("Anyone with this file can control your robots. Keep it somewhere private."),
      action: t("Export"),
    });
    if (isSure) {
      await host.menuBar?.exportAll().catch((error) => warn(errorMessage(error)));
    }
  }

  async function exportMap() {
    if (!selected || !hasMap) {
      return;
    }
    const contents = mapFile({ runs, live, mapId, rooms: dashboard?.rooms ?? [], layout });
    const name = t("{{name}} map", { name: robotName(selected) });
    await host.saveText(name, MAP_FILE, contents).catch((error) => warn(errorMessage(error)));
  }

  async function importAll() {
    try {
      if (await host.menuBar?.importAll()) {
        await reload();
      }
    } catch (error) {
      warn(errorMessage(error));
    }
  }

  const onMenuItem = useEffectEvent((id: string) => {
    const actions: Record<string, () => void> = {
      add: () => setSheet({ kind: "add", target: null }),
      import: () => void importAll(),
      export: () => void exportAll(),
      exportMap: () => void exportMap(),
      rename: () => selectedId && startRenaming(selectedId),
      map: () => dashboard?.keepsMaps && setSheet({ kind: "map" }),
      rooms: () => hasRooms && setSheet({ kind: "rooms", thorough: false }),
      "every-room": () => hasNumbers && setSheet({ kind: "rooms", thorough: true }),
      forget: () => selected && void forget(selected),
      sidebar: () => setSidebarHidden((hidden) => !hidden),
      details: () => setDetailsOpen((open) => !open),
    };
    actions[id]?.();
  });

  useEffect(() => host.menuBar?.onItem(onMenuItem), []);

  /** Inside Open Home the robots are listed by the portal, so a name is changed in the details. */
  function startRenaming(id: string) {
    if (host.menuBar) {
      setSidebarHidden(false);
      setRenamingId(id);
    } else {
      setDetailsOpen(true);
    }
  }

  function menuOf(robot: PairedRobot) {
    const keepsMaps = dashboards[robot.id]?.keepsMaps ?? false;
    const isShown = robot.id === selectedId;
    const [steers, manages] = [may(robot, "control"), may(robot, "manage")];
    const lookForRooms = (thorough: boolean) => () => setSheet({ kind: "rooms", thorough });
    const choices: [boolean, string, () => void, boolean?][] = [
      [manages, t("Rename…"), () => startRenaming(robot.id)],
      [steers && keepsMaps, t("Build New Map…"), () => setSheet({ kind: "map" })],
      [steers && isShown && hasRooms, t("Recognize Rooms…"), lookForRooms(false)],
      [steers && isShown && hasNumbers, t("Map Every Room…"), lookForRooms(true)],
      [isShown && hasMap, t("Export Map…"), () => void exportMap()],
      [!host.menuBar && mayAdd, t("Add Robot…"), () => setSheet({ kind: "add", target: null })],
      [manages, t("Forget…"), () => void forget(robot), true],
    ];
    return choices.filter(([fits]) => fits).map(([, text, action, isDanger]) => ({ text, action, isDanger }));
  }

  const canFind = mayAdd || dashboard?.trouble === "refusing";

  if (!opened) {
    return <Splash ready={robots !== null} onDone={() => setOpened(true)} />;
  }
  return (
    <div className="window">
      {sidebarHidden ? null : (
        <Sidebar
          robots={robots ?? []}
          dashboards={dashboards}
          selectedId={selectedId}
          renamingId={renamingId}
          onSelect={setSelectedId}
          onMenu={(robot) => host.popupMenu(menuOf(robot))}
          onRename={(id, name) => void rename(id, name)}
          onAdd={mayAdd ? () => setSheet({ kind: "add", target: null }) : null}
        />
      )}
      <main className="content">
        {selected ? (
          <RobotView
            robot={selected}
            dashboard={dashboard}
            floor={floor}
            view={view === "map" && !hasMap ? "robot" : view}
            hasMap={hasMap}
            onView={show}
            layout={layout}
            onLayout={(next) => void arrange(next)}
            pending={pending}
            message={message}
            finding={finding}
            sidebarHidden={sidebarHidden}
            detailsOpen={detailsOpen}
            onCommand={(name, regionId) => void command(name, regionId)}
            onChooseRoom={chooseRoom}
            onFind={canFind ? () => void find() : null}
            onMenu={host.menuBar || menuOf(selected).length === 0 ? null : () => host.popupMenu(menuOf(selected))}
            onPair={() => setSheet({ kind: "add", target: selected })}
            onToggleSidebar={() => setSidebarHidden((hidden) => !hidden)}
            onToggleDetails={() => setDetailsOpen((open) => !open)}
          />
        ) : robots ? (
          <section className="welcome" data-tauri-drag-region>
            <RobotPicture sku={null} mood="calm" size={260} turnable />
            {mayAdd ? (
              <button
                type="button"
                className="push push-main"
                onClick={() => setSheet({ kind: "add", target: null })}
              >
                {t("Add robot")}
              </button>
            ) : (
              <p>{t("No robots shared with you")}</p>
            )}
            {message ? (
              <div className="notice" data-level={message.level} role="status">
                <strong>{message.title}</strong>
              </div>
            ) : null}
          </section>
        ) : null}
        {selected && detailsOpen ? (
          <Details
            robot={selected}
            dashboard={dashboard}
            onRename={(name) => void rename(selected.id, name)}
          />
        ) : null}
      </main>

      {sheet?.kind === "add" ? (
        <AddRobot
          paired={robots ?? []}
          target={sheet.target}
          onClose={() => setSheet(null)}
          onPaired={(robot) => {
            setSheet(null);
            void reload().then(() => {
              setSelectedId(robot.id);
              void connect(robot.id);
            });
          }}
        />
      ) : null}
      {sheet?.kind === "rooms" ? (
        <RecognizeRooms
          thorough={sheet.thorough}
          ready={dashboard?.phase === "docked" && survey === null}
          onClose={() => setSheet(null)}
          onStart={() => {
            setSheet(null);
            void recognize(sheet.thorough);
          }}
        />
      ) : null}
      {sheet?.kind === "map" ? (
        <BuildMap
          ready={dashboard?.availableCommands.includes("train") ?? false}
          onClose={() => setSheet(null)}
          onStart={() => {
            setSheet(null);
            void command("train");
          }}
        />
      ) : null}
    </div>
  );
}

/** A search takes long, so its result has to wait until the person looks again. */
function surveyResult(end: SurveyReport["end"], found: number, all: number, thorough: boolean): Notice {
  if (end === "refused") {
    return {
      level: "warning",
      title: t("The robot refused its rooms"),
      detail: t("It did not accept the saved map. The log shows every try."),
    };
  }
  if (end === "needsHelp") {
    return {
      level: "warning",
      title: t("The robot needs help"),
      detail: t("Put it on its base and start again. It goes on where it ended."),
    };
  }
  return {
    level: "info",
    title: t(thorough ? "{{found}} of {{all}} rooms mapped" : "{{found}} of {{all}} rooms recognized", { found, all }),
    detail: found < all ? t("Start again to look for the others.") : null,
  };
}
