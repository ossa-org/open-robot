import { Check } from "lucide-react";
import { useMemo } from "react";
import { locale, t } from "../words";
import type { WidgetSize } from "./asked";
import { cleaningsOf, squareMetres, weekOf, weekText, whenText } from "./cleanings";
import { useRobot, useRuns } from "./useRobot";

const DRIVING = new Set(["cleaning", "returning", "training", "paused", "recharging", "emptying", "stuck"]);
const TALLEST = 67;
const NOTHING = 4;

/** What was cleaned: the last time, or each of the last seven days. */
export function CleaningsWidget({ robotId, size }: { robotId: string; size: WidgetSize }) {
  const dashboard = useRobot(robotId);
  const live = dashboard?.run ?? null;
  const runs = useRuns(robotId, live);
  const isDriving = DRIVING.has(dashboard?.phase ?? "");
  const cleanings = useMemo(() => cleaningsOf(runs, live, isDriving), [runs, live, isDriving]);
  if (!dashboard) {
    return null;
  }
  if (size === "mini") {
    const [last] = cleanings;
    return (
      <div className="face row">
        <span className="badge">
          <Check size={22} />
        </span>
        <div className="words">
          {last ? (
            <>
              <b className="figure">{squareMetres(last.area)}</b>
              <small>{whenText(last.began)}</small>
            </>
          ) : (
            <small className="whole">{t("Not cleaned yet")}</small>
          )}
        </div>
      </div>
    );
  }
  const { days, area, times } = weekOf(cleanings);
  const most = Math.max(...days.map((day) => day.area), 1);
  return (
    <div className="face week">
      <header>
        <small>{weekText()}</small>
        <b className="figure">{squareMetres(area)}</b>
        <small>{times}×</small>
      </header>
      <ol>
        {days.map((day) => (
          <li key={day.date.getTime()} title={squareMetres(day.area)}>
            <i data-empty={day.area === 0} style={{ height: Math.max(NOTHING, (day.area / most) * TALLEST) }} />
            <small>{day.date.toLocaleDateString(locale(), { weekday: "short" })}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
