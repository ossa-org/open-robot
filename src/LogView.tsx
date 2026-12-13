import { ArrowDown, ArrowUp, Copy, Download, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { errorMessage, exportTraffic, getTraffic } from "./api";
import { pickLogPath } from "./native";
import { filterRows, KINDS, pretty, toJsonLines, toLines, toRow, type Kind, type Row } from "./traffic";

const REFRESH_MS = 400;
const ROW_HEIGHT = 26;
const SPARE_ROWS = 10;
const KEPT = 5_000;
const KEPT_PAUSED = 20_000;
const NOTE_MS = 2_000;

/**
 * Every message to and from the robot as it happens. It follows the newest one until the person
 * pauses, scrolls up or picks a message; after that nothing on the screen moves.
 */
export function LogView({ robotId }: { robotId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [kind, setKind] = useState<Kind>("All");
  const [query, setQuery] = useState("");
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const following = pausedAt === null;
  const keep = useRef(KEPT);
  keep.current = following ? KEPT : KEPT_PAUSED;

  useEffect(() => {
    let active = true;
    let timer = 0;
    let last = 0;
    const load = async () => {
      const next = await getTraffic(robotId, last).catch(() => []);
      if (!active) {
        return;
      }
      if (next.length > 0) {
        last = next[next.length - 1].seq;
        setRows((all) => [...all, ...next.map(toRow)].slice(-keep.current));
      }
      timer = window.setTimeout(() => void load(), REFRESH_MS);
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [robotId]);

  useEffect(() => {
    const element = list.current;
    if (!element) {
      return;
    }
    const watch = new ResizeObserver(() =>
      setView({ top: element.scrollTop, height: element.clientHeight }),
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!note) {
      return;
    }
    const timer = window.setTimeout(() => setNote(null), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [note]);

  const shown = useMemo(() => filterRows(rows, kind, query), [rows, kind, query]);
  const chosen = useMemo(() => shown.filter((row) => picked.has(row.seq)), [shown, picked]);
  const taken = chosen.length > 0 ? chosen : shown;
  const fresh = pausedAt === null ? 0 : shown.filter((row) => row.seq > pausedAt).length;
  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - SPARE_ROWS);
  const visible = shown.slice(first, first + Math.ceil(view.height / ROW_HEIGHT) + SPARE_ROWS * 2);

  useEffect(() => {
    if (following && list.current) {
      list.current.scrollTop = list.current.scrollHeight;
    }
  }, [following, shown, view.height]);

  const opened = chosen.length === 1 ? shown.indexOf(chosen[0]) : -1;
  useEffect(() => {
    if (opened >= 0) {
      reveal(list.current, opened);
    }
  }, [opened, view.height]);

  const pause = () => setPausedAt((at) => at ?? rows[rows.length - 1]?.seq ?? 0);

  function follow() {
    setPausedAt(null);
    setPicked(new Set());
    anchor.current = null;
  }

  function pickTo(seq: number) {
    const from = shown.findIndex((row) => row.seq === (anchor.current ?? seq));
    const to = shown.findIndex((row) => row.seq === seq);
    const [start, end] = from < to ? [from, to] : [to, from];
    setPicked(new Set(shown.slice(Math.max(start, 0), end + 1).map((row) => row.seq)));
  }

  function onRowDown(event: PointerEvent, seq: number) {
    if (event.button !== 0) {
      return;
    }
    pause();
    if (event.shiftKey && anchor.current !== null) {
      pickTo(seq);
      return;
    }
    anchor.current = seq;
    if (event.metaKey || event.ctrlKey) {
      setPicked((all) => {
        const next = new Set(all);
        if (!next.delete(seq)) {
          next.add(seq);
        }
        return next;
      });
    } else {
      setPicked((all) => (all.size === 1 && all.has(seq) ? new Set() : new Set([seq])));
    }
  }

  async function copy() {
    if (taken.length > 0) {
      await writeClipboard(toLines(taken));
      setNote(`Copied ${taken.length}`);
    }
  }

  async function save() {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const contents = toJsonLines(taken);
    const path = await pickLogPath(`Open Roomba ${stamp}.jsonl`);
    if (path) {
      await exportTraffic(path, contents)
        .then(() => setNote("Saved"))
        .catch((reason) => setNote(errorMessage(reason)));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const command = event.metaKey || event.ctrlKey;
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (command && event.key === "a") {
      pause();
      setPicked(new Set(shown.map((row) => row.seq)));
    } else if (command && event.key === "c") {
      void copy();
    } else if (event.key === "Escape") {
      setPicked(new Set());
    } else if (step && shown.length > 0) {
      pause();
      const now = chosen.length > 0 ? shown.indexOf(chosen[step < 0 ? 0 : chosen.length - 1]) : shown.length;
      const next = Math.min(shown.length - 1, Math.max(0, now + step));
      anchor.current = shown[next].seq;
      setPicked(new Set([shown[next].seq]));
      reveal(list.current, next);
    } else {
      return;
    }
    event.preventDefault();
  }

  const what = chosen.length > 0 ? `${chosen.length} selected` : "all shown";
  return (
    <section className="log" aria-label="Log">
      <div className="log-bar">
        <div>
          <button
            type="button"
            className="tool"
            title={following ? "Pause" : "Follow the newest"}
            aria-label={following ? "Pause" : "Follow the newest"}
            aria-pressed={!following}
            onClick={following ? pause : follow}
          >
            {following ? <Pause size={16} strokeWidth={1.75} /> : <Play size={16} strokeWidth={1.75} />}
          </button>
          <select aria-label="Show" value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            {KINDS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
        <div className="log-filter">
          <input
            type="search"
            className="search"
            placeholder="Filter"
            aria-label="Filter the log"
            value={query}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="log-note" role="status">
            {note ?? (chosen.length > 1 ? `${chosen.length} selected` : null)}
          </span>
        </div>
        <div>
          <button
            type="button"
            className="tool"
            title={`Copy ${what}`}
            aria-label={`Copy ${what}`}
            disabled={taken.length === 0}
            onClick={() => void copy()}
          >
            <Copy size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tool"
            title={`Export ${what}`}
            aria-label={`Export ${what}`}
            disabled={taken.length === 0}
            onClick={() => void save()}
          >
            <Download size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="log-body">
        <div
          ref={list}
          className="log-list"
          role="listbox"
          aria-label="Messages"
          aria-multiselectable="true"
          tabIndex={0}
          onKeyDown={onKeyDown}
          onWheel={(event) => event.deltaY < 0 && shown.length * ROW_HEIGHT > view.height && pause()}
          onScroll={(event) => {
            const { scrollTop: top, clientHeight: height, scrollHeight } = event.currentTarget;
            if (top < view.top && scrollHeight - height - top > ROW_HEIGHT) {
              pause();
            }
            setView({ top, height });
          }}
        >
          <div style={{ height: shown.length * ROW_HEIGHT }}>
            <div style={{ transform: `translateY(${first * ROW_HEIGHT}px)` }}>
              {visible.map((row) => (
                <div
                  key={row.seq}
                  role="option"
                  className="log-row"
                  data-source={row.source}
                  data-topic={row.topic}
                  aria-selected={picked.has(row.seq)}
                  onPointerDown={(event) => onRowDown(event, row.seq)}
                  onPointerEnter={(event) => event.buttons === 1 && anchor.current !== null && pickTo(row.seq)}
                >
                  <time>{row.time}</time>
                  <Direction source={row.source} />
                  <span>{row.name}</span>
                  <span>{row.summary}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="log-empty">{rows.length === 0 ? "Nothing said yet" : "No match"}</p>
        ) : null}
        {fresh > 0 ? (
          <button type="button" className="push log-fresh" onClick={follow}>
            {fresh} new
          </button>
        ) : null}
      </div>

      {chosen.length === 1 ? (
        <div className="log-full">
          <p>{chosen[0].topic}</p>
          <pre>{pretty(chosen[0].payload)}</pre>
        </div>
      ) : null}
    </section>
  );
}

function Direction({ source }: { source: Row["source"] }) {
  if (source === "session") {
    return <i aria-label="Session" />;
  }
  return source === "sent" ? (
    <ArrowUp size={13} strokeWidth={2} aria-label="Sent" />
  ) : (
    <ArrowDown size={13} strokeWidth={2} aria-label="Received" />
  );
}

function reveal(list: HTMLDivElement | null, index: number) {
  if (!list) {
    return;
  }
  const top = index * ROW_HEIGHT;
  if (top < list.scrollTop) {
    list.scrollTop = top;
  } else if (top + ROW_HEIGHT > list.scrollTop + list.clientHeight) {
    list.scrollTop = top + ROW_HEIGHT - list.clientHeight;
  }
}

/** Not every system lets a window use the clipboard directly, so there is the older way too. */
async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const field = document.createElement("textarea");
    const focused = document.activeElement as HTMLElement | null;
    field.value = text;
    field.style.cssText = "position:fixed;opacity:0";
    document.body.append(field);
    field.select();
    document.execCommand("copy");
    field.remove();
    focused?.focus();
  }
}
