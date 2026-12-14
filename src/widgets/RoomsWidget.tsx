import { t } from "../words";
import { roomIcon } from "./roomIcons";
import { roomNow, Status } from "./Status";
import { useCommands, useRobot } from "./useRobot";

const MOST = 4;

/** The rooms of a robot. A tap sends it there. */
export function RoomsWidget({ robotId, config }: { robotId: string; config: Record<string, unknown> }) {
  const dashboard = useRobot(robotId);
  const { pending, problem, send } = useCommands(robotId);
  if (!dashboard) {
    return null;
  }
  const iconOf = (id: string) => config[`room-${id}`];
  const rooms = dashboard.rooms.filter(({ id }) => iconOf(id) !== "hidden").slice(0, MOST);
  const { availableCommands: offered } = dashboard;
  const isFree = pending === null && offered.includes("start") && !offered.includes("resume");
  const now = roomNow(dashboard);
  return (
    <div className="face stack">
      {rooms.length > 0 ? (
        <div className="rooms">
          {rooms.map(({ id, name }) => {
            const Icon = roomIcon(iconOf(id), name);
            return (
              <button key={id} type="button" aria-pressed={name === now} disabled={!isFree} onClick={() => void send("start", id)}>
                <span className="badge" data-size="medium">
                  <Icon size={24} />
                </span>
                <small>{name}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <p>{t("No rooms yet")}</p>
      )}
      <Status dashboard={dashboard} problem={problem} />
    </div>
  );
}
