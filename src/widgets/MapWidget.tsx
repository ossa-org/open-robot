import { useEffect, useMemo, useState } from "react";
import { getLayout } from "../api";
import { FloorMap } from "../FloorMap";
import { NO_LAYOUT, type Layout } from "../layout";
import { mood, motion, robotName, runsOnMap } from "../model";
import { lookOf } from "../robot/looks";
import { t } from "../words";
import type { WidgetSize } from "./asked";
import { areaOf, squareMetres } from "./cleanings";
import { Remote } from "./Remote";
import { batteryText, Status } from "./Status";
import { useCommands, useRobot, useRuns } from "./useRobot";

const INSET = { top: 14, bottom: 14, side: 14 };
/** A plan has its lengths around it. */
const PLAN_INSET = { top: 36, bottom: 36, side: 36 };
const STATUS_ROOM = 42;

function insetOf(isPlan: boolean, hasStatus: boolean) {
  const inset = isPlan ? PLAN_INSET : INSET;
  return hasStatus ? { ...inset, bottom: inset.bottom + STATUS_ROOM } : inset;
}

/** What a person chose for the map. Each has the default of the plugin's own description. */
export type MapConfig = { look?: "model" | "plan"; walls?: boolean; names?: boolean; drives?: boolean; status?: boolean };

/** The map on a dashboard of Open Home. The large one has the buttons of the robot under it. */
export function MapWidget({ robotId, config, size }: { robotId: string; config: MapConfig; size: WidgetSize }) {
  const { look = "model", walls = true, names = false, drives = true, status = false } = config;
  const dashboard = useRobot(robotId);
  const { pending, problem, send } = useCommands(robotId);
  const [layout, setLayout] = useState<Layout>(NO_LAYOUT);
  const live = dashboard?.run ?? null;
  const mapId = dashboard?.mapId ?? null;
  const runs = useRuns(robotId, live);
  const isLarge = size === "large";

  const layoutMap = mapId ?? runs.find((run) => run.mapId !== null)?.mapId ?? null;
  useEffect(() => {
    getLayout(robotId, layoutMap).then(setLayout, () => undefined);
  }, [robotId, layoutMap]);

  const { past, current } = useMemo(() => runsOnMap(runs, live, mapId), [runs, live, mapId]);
  if (!dashboard) {
    return null;
  }
  const more = isLarge ? [live && squareMetres(areaOf(live)), batteryText(dashboard)] : [];
  const about = isLarge || status ? (
    <div className="words">
      <strong>{robotName(dashboard.robot)}</strong>
      <Status dashboard={dashboard} problem={problem} more={more} />
    </div>
  ) : null;

  return (
    <div className="map-widget" data-size={size} data-look={look}>
      {isLarge ? about : null}
      <div className="map-place">
        {past.length + current.length > 0 ? (
          <FloorMap
            past={past}
            current={current}
            pose={dashboard.pose}
            docked={dashboard.phase === "docked"}
            mood={mood(dashboard)}
            motion={motion(dashboard)}
            look={lookOf(dashboard.modelSku)}
            empties={dashboard.supplies.some(({ id }) => id === "bag")}
            layout={layout}
            onLayout={() => undefined}
            held
            cleanable={[]}
            onClean={() => undefined}
            fixed={{
              flat: look === "plan",
              walls: walls && size !== "small",
              names: isLarge || names,
              heated: drives,
              inset: insetOf(look === "plan", status && !isLarge),
            }}
          />
        ) : (
          <div className="welcome">
            <p>{t("No map yet")}</p>
          </div>
        )}
      </div>
      {isLarge ? <Remote dashboard={dashboard} pending={pending} onCommand={(command) => void send(command)} /> : <footer>{about}</footer>}
    </div>
  );
}
