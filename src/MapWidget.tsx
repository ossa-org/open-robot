import { host } from "#host";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getDashboard, getLayout, getRuns } from "./api";
import { FloorMap } from "./FloorMap";
import { NO_LAYOUT, type Layout } from "./layout";
import { mood, motion, robotName, runsOnMap, statusText, tone } from "./model";
import { lookOf } from "./robot/looks";
import type { Dashboard, Run } from "./types";
import { t } from "./words";

const INSET = { top: 14, bottom: 14, side: 14 };
const STATUS_INSET = { ...INSET, bottom: 56 };

/** What a person chose for the widget. Each has the default of the plugin's own description. */
export type MapConfig = { look?: "model" | "plan"; walls?: boolean; drives?: boolean; status?: boolean };

/** The map on a dashboard of Open Home. It shows and does not take a tap. */
export function MapWidget({ robotId, config, isSmall }: { robotId: string; config: MapConfig; isSmall: boolean }) {
  const { look = "model", walls = true, drives = true, status = true } = config;
  const [dashboard, setDashboard] = useState<Dashboard>();
  const [runs, setRuns] = useState<Run[]>([]);
  const [layout, setLayout] = useState<Layout>(NO_LAYOUT);
  const live = dashboard?.run ?? null;
  const mapId = dashboard?.mapId ?? null;

  const refresh = useCallback(async () => {
    const next = await getDashboard(robotId).catch(() => undefined);
    if (next) {
      setDashboard(next);
    }
  }, [robotId]);

  useEffect(() => {
    void refresh();
    return host.onRobotChanged((changed) => {
      if (changed === null || changed === robotId) {
        void refresh();
      }
    });
  }, [robotId, refresh]);

  useEffect(() => {
    getRuns(robotId).then(setRuns, () => undefined);
  }, [robotId, live?.id]);

  const layoutMap = mapId ?? runs.find((run) => run.mapId !== null)?.mapId ?? null;
  useEffect(() => {
    getLayout(robotId, layoutMap).then(setLayout, () => undefined);
  }, [robotId, layoutMap]);

  const { past, current } = useMemo(() => runsOnMap(runs, live, mapId), [runs, live, mapId]);
  const hasMap = past.length + current.length > 0;

  return (
    <div className="map-widget">
      {hasMap ? (
        <FloorMap
          past={past}
          current={current}
          pose={dashboard?.pose ?? null}
          docked={dashboard?.phase === "docked"}
          mood={mood(dashboard)}
          motion={motion(dashboard)}
          look={lookOf(dashboard?.modelSku ?? null)}
          empties={dashboard?.supplies.some(({ id }) => id === "bag") ?? false}
          layout={layout}
          onLayout={() => undefined}
          held
          cleanable={[]}
          onClean={() => undefined}
          fixed={{ flat: look === "plan", walls: walls && !isSmall, heated: drives, inset: status ? STATUS_INSET : INSET }}
        />
      ) : dashboard ? (
        <div className="welcome">
          <p>{t("No map yet")}</p>
        </div>
      ) : null}
      {status && dashboard ? (
        <footer>
          <strong>{robotName(dashboard.robot)}</strong>
          <span className="status" data-tone={tone(dashboard)}>
            {statusText(dashboard)}
          </span>
        </footer>
      ) : null}
    </div>
  );
}

/** Reads what Open Home asks for in the address, or nothing when it wants the whole interface. */
export function widgetAsked(search: string): { robotId: string; config: MapConfig; isSmall: boolean } | null {
  const asked = new URLSearchParams(search);
  const robotId = asked.get("robot");
  if (asked.get("widget") !== "map" || !robotId) {
    return null;
  }
  let config: MapConfig = {};
  try {
    config = (JSON.parse(asked.get("config") ?? "{}") as MapConfig | null) ?? {};
  } catch {
    config = {};
  }
  return { robotId, config, isSmall: asked.get("size") === "small" };
}
