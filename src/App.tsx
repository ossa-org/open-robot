import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { AddRobot } from "./AddRobot";
import {
  connectRobot,
  controlRobot,
  discoverRobots,
  errorMessage,
  exportRobots,
  forgetRobot,
  getDashboard,
  getRuns,
  importRobots,
  listRobots,
  renameRobot,
} from "./api";
import { BuildMap } from "./BuildMap";
import { Details } from "./Details";
import { ignoredText, robotName, runsOnMap } from "./model";
import {
  confirmExport,
  confirmForget,
  pickExportPath,
  pickImportPath,
  popupMenu,
} from "./native";
import { RobotPicture } from "./robot/RobotPicture";
import { RobotView } from "./RobotView";
import { Sidebar } from "./Sidebar";
import { Splash } from "./Splash";
import { storedView, storeView, type View } from "./view";
import type { Command, Dashboard, Notice, PairedRobot, Run } from "./types";

const MESSAGE_MS = 6000;

type Sheet = { kind: "add"; target: PairedRobot | null } | { kind: "map" } | null;

export function App() {
  const [robots, setRobots] = useState<PairedRobot[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dashboards, setDashboards] = useState<Record<string, Dashboard>>({});
  const [runs, setRuns] = useState<Run[]>([]);
  const [pending, setPending] = useState<Command | null>(null);
  const [message, setMessage] = useState<Notice | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [finding, setFinding] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [view, setView] = useState(storedView);

  const selected = robots?.find((robot) => robot.id === selectedId) ?? null;
  const dashboard = selectedId ? dashboards[selectedId] : undefined;
  const live = dashboard?.run ?? null;
  const runId = live?.id;
  const mapId = dashboard?.mapId ?? null;
  const floor = useMemo(() => runsOnMap(runs, live, mapId), [runs, live, mapId]);
  const hasMap = floor.past.length + floor.current.length > 0;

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
    const listening = listen<{ robotId: string }>("robot-changed", (event) =>
      refresh(event.payload.robotId),
    );
    return () => {
      void listening.then((stop) => stop());
    };
  }, [refresh]);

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
    if (!message) {
      return;
    }
    const timer = window.setTimeout(() => setMessage(null), MESSAGE_MS);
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
          title: "The robot isn’t on this network",
          detail: "Check that it has power and uses the same Wi‑Fi as this computer.",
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
    if (await confirmForget(robotName(robot))) {
      await forgetRobot(robot.id).catch((error) => warn(errorMessage(error)));
      await reload();
    }
  }

  async function exportAll() {
    const path = (await confirmExport()) ? await pickExportPath() : null;
    if (path) {
      await exportRobots(path).catch((error) => warn(errorMessage(error)));
    }
  }

  async function importAll() {
    const path = await pickImportPath();
    if (path) {
      await importRobots(path).catch((error) => warn(errorMessage(error)));
      await reload();
    }
  }

  const onMenuItem = useEffectEvent((id: string) => {
    const actions: Record<string, () => void> = {
      add: () => setSheet({ kind: "add", target: null }),
      import: () => void importAll(),
      export: () => void exportAll(),
      rename: () => setRenamingId(selectedId),
      map: () => dashboard?.keepsMaps && setSheet({ kind: "map" }),
      forget: () => selected && void forget(selected),
      sidebar: () => setSidebarHidden((hidden) => !hidden),
      details: () => setDetailsOpen((open) => !open),
    };
    actions[id]?.();
  });

  useEffect(() => {
    const listening = listen<string>("menu", (event) => onMenuItem(event.payload));
    return () => {
      void listening.then((stop) => stop());
    };
  }, []);

  function showRobotMenu(robot: PairedRobot) {
    void popupMenu([
      { text: "Rename…", action: () => setRenamingId(robot.id) },
      ...(dashboards[robot.id]?.keepsMaps
        ? [{ text: "Build New Map…", action: () => setSheet({ kind: "map" }) }]
        : []),
      { text: "Forget…", action: () => void forget(robot) },
    ]);
  }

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
          onMenu={showRobotMenu}
          onRename={(id, name) => void rename(id, name)}
          onAdd={() => setSheet({ kind: "add", target: null })}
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
            pending={pending}
            message={message}
            finding={finding}
            sidebarHidden={sidebarHidden}
            detailsOpen={detailsOpen}
            onCommand={(name, regionId) => void command(name, regionId)}
            onFind={() => void find()}
            onPair={() => setSheet({ kind: "add", target: selected })}
            onToggleSidebar={() => setSidebarHidden(false)}
            onToggleDetails={() => setDetailsOpen((open) => !open)}
          />
        ) : robots ? (
          <section className="welcome" data-tauri-drag-region>
            <RobotPicture sku={null} mood="calm" size={260} turnable />
            <button
              type="button"
              className="push push-main"
              onClick={() => setSheet({ kind: "add", target: null })}
            >
              Add robot
            </button>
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
