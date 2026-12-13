import { Plus } from "lucide-react";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { mood, robotName, statusText, tone } from "./model";
import { RobotPicture } from "./robot/RobotPicture";
import type { Dashboard, PairedRobot } from "./types";

const WIDTH_KEY = "open-roomba.sidebar.width";
const MIN_WIDTH = 180;
const MAX_WIDTH = 320;
const DEFAULT_WIDTH = 220;
const KEYBOARD_STEP = 10;

type SidebarProps = {
  robots: PairedRobot[];
  dashboards: Record<string, Dashboard>;
  selectedId: string | null;
  renamingId: string | null;
  onSelect: (id: string) => void;
  onMenu: (robot: PairedRobot) => void;
  onRename: (id: string, name: string | null) => void;
  onAdd: () => void;
};

function clamp(width: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));
}

function savedWidth(): number {
  const saved = Number(window.localStorage.getItem(WIDTH_KEY));
  return saved ? clamp(saved) : DEFAULT_WIDTH;
}

export function Sidebar(props: SidebarProps) {
  const { robots, dashboards, selectedId, renamingId } = props;
  const [width, setWidth] = useState(savedWidth);

  function resize(next: number) {
    setWidth(clamp(next));
    window.localStorage.setItem(WIDTH_KEY, String(clamp(next)));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      resize(event.clientX);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowLeft: -KEYBOARD_STEP, ArrowRight: KEYBOARD_STEP };
    if (event.key in steps) {
      event.preventDefault();
      resize(width + steps[event.key]);
    }
  }

  return (
    <aside className="sidebar" style={{ width }} aria-label="Robots">
      <div className="sidebar-top" data-tauri-drag-region />
      <nav className="sidebar-list" data-tauri-drag-region>
        {robots.map((robot) => {
          const dashboard = dashboards[robot.id];
          return robot.id === renamingId ? (
            <div key={robot.id} className="sidebar-row" aria-current="true">
              <RobotPicture sku={dashboard?.modelSku ?? robot.model} mood={mood(dashboard)} size={40} />
              <RenameField
                name={robotName(robot)}
                onDone={(name) => props.onRename(robot.id, name)}
              />
            </div>
          ) : (
            <button
              key={robot.id}
              type="button"
              className="sidebar-row"
              aria-current={robot.id === selectedId}
              onClick={() => props.onSelect(robot.id)}
              onContextMenu={(event) => {
                event.preventDefault();
                props.onSelect(robot.id);
                props.onMenu(robot);
              }}
            >
              <RobotPicture sku={dashboard?.modelSku ?? robot.model} mood={mood(dashboard)} size={40} />
              <span className="sidebar-text">
                <span className="sidebar-name">{robotName(robot)}</span>
                <span className="status" data-tone={tone(dashboard)}>
                  <span className="sidebar-status">{statusText(dashboard)}</span>
                </span>
              </span>
            </button>
          );
        })}
        <button type="button" className="sidebar-row sidebar-add" onClick={props.onAdd}>
          <span className="sidebar-slot">
            <Plus size={15} strokeWidth={1.75} aria-hidden />
          </span>
          Add robot
        </button>
      </nav>
      <div
        className="sidebar-edge"
        role="separator"
        tabIndex={0}
        aria-label="Sidebar width"
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={onPointerMove}
        onDoubleClick={() => resize(DEFAULT_WIDTH)}
        onKeyDown={onKeyDown}
      />
    </aside>
  );
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(name);
  const accept = () => onDone(draft.trim() && draft.trim() !== name ? draft.trim() : null);

  return (
    <input
      className="rename"
      value={draft}
      autoFocus
      maxLength={64}
      aria-label="Robot name"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={accept}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          accept();
        } else if (event.key === "Escape") {
          onDone(null);
        }
      }}
    />
  );
}
