import { Trash2, TriangleAlert } from "lucide-react";
import { useDark } from "../dark";
import { robotName } from "../model";
import { lookIdOf } from "../robot/looks";
import type { Dashboard } from "../types";
import { t } from "../words";
import type { WidgetSize } from "./asked";
import { areaOf, squareMetres } from "./cleanings";
import { Dial } from "./Dial";
import { Remote } from "./Remote";
import { batteryText, Status } from "./Status";
import { useCommands, useRobot } from "./useRobot";

const BIN = ["The bin is full", "The base can’t empty the bin"];

/** A still picture instead of the model, because a dashboard can have many widgets. */
function Portrait({ dashboard, size }: { dashboard: Dashboard; size: number }) {
  const look = lookIdOf(dashboard.modelSku ?? dashboard.robot.model);
  const source = `./pictures/${look}-${useDark() ? "dark" : "light"}.png`;
  return <img src={source} width={size} height={size} alt={robotName(dashboard.robot)} />;
}

/** How a robot is, in as much detail as there is room for. */
export function RobotWidget({ robotId, size }: { robotId: string; size: WidgetSize }) {
  const dashboard = useRobot(robotId);
  const { pending, problem, send } = useCommands(robotId);
  if (!dashboard) {
    return null;
  }
  const name = <strong>{robotName(dashboard.robot)}</strong>;
  const percent = dashboard.link === "online" ? dashboard.batteryPercent : null;
  const warning = dashboard.notice?.level === "warning" ? dashboard.notice.title : null;

  if (size === "mini") {
    return (
      <div className="face row">
        <Dial size={52} width={5} percent={percent}>
          <b>{percent ?? "–"}</b>
        </Dial>
        <div className="words">
          {name}
          {warning ? <Warning title={warning} /> : <Status dashboard={dashboard} />}
        </div>
      </div>
    );
  }
  if (size === "small") {
    return warning ? (
      <div className="face">
        <span className="badge" data-size="large" data-tone="warning">
          {BIN.includes(warning) ? <Trash2 size={30} /> : <TriangleAlert size={30} />}
        </span>
        <div className="words">
          {name}
          <Warning title={warning} lines={2} />
        </div>
      </div>
    ) : (
      <div className="face">
        <Dial size={132} width={6} percent={percent}>
          <Portrait dashboard={dashboard} size={78} />
        </Dial>
        <div className="under">
          <Status dashboard={dashboard} more={[batteryText(dashboard)]} />
        </div>
      </div>
    );
  }
  const area = dashboard.run ? squareMetres(areaOf(dashboard.run)) : null;
  const facts = [area, percent === null ? null : t("Battery {{percent}}%", { percent })].filter(Boolean).join(", ");
  return (
    <div className="face halves">
      <Dial size={140} width={6} percent={percent}>
        <Portrait dashboard={dashboard} size={84} />
      </Dial>
      <div className="stack">
        <div className="words">
          {name}
          {warning && !problem ? <Warning title={warning} /> : <Status dashboard={dashboard} problem={problem} />}
        </div>
        <Remote dashboard={dashboard} pending={pending} onCommand={(command) => void send(command)} />
        <small>{facts}</small>
      </div>
    </div>
  );
}

function Warning({ title, lines = 1 }: { title: string; lines?: 1 | 2 }) {
  return (
    <small className="status" data-tone="warning" data-lines={lines} title={t(title)}>
      {t(title)}
    </small>
  );
}
