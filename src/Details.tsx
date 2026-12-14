import { ChevronRight } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { changeSetting, errorMessage, getDiagnostics } from "./api";
import { may, mood, robotName } from "./model";
import { groupFields, history } from "./reported";
import { modelName } from "./robot/looks";
import { RobotPicture } from "./robot/RobotPicture";
import { choiceName, isSwitch, settingName } from "./settings";
import type { Dashboard, PairedRobot, ReportedField, Setting } from "./types";
import { t } from "./words";

const REFRESH_MS = 2000;
const SUPPLIES: Record<string, string> = {
  bag: "Base bag",
  dockTank: "Base tank",
  mopTank: "Tank",
  pad: "Pad",
};

const TABS = ["Robot", "Settings", "History", "Data"] as const;

type Tab = (typeof TABS)[number];

/** What a person may see. The raw data of a robot says a lot about a home. */
function tabsFor(robot: PairedRobot): readonly Tab[] {
  return may(robot, "manage") ? TABS : may(robot, "control") ? TABS.slice(0, 2) : TABS.slice(0, 1);
}

type DetailsProps = {
  robot: PairedRobot;
  dashboard: Dashboard | undefined;
  onRename: (name: string) => void;
};

export function Details({ robot, dashboard, onRename }: DetailsProps) {
  const tabs = tabsFor(robot);
  const [chosen, setTab] = useState<Tab>("Robot");
  const tab = tabs.includes(chosen) ? chosen : "Robot";
  const isOpen = may(robot, "manage");
  const [fields, setFields] = useState<ReportedField[]>([]);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let active = true;
    const load = () =>
      getDiagnostics(robot.id)
        .then((next) => {
          if (active) {
            setFields(next);
            setError(null);
          }
        })
        .catch((reason) => active && setError(errorMessage(reason)));
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [robot.id, isOpen]);

  const sku = dashboard?.modelSku ?? robot.model;
  const facts = [
    [t("Model"), modelName(sku)],
    [t("Number"), sku],
    [t("Address"), robot.address],
    ...(dashboard?.supplies ?? []).map((item) => [t(SUPPLIES[item.id] ?? item.id), item.label]),
    [t("Software"), dashboard?.softwareVersion?.split("+").slice(0, 2).join(" ")],
  ].filter(([, value]) => value);
  const searching = filter.trim() !== "";
  const groups = groupFields(fields, filter);
  const counters = history(fields);

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step) {
      event.preventDefault();
      const next = (tabs.indexOf(tab) + step + tabs.length) % tabs.length;
      setTab(tabs[next]);
      (event.currentTarget.children[next] as HTMLElement).focus();
    }
  };

  return (
    <aside className="details" aria-label={t("Details")} data-tauri-drag-region>
      {tabs.length > 1 ? (
        <div className="tabs" role="tablist" aria-label={t("Details")} onKeyDown={moveTab}>
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`tab-${name}`}
              aria-selected={name === tab}
              aria-controls="details-panel"
              tabIndex={name === tab ? 0 : -1}
              onClick={() => setTab(name)}
            >
              {t(name)}
            </button>
          ))}
        </div>
      ) : null}
      <div
        key={tab}
        className="details-panel"
        role="tabpanel"
        id="details-panel"
        aria-labelledby={`tab-${tab}`}
      >
        {tab === "Robot" ? (
          <>
            <RobotPicture sku={sku} mood={mood(dashboard)} size={220} turnable />
            <Facts rows={facts} />
          </>
        ) : null}
        {tab === "Settings" ? (
          <>
            {isOpen ? (
              <div className="settings">
                <NameField key={`${robot.id}-${robotName(robot)}`} name={robotName(robot)} onRename={onRename} />
              </div>
            ) : null}
            <Settings
              key={robot.id}
              robotId={robot.id}
              settings={dashboard?.settings ?? []}
              online={dashboard?.link === "online"}
            />
          </>
        ) : null}
        {tab === "History" ? (
          counters.length > 0 ? (
            <Facts rows={counters} />
          ) : (
            <p className="details-empty">{error ?? t("No data yet")}</p>
          )
        ) : null}
        {tab === "Data" ? (
          <>
            <input
              type="search"
              className="search"
              placeholder={t("Filter")}
              aria-label={t("Filter reported data")}
              value={filter}
              spellCheck={false}
              onChange={(event) => setFilter(event.target.value)}
            />
            {groups.map((group) => (
              <details key={`${group.name}-${searching}`} className="group" open={searching}>
                <summary>
                  <ChevronRight size={14} aria-hidden />
                  <span>{t(group.name)}</span>
                  <span className="group-count">{group.fields.length}</span>
                </summary>
                <dl className="fields">
                  {group.fields.map((field) => (
                    <div key={field.path}>
                      <dt>{field.path}</dt>
                      <dd>{field.value || t("empty")}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ))}
            {groups.length === 0 ? (
              <p className="details-empty">
                {error ?? (searching ? t("No match") : t("No data yet"))}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </aside>
  );
}

/** The name is kept in this app. The robot keeps the one it got in the iRobot app. */
function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState(name);
  const save = () => {
    const next = draft.trim();
    if (next && next !== name) {
      onRename(next);
    } else {
      setDraft(name);
    }
  };
  return (
    <label>
      <span>{t("Name")}</span>
      <input
        type="text"
        value={draft}
        maxLength={64}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setDraft(name);
          }
        }}
      />
    </label>
  );
}

type SettingsProps = {
  robotId: string;
  settings: Setting[];
  online: boolean;
};

/** A change shows at once, and goes back when the robot does not confirm it. */
function Settings({ robotId, settings, online }: SettingsProps) {
  const [asked, setAsked] = useState<{ id: string; value: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function change(setting: Setting, value: string) {
    setAsked({ id: setting.id, value });
    setProblem(null);
    try {
      if (!(await changeSetting(robotId, setting.id, value))) {
        setProblem(t("The robot didn’t change “{{setting}}”", { setting: settingName(setting.id) }));
      }
    } catch (reason) {
      setProblem(errorMessage(reason));
    } finally {
      setAsked(null);
    }
  }

  if (settings.length === 0) {
    return (
      <p className="details-empty">{online ? t("Nothing to change") : t("Not connected")}</p>
    );
  }
  return (
    <>
      <div className="settings">
        {settings.map((setting) => {
          const value = asked?.id === setting.id ? asked.value : setting.value;
          return (
            <label key={setting.id}>
              <span>{settingName(setting.id)}</span>
              {isSwitch(setting) ? (
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  checked={value === "on"}
                  disabled={!online || asked !== null}
                  onChange={(event) => void change(setting, event.target.checked ? "on" : "off")}
                />
              ) : (
                <select
                  value={value}
                  disabled={!online || asked !== null}
                  onChange={(event) => void change(setting, event.target.value)}
                >
                  {setting.choices.includes(value) ? null : (
                    <option value={value}>{choiceName(setting, value)}</option>
                  )}
                  {setting.choices.map((choice) => (
                    <option key={choice} value={choice}>
                      {choiceName(setting, choice)}
                    </option>
                  ))}
                </select>
              )}
            </label>
          );
        })}
      </div>
      <p className="settings-problem" role="status">
        {problem}
      </p>
    </>
  );
}

function Facts({ rows }: { rows: (string | null | undefined)[][] }) {
  return (
    <dl className="facts">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
