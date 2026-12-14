import { host } from "#host";
import {
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  House,
  Info,
  LayoutGrid,
  MoreHorizontal,
  PanelLeft,
  Pause,
  Play,
  Square,
} from "lucide-react";
import type { ReactNode } from "react";
import { FloorMap } from "./FloorMap";
import type { Layout } from "./layout";
import { LogView } from "./LogView";
import { isCharging, isLoading, may, modelBeside, mood, motion, primaryCommand, robotName, statusText, tone } from "./model";
import { lookOf } from "./robot/looks";
import { RobotPicture } from "./robot/RobotPicture";
import type { View } from "./view";
import type { Command, Dashboard, Notice, PairedRobot, Run, Survey } from "./types";
import { t } from "./words";

const PRIMARY = {
  start: { label: "Clean", icon: <Play size={20} fill="currentColor" strokeWidth={0} /> },
  resume: { label: "Continue", icon: <Play size={20} fill="currentColor" strokeWidth={0} /> },
  pause: { label: "Pause", icon: <Pause size={20} fill="currentColor" strokeWidth={0} /> },
};

const VIEWS: { id: View; label: string }[] = [
  { id: "map", label: "Map" },
  { id: "robot", label: "Robot" },
  { id: "log", label: "Log" },
];

type RobotViewProps = {
  robot: PairedRobot;
  dashboard: Dashboard | undefined;
  floor: { past: Run[]; current: Run[] };
  layout: Layout;
  view: View;
  hasMap: boolean;
  pending: Command | null;
  message: Notice | null;
  finding: boolean;
  sidebarHidden: boolean;
  detailsOpen: boolean;
  onCommand: (command: Command, regionId?: string) => void;
  onLayout: (layout: Layout) => void;
  onView: (view: View) => void;
  onChooseRoom: () => void;
  onFind: (() => void) | null;
  onMenu: (() => void) | null;
  onPair: () => void;
  onToggleSidebar: () => void;
  onToggleDetails: () => void;
};

export function RobotView(props: RobotViewProps) {
  const { robot, dashboard, pending } = props;
  const sku = dashboard?.modelSku ?? robot.model;
  const online = dashboard?.link === "online";
  const look = mood(dashboard);
  const model = modelBeside(robot, dashboard);
  const { floor, view } = props;
  const notice = props.message ?? (view === "log" ? null : dashboard?.notice) ?? null;
  const primary = primaryCommand(dashboard);
  const face = PRIMARY[primary as keyof typeof PRIMARY] ?? PRIMARY.start;
  const rooms = dashboard?.rooms ?? [];
  const offers = (command: Command) => dashboard?.availableCommands.includes(command) ?? false;
  const idle = pending === null;
  const survey = dashboard?.survey ?? null;
  const choosing = rooms.length > 0 && primary === "start";
  const steers = may(robot, "control");
  const views = VIEWS.filter(({ id }) => (id !== "map" || props.hasMap) && (id !== "log" || may(robot, "manage")));
  const sides = choosing || offers("stop") || offers("dock");

  return (
    <section className="robot">
      <header className="toolbar" data-tauri-drag-region="deep">
        <div className="toolbar-lead">
          <div className="toolbar-side">
            {host.menuBar ? (
              <button
                type="button"
                className={props.sidebarHidden ? "tool tool-after-lights" : "tool"}
                title={props.sidebarHidden ? t("Show robots") : t("Hide robots")}
                aria-label={t("Robots")}
                aria-expanded={!props.sidebarHidden}
                onClick={props.onToggleSidebar}
              >
                <PanelLeft size={17} strokeWidth={1.75} />
              </button>
            ) : props.onMenu ? (
              <button type="button" className="tool" title={t("More")} aria-label={t("More")} onClick={props.onMenu}>
                <MoreHorizontal size={17} strokeWidth={1.75} />
              </button>
            ) : null}
          </div>
          <div className="toolbar-title">
            <h1>
              {robotName(robot)}
              {model ? <span className="toolbar-model"> {model}</span> : null}
            </h1>
            <p className="status" data-tone={tone(dashboard)}>
              {statusText(dashboard)}
            </p>
          </div>
        </div>
        {views.length > 1 ? (
          <div className="tabs view-switch" role="group" aria-label={t("View")}>
            {views.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={id === view} onClick={() => props.onView(id)}>
                {t(label)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="toolbar-side">
          {online && dashboard.batteryPercent !== null ? (
            <Battery percent={dashboard.batteryPercent} charging={isCharging(dashboard)} />
          ) : null}
          <button
            type="button"
            className="tool"
            title={t("Details")}
            aria-label={t("Details")}
            aria-pressed={props.detailsOpen}
            onClick={props.onToggleDetails}
          >
            <Info size={17} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      <div className="stage" data-tauri-drag-region>
        {view === "log" ? (
          <LogView key={robot.id} robotId={robot.id} />
        ) : view === "map" ? (
          <FloorMap
            key={robot.id}
            past={floor.past}
            current={floor.current}
            pose={dashboard?.pose ?? null}
            docked={dashboard?.phase === "docked"}
            mood={look}
            motion={motion(dashboard)}
            look={lookOf(sku)}
            layout={props.layout}
            onLayout={props.onLayout}
            held={survey !== null || !steers}
            cleanable={primary === "start" && idle ? rooms.map(({ id }) => Number(id)) : []}
            onClean={(number) => props.onCommand("start", String(number))}
            empties={dashboard?.supplies.some(({ id }) => id === "bag") ?? false}
          />
        ) : (
          <RobotPicture
            sku={sku}
            mood={look}
            size={380}
            motion={motion(dashboard)}
            loading={isLoading(dashboard)}
            turnable
          />
        )}
      </div>

      {survey ? (
        <div className="notice" role="status">
          <strong>
            {t(survey.thorough ? "Mapping rooms: {{found}} of {{all}}" : "Recognizing rooms: {{found}} of {{all}}", {
              found: survey.found,
              all: survey.rooms,
            })}
          </strong>
          <p>{surveyText(survey)}</p>
          {steers ? (
            <button type="button" className="push" disabled={!idle} onClick={() => props.onCommand("dock")}>
              {t("Stop")}
            </button>
          ) : null}
        </div>
      ) : null}

      {notice && !survey ? (
        <div className="notice" data-level={notice.level} role="status">
          <strong>{t(notice.title)}</strong>
          {notice.detail ? <p>{t(notice.detail)}</p> : null}
        </div>
      ) : null}

      <div className="dockbar">
        {dashboard?.link === "rejected" ? (
          may(robot, "manage") ? (
            <button type="button" className="push" onClick={props.onPair}>
              {t("Pair again")}
            </button>
          ) : null
        ) : dashboard?.link === "retrying" ? (
          props.onFind ? (
            <button type="button" className="push" disabled={props.finding} onClick={props.onFind}>
              {props.finding ? t("Looking…") : dashboard.trouble === "refusing" ? t("Try again") : t("Find robot")}
            </button>
          ) : null
        ) : !steers ? null : (
          <div className="controls">
            {choosing ? (
              <Control
                label={t("Choose a room")}
                enabled={idle}
                onClick={props.onChooseRoom}
              >
                <LayoutGrid size={19} strokeWidth={1.75} />
              </Control>
            ) : sides ? (
              <Control
                label={t("Stop")}
                enabled={idle && offers("stop")}
                busy={pending === "stop"}
                onClick={() => props.onCommand("stop")}
              >
                <Square size={16} fill="currentColor" strokeWidth={0} />
              </Control>
            ) : null}
            <Control
              main
              label={t(face.label)}
              enabled={idle && primary !== null}
              busy={pending !== null && pending in PRIMARY}
              onClick={() => primary && props.onCommand(primary)}
            >
              {face.icon}
            </Control>
            {sides ? (
              <Control
                label={t("Send to base")}
                enabled={idle && offers("dock")}
                busy={pending === "dock"}
                onClick={() => props.onCommand("dock")}
              >
                <House size={19} strokeWidth={1.75} />
              </Control>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

type ControlProps = {
  label: string;
  enabled: boolean;
  busy?: boolean;
  main?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function Control({ label, enabled, busy = false, main = false, onClick, children }: ControlProps) {
  return (
    <button
      type="button"
      className={main ? "control control-main" : "control"}
      title={label}
      aria-label={label}
      aria-busy={busy}
      disabled={!enabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Battery({ percent, charging }: { percent: number; charging: boolean }) {
  const level = percent <= 20 ? BatteryLow : percent < 80 ? BatteryMedium : BatteryFull;
  const Icon = charging && percent < 100 ? BatteryCharging : level;
  return (
    <span className="battery" data-low={percent <= 20} title={t("Battery {{percent}}%", { percent })}>
      {percent}%
      <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
    </span>
  );
}

function surveyText({ number, resting, refused, thorough }: Survey): string {
  if (refused) {
    return t("The robot refused room {{number}}", { number });
  }
  return resting ? t("Returning to the base") : t(thorough ? "Cleaning room {{number}}" : "Looking for room {{number}}", { number });
}
