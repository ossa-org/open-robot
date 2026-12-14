import { host } from "#host";
import { lazy, Suspense } from "react";
import { t } from "../words";
import type { Asked } from "./asked";
import { CleaningsWidget } from "./CleaningsWidget";
import type { MapConfig } from "./MapWidget";
import { RobotWidget } from "./RobotWidget";
import { RoomsWidget } from "./RoomsWidget";

const MapWidget = lazy(async () => ({ default: (await import("./MapWidget")).MapWidget }));

/** One widget on a dashboard of Open Home. Its buttons act, and a tap anywhere else opens the robot. */
export function Widget(asked: Asked) {
  return (
    <>
      <Face {...asked} />
      <button type="button" className="face-rest" aria-label={t("Open the robot")} onClick={() => host.openRobot?.()} />
    </>
  );
}

/** Only the map loads what draws in 3D. */
function Face({ name, robotId, size, config }: Asked) {
  switch (name) {
    case "robot":
      return <RobotWidget robotId={robotId} size={size} />;
    case "cleanings":
      return <CleaningsWidget robotId={robotId} size={size} />;
    case "rooms":
      return <RoomsWidget robotId={robotId} config={config} />;
    case "map":
      return (
        <Suspense fallback={null}>
          <MapWidget robotId={robotId} size={size} config={config as MapConfig} />
        </Suspense>
      );
  }
}
