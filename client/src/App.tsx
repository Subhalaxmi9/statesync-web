import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { nanoid } from "nanoid";
import { useStore } from "./store";
import { applyEvent, computeEstimate, initialState } from "./reducer";
import { detectConflicts, type Conflict } from "./conflicts";
import type {
  AppEvent,
  DashboardState,
  ResumeInfo,
  Role,
  Stage,
  View,
  Widget,
  WidgetType,
} from "./types";

const STAGES: { id: Stage; label: string }[] = [
  { id: "data", label: "Data" },
  { id: "widgets", label: "Widgets" },
  { id: "configure", label: "Configure" },
  { id: "review", label: "Review" },
];
const TYPES: WidgetType[] = ["chart", "table", "kpi"];
const KIND_LABEL: Record<WidgetType, string> = {
  chart: "Chart",
  table: "Table",
  kpi: "KPI",
};
const VIEWS: { id: View; label: string }[] = [
  { id: "canvas", label: "Canvas" },
  { id: "preview", label: "Preview" },
  { id: "settings", label: "Settings" },
];
const ROLES: { id: Role; label: string; desc: string }[] = [
  {
    id: "editor",
    label: "Editor",
    desc: "Edit the dashboard, add and remove widgets, change values and publish.",
  },
  {
    id: "viewer",
    label: "Viewer",
    desc: "Look around, select widgets and switch views. Editing and publishing are turned off.",
  },
];

const NO_EDIT = "Viewers can't make changes. Switch to Editor in Settings.";

const DEVICE_COLORS = [
  "#3d4bff",
  "#0e9f8e",
  "#d6336c",
  "#e8590c",
  "#7c3aed",
  "#5c940d",
];

/* ---------- Icons ---------- */
const ICONS = {
  plus: "M12 5v14M5 12h14",
  x: "M18 6 6 18M6 6l12 12",
  check: "M20 6 9 17l-5-5",
  alert:
    "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  offline: "M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.7M12 20h.01",
  sync: "M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M18 2v4h-4M6 22v-4h4",
  chart: "M3 3v18h18M7 14v4M12 9v9M17 5v13",
  table: "M3 5h18v14H3zM3 10h18M9 10v9",
  kpi: "M3 17l6-6 4 4 8-8M15 7h6v6",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
} as const;
type IconName = keyof typeof ICONS;

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function BrandMark() {
  return (
    <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="6" width="16" height="16" rx="4" fill="#3d4bff" />
      <rect
        x="10"
        y="6"
        width="16"
        height="16"
        rx="4"
        fill="#3d4bff"
        fillOpacity="0.4"
      />
    </svg>
  );
}

/* ---------- Helpers ---------- */
function seeded(id: string) {
  let s = 0;
  for (const c of id) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomValue() {
  return Math.round((10 + Math.random() * 90) * 10) / 10;
}

function toNumber(v: string, min = 0, max = 1_000_000) {
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
}
function describeEvent(e: AppEvent): string {
  switch (e.type) {
    case "NAME_EDITED":
      return "Renamed the dashboard";
    case "NOTE_EDITED":
      return "Edited the note";
    case "STAGE_CHANGED":
      return `Moved to ${e.payload.stage}`;
    case "WIDGET_ADDED":
      return `Added ${e.payload.widget.title}`;
    case "WIDGET_REMOVED":
      return "Removed a widget";
    case "WIDGET_SELECTED":
      return e.payload.id ? "Selected a widget" : "Cleared the selection";
    case "WIDGET_VALUE_EDITED":
      return `Set a widget value to ${e.payload.value}`;
    case "ASSUMPTION_EDITED":
      return `Set growth to ${e.payload.growthPct}%`;
    case "VIEW_CHANGED":
      return `Opened ${e.payload.view}`;
    case "ROLE_CHANGED":
      return `Switched role to ${e.payload.role}`;
    case "PUBLISH_STARTED":
      return "Started publishing";
    case "PUBLISH_CANCELLED":
      return "Cancelled publishing";
    case "UI_CONTEXT":
      return e.payload.focus
        ? `Focused the ${e.payload.focus} field`
        : "Scrolled the page";
  }
}

/* ---------- Text field that commits one event per pause in typing ---------- */
function SyncedField({
  id,
  value,
  onCommit,
  multiline,
  className,
  label,
  readOnly,
  numeric,
}: {
  id: string;
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  className?: string;
  label?: string;
  readOnly?: boolean;
  numeric?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const commit = (v: string) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    onCommit(v);
    setDraft(null);
  };

  const change = (v: string) => {
    setDraft(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(v), 600);
  };

  const onBlur = () => {
    if (draft !== null) commit(draft);
  };

  const shown = draft ?? value;

  return multiline ? (
    <textarea
      id={id}
      className={className}
      aria-label={label}
      value={shown}
      rows={3}
      readOnly={readOnly}
      onChange={(e) => change(e.target.value)}
      onBlur={onBlur}
    />
  ) : (
    <input
      id={id}
      className={className}
      aria-label={label}
      value={shown}
      readOnly={readOnly}
      inputMode={numeric ? "decimal" : undefined}
      onChange={(e) => change(e.target.value)}
      onBlur={onBlur}
    />
  );
}

/* ---------- Widget preview ---------- */
function WidgetPreview({ widget }: { widget: Widget }) {
  const rand = seeded(widget.id);

  if (widget.type === "chart") {
    const bars = Array.from({ length: 7 }, () => 20 + rand() * 80);
    return (
      <svg
        className="preview"
        viewBox="0 0 140 64"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {bars.map((h, i) => (
          <rect
            key={i}
            className="bar"
            x={i * 20 + 3}
            y={64 - h * 0.62}
            width="14"
            height={h * 0.62}
            rx="3"
          />
        ))}
      </svg>
    );
  }

  if (widget.type === "table") {
    return (
      <div className="preview table-preview" aria-hidden="true">
        {Array.from({ length: 4 }, (_, r) => (
          <div className="row" key={r}>
            {[0, 1, 2].map((c) => (
              <span key={c} style={{ width: `${30 + rand() * 70}%` }} />
            ))}
          </div>
        ))}
      </div>
    );
  }

  const value = (rand() * 90 + 10).toFixed(1);
  const delta = rand() * 18 - 4;
  return (
    <div className="preview kpi-preview" aria-hidden="true">
      <div className="kpi-value">{value}k</div>
      <div className={`kpi-delta ${delta >= 0 ? "up" : "down"}`}>
        {delta >= 0 ? "+" : ""}
        {delta.toFixed(1)}%
      </div>
    </div>
  );
}

/* ---------- Banners ---------- */
function SyncBanner({ online, pending }: { online: boolean; pending: number }) {
  const [justSynced, setJustSynced] = useState(false);
  const prev = useRef(pending);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    if (prev.current > 0 && pending === 0 && online) {
      setJustSynced(true);
      t = setTimeout(() => setJustSynced(false), 3000);
    }
    prev.current = pending;
    return () => clearTimeout(t);
  }, [pending, online]);

  let tone: "ok" | "warn" | "bad";
  let icon: IconName;
  let text: string;
  if (!online) {
    tone = "bad";
    icon = "offline";
    text =
      pending > 0
        ? `You're offline. ${pending} change${pending > 1 ? "s are" : " is"} saved on this device and will sync when you reconnect.`
        : `You're offline. Your work is saved on this device and will sync when you reconnect.`;
  } else if (pending > 0) {
    tone = "warn";
    icon = "sync";
    text = `Syncing ${pending} change${pending > 1 ? "s" : ""}…`;
  } else if (justSynced) {
    tone = "ok";
    icon = "check";
    text = "All changes synced.";
  } else {
    return null;
  }

  return (
    <div className={`banner ${tone}`} role="status">
      <span className="b-icon">
        <Icon name={icon} size={15} />
      </span>
      <span>{text}</span>
    </div>
  );
}

function ConflictPanel({
  conflicts,
  deviceId,
  onRestore,
}: {
  conflicts: Conflict[];
  deviceId: string;
  onRestore: (c: Conflict) => void;
}) {
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("dismissedConflicts") || "[]");
    } catch {
      return [];
    }
  });

  const mine = conflicts.filter(
    (c) =>
      !dismissed.includes(c.id) &&
      (c.loserDevice === deviceId || c.winnerDevice === deviceId),
  );
  if (!mine.length) return null;

  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    localStorage.setItem("dismissedConflicts", JSON.stringify(next));
  };
  const who = (d: string) => (d === deviceId ? "You" : `Device ${d.slice(-4)}`);
  const cut = (s: string) => (s.length > 40 ? s.slice(0, 40) + "…" : s);

  return (
    <div>
      {mine.map((c) => (
        <div className="conflict" key={c.id}>
          <h4>Conflict resolved: {c.label}</h4>
          <div className="versions">
            <div className="version">
              <b>Kept, from {who(c.winnerDevice)}</b>
              <span>{cut(c.winnerValue) || "(empty)"}</span>
            </div>
            <div className="version">
              <b>Replaced, from {who(c.loserDevice)}</b>
              <span>{cut(c.loserValue) || "(empty)"}</span>
            </div>
          </div>
          <div className="conflict-actions">
            <button
              className="btn small"
              onClick={() => {
                onRestore(c);
                dismiss(c.id);
              }}
            >
              Restore replaced value
            </button>
            <button className="btn small" onClick={() => dismiss(c.id)}>
              Keep current
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ResumeBanner({
  resume,
  state,
  onResume,
  onDismiss,
}: {
  resume: ResumeInfo;
  state: DashboardState;
  onResume: () => void;
  onDismiss: () => void;
}) {
  const selected = state.widgets.find((w) => w.id === state.selectedWidgetId);
  const { total } = computeEstimate(state);
  const chips = [
    `View: ${state.view}`,
    `Stage: ${state.stage}`,
    `${state.widgets.length} widget${state.widgets.length === 1 ? "" : "s"}`,
    selected ? `Selected: ${selected.title}` : null,
    state.widgets.length > 0 ? `Estimated total ${total.toFixed(1)}k` : null,
    state.draftNote
      ? `Unsaved note, ${state.draftNote.length} characters`
      : null,
    state.publishPending ? "Publish waiting for confirmation" : null,
    `Role: ${state.role}`,
  ].filter(Boolean) as string[];

  return (
    <div className="resume">
      <h2>Pick up where you left off</h2>
      <p>
        You were editing “{state.name}” on device {resume.fromDevice.slice(-4)}.
        Last activity {new Date(resume.lastTs).toLocaleString()}, with{" "}
        {resume.changeCount} change{resume.changeCount === 1 ? "" : "s"} since
        you were last here.
      </p>
      <div className="chips">
        {chips.map((c) => (
          <span className="chip" key={c}>
            {c}
          </span>
        ))}
      </div>
      <div className="actions">
        <button className="btn light" onClick={onResume}>
          Resume
        </button>
        <button className="btn ghost" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

/* ---------- Activity timeline ---------- */
function Activity({
  events,
  deviceId,
  colorOf,
}: {
  events: AppEvent[];
  deviceId: string;
  colorOf: (id: string) => string;
}) {
  const log = useMemo(
    () =>
      [...events]
        .sort(
          (a, b) =>
            (a.serverSeq ?? Infinity) - (b.serverSeq ?? Infinity) ||
            a.lseq - b.lseq,
        )
        .reverse()
        .slice(0, 30),
    [events],
  );
  const devices = useMemo(
    () => [...new Set(events.map((e) => e.deviceId))],
    [events],
  );

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Activity</h3>
        <span className="count">{events.length}</span>
      </div>
      <div className="legend">
        {devices.map((d) => (
          <span key={d}>
            <i className="swatch" style={{ background: colorOf(d) }} />
            {d === deviceId ? "This device" : `Device ${d.slice(-4)}`}
          </span>
        ))}
      </div>
      {log.length === 0 ? (
        <p className="hint">No activity yet. Make a change to see it here.</p>
      ) : (
        <ol className="log">
          {log.map((e) => (
            <li
              key={e.id}
              style={{ "--dev": colorOf(e.deviceId) } as CSSProperties}
            >
              <i className={`node ${e.serverSeq === undefined ? "pending" : ""}`} />
              <div>
                <div>{describeEvent(e)}</div>
                <div className="who">
                  {e.serverSeq === undefined
                    ? "Waiting to sync"
                    : e.deviceId === deviceId
                      ? "You"
                      : `Device ${e.deviceId.slice(-4)}`}
                </div>
              </div>
              <span className="seq">
                {e.serverSeq !== undefined ? `#${e.serverSeq}` : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ---------- Time-travel debug panel ---------- */
function DebugPanel({ events }: { events: AppEvent[] }) {
  const [upto, setUpto] = useState<number | null>(null);

  const ordered = useMemo(
    () =>
      events
        .filter((e) => e.serverSeq !== undefined)
        .sort((a, b) => a.serverSeq! - b.serverSeq!),
    [events],
  );
  const pending = events.length - ordered.length;
  const idx = upto === null ? ordered.length : Math.min(upto, ordered.length);

  const replayed = useMemo(
    () => ordered.slice(0, idx).reduce(applyEvent, initialState),
    [ordered, idx],
  );

  const current = idx > 0 ? ordered[idx - 1] : null;

  return (
    <details className="panel debug">
      <summary>Replay the event log</summary>
      <div className="debug-body">
        <p>
          {ordered.length} ordered events, {pending} waiting on this device.
        </p>
        <label>
          State after event{" "}
          <b>
            {idx} of {ordered.length}
          </b>
          <input
            type="range"
            min={0}
            max={ordered.length}
            value={idx}
            onChange={(e) => setUpto(Number(e.target.value))}
          />
        </label>
        <p>
          {current
            ? `Last applied: #${current.serverSeq}, ${describeEvent(current).toLowerCase()}`
            : "Initial empty state"}
        </p>
        <button className="btn small" onClick={() => setUpto(null)}>
          Jump to latest
        </button>
        <pre className="json">
          {JSON.stringify(
            {
              view: replayed.view,
              role: replayed.role,
              name: replayed.name,
              stage: replayed.stage,
              widgets: replayed.widgets.map((w) => `${w.title} = ${w.value ?? 0}`),
              growthPct: replayed.growthPct,
              estimatedTotal: Number(computeEstimate(replayed).total.toFixed(1)),
              selected: replayed.selectedWidgetId,
              note: replayed.draftNote,
              publishPending: replayed.publishPending,
            },
            null,
            2,
          )}
        </pre>
      </div>
    </details>
  );
}

/* ---------- App ---------- */
export default function App() {
  const {
    state,
    events,
    ready,
    online,
    manualOffline,
    deviceId,
    resume,
    init,
    dispatch,
    reset,
    toggleOffline,
    dismissResume,
  } = useStore();

  useEffect(() => {
    init();
  }, [init]);

  const conflicts = useMemo(() => detectConflicts(events), [events]);

  // Each device gets a stable color, ordered by when it first appeared
  const colorOf = useMemo(() => {
    const first = new Map<string, number>();
    for (const e of events) {
      const t = first.get(e.deviceId);
      if (t === undefined || e.ts < t) first.set(e.deviceId, e.ts);
    }
    const order = [...first.entries()]
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map((x) => x[0]);
    return (id: string) => {
      const i = order.indexOf(id);
      return DEVICE_COLORS[(i < 0 ? order.length : i) % DEVICE_COLORS.length];
    };
  }, [events]);

  const lastCtx = useRef("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      const a = document.activeElement?.id;
      const focus =
        a === "field-name" ? "name" : a === "field-note" ? "note" : null;
      const scrollY = Math.round(window.scrollY);
      const key = `${focus}|${scrollY}`;
      if (key === lastCtx.current) return;
      lastCtx.current = key;
      dispatch("UI_CONTEXT", { scrollY, focus });
    };
    const later = () => {
      clearTimeout(t);
      t = setTimeout(send, 1500);
    };
    window.addEventListener("scroll", later);
    document.addEventListener("focusin", later);
    document.addEventListener("focusout", later);
    return () => {
      clearTimeout(t);
      window.removeEventListener("scroll", later);
      document.removeEventListener("focusin", later);
      document.removeEventListener("focusout", later);
    };
  }, [dispatch]);

  if (!ready) return <p style={{ padding: 20 }}>Loading…</p>;

  const pendingCount = events.filter((e) => e.serverSeq === undefined).length;
  const currentStage = STAGES.findIndex((s) => s.id === state.stage);
  const can = state.role === "editor";
  const { base, total } = computeEstimate(state);

  const pillTone = !online ? "bad" : pendingCount > 0 ? "warn" : "ok";
  const pillText = !online
    ? pendingCount > 0
      ? `Offline, ${pendingCount} waiting`
      : "Offline"
    : pendingCount > 0
      ? `Syncing ${pendingCount}`
      : "All synced";

  const addWidget = (t: WidgetType) =>
    dispatch("WIDGET_ADDED", {
      widget: {
        id: nanoid(5),
        type: t,
        title: `${t} #${state.widgets.length + 1}`,
        value: randomValue(),
      },
    });

  const restore = (c: Conflict) => {
    if (c.field === "name") dispatch("NAME_EDITED", { name: c.loserValue });
    else if (c.field === "note")
      dispatch("NOTE_EDITED", { text: c.loserValue });
    else if (c.field === "stage")
      dispatch("STAGE_CHANGED", { stage: c.loserValue as Stage });
    else if (c.field === "growth")
      dispatch("ASSUMPTION_EDITED", { growthPct: Number(c.loserValue) });
    else if (c.field === "role")
      dispatch("ROLE_CHANGED", { role: c.loserValue as Role });
    else if (c.field.startsWith("value:") && c.ref)
      dispatch("WIDGET_VALUE_EDITED", { id: c.ref, value: Number(c.loserValue) });
    else if (c.field === "publish") {
      if (c.loserValue === "started") dispatch("PUBLISH_STARTED", {});
      else dispatch("PUBLISH_CANCELLED", {});
    }
  };

  const resumeNow = () => {
    if (!resume) return;
    const id =
      resume.focus === "note"
        ? "field-note"
        : resume.focus === "name"
          ? "field-name"
          : null;
    const el = id
      ? (document.getElementById(id) as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null)
      : null;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    } else if (state.selectedWidgetId) {
      document
        .getElementById("widget-" + state.selectedWidgetId)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      window.scrollTo({ top: resume.scrollY, behavior: "smooth" });
    }
    dismissResume();
  };

  return (
    <>
      <header className="topbar">
        <h1 className="brand">
          <BrandMark />
          StateSync
        </h1>
        <div className="topbar-spacer" />
        <div className={`pill ${pillTone}`} role="status">
          <span
            className={`dot ${online && pendingCount > 0 ? "pulse" : ""}`}
          />
          {pillText}
        </div>
        <button
          className="switch"
          role="switch"
          aria-checked={manualOffline}
          onClick={toggleOffline}
        >
          <span className="switch-track" />
          Simulate offline
        </button>
        <div className="device">
          Role <code>{state.role}</code>
        </div>
        <div className="device" title={deviceId}>
          <i className="swatch" style={{ background: colorOf(deviceId) }} />
          This device <code>{deviceId.slice(-4)}</code>
        </div>
      </header>

      <div className="shell">
        <main>
          <SyncBanner online={online} pending={pendingCount} />
          <ConflictPanel
            conflicts={conflicts}
            deviceId={deviceId}
            onRestore={restore}
          />
          {resume && (
            <ResumeBanner
              resume={resume}
              state={state}
              onResume={resumeNow}
              onDismiss={dismissResume}
            />
          )}

          <div className="tabs" role="tablist" aria-label="Views">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                role="tab"
                className="tab"
                aria-selected={state.view === v.id}
                onClick={() => dispatch("VIEW_CHANGED", { view: v.id })}
              >
                {v.label}
              </button>
            ))}
          </div>

          {/* ---------- Canvas view ---------- */}
          {state.view === "canvas" && (
            <>
              {!can && (
                <div className="banner info" role="status">
                  <span className="b-icon">
                    <Icon name="lock" size={14} />
                  </span>
                  <span>
                    View only. Your role is Viewer, so editing and publishing
                    are turned off. Change the role in Settings.
                  </span>
                </div>
              )}

              <SyncedField
                id="field-name"
                className="title-input"
                label="Dashboard name"
                readOnly={!can}
                value={state.name}
                onCommit={(v) => dispatch("NAME_EDITED", { name: v })}
              />

              <ol className="stepper" aria-label="Workflow stage">
                {STAGES.map((s, i) => {
                  const status =
                    i < currentStage
                      ? "done"
                      : i === currentStage
                        ? "current"
                        : "todo";
                  return (
                    <li key={s.id} className={`step ${status}`}>
                      <button
                        disabled={!can}
                        title={can ? undefined : NO_EDIT}
                        onClick={() =>
                          dispatch("STAGE_CHANGED", { stage: s.id })
                        }
                        aria-current={status === "current" ? "step" : undefined}
                      >
                        <span className="step-n">
                          {status === "done" ? (
                            <Icon name="check" size={14} />
                          ) : (
                            i + 1
                          )}
                        </span>
                        <span className="step-label">{s.label}</span>
                      </button>
                      {i < STAGES.length - 1 && (
                        <span
                          className={`step-line ${i < currentStage ? "filled" : ""}`}
                        />
                      )}
                    </li>
                  );
                })}
              </ol>

              <section className="canvas">
                <div className="canvas-head">
                  <h3>
                    Canvas
                    <span className="hint">
                      {state.widgets.length} widget
                      {state.widgets.length === 1 ? "" : "s"}
                    </span>
                  </h3>
                  <div className="add-row">
                    {TYPES.map((t) => (
                      <button
                        key={t}
                        className="btn small"
                        disabled={!can}
                        title={can ? undefined : NO_EDIT}
                        onClick={() => addWidget(t)}
                      >
                        <Icon name="plus" size={14} />
                        {KIND_LABEL[t]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="widgets">
                  {state.widgets.length === 0 && (
                    <div className="empty">
                      <b>Your canvas is empty</b>
                      Add a chart, table or KPI to start building.
                    </div>
                  )}
                  {state.widgets.map((w) => (
                    <div
                      key={w.id}
                      id={"widget-" + w.id}
                      className={`tile ${state.selectedWidgetId === w.id ? "selected" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-pressed={state.selectedWidgetId === w.id}
                      onClick={() => dispatch("WIDGET_SELECTED", { id: w.id })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          dispatch("WIDGET_SELECTED", { id: w.id });
                        }
                      }}
                    >
                      <div className="tile-head">
                        <div>
                          <div className="tile-title">{w.title}</div>
                          <div className="tile-kind">
                            <Icon name={w.type} size={13} />
                            {KIND_LABEL[w.type]}
                          </div>
                        </div>
                        {can && (
                          <button
                            className="icon-btn"
                            aria-label={`Remove ${w.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              dispatch("WIDGET_REMOVED", { id: w.id });
                            }}
                          >
                            <Icon name="x" size={14} />
                          </button>
                        )}
                      </div>
                      <WidgetPreview widget={w} />
                      <div
                        className="tile-value"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        Value
                        <SyncedField
                          id={`value-${w.id}`}
                          className="num-input"
                          label={`Value of ${w.title}`}
                          numeric
                          readOnly={!can}
                          value={String(w.value ?? 0)}
                          onCommit={(v) =>
                            dispatch("WIDGET_VALUE_EDITED", {
                              id: w.id,
                              value: toNumber(v),
                            })
                          }
                        />
                        k
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel estimate">
                <div>
                  <div className="hint">
                    Estimated total, recalculated from the event log
                  </div>
                  <div className="estimate-num">{total.toFixed(1)}k</div>
                  <div className="hint">
                    {base.toFixed(1)}k across {state.widgets.length} widget
                    {state.widgets.length === 1 ? "" : "s"}, plus{" "}
                    {state.growthPct}% growth
                  </div>
                </div>
                <label className="growth">
                  Growth assumption (%)
                  <SyncedField
                    id="field-growth"
                    className="num-input"
                    label="Growth assumption in percent"
                    numeric
                    readOnly={!can}
                    value={String(state.growthPct)}
                    onCommit={(v) =>
                      dispatch("ASSUMPTION_EDITED", {
                        growthPct: toNumber(v, -100, 1000),
                      })
                    }
                  />
                </label>
              </section>

              <div className="pair">
                <section className="panel">
                  <div className="panel-head">
                    <h3>Draft note</h3>
                    <span className="hint">Unsaved work, synced as you type</span>
                  </div>
                  <SyncedField
                    id="field-note"
                    className="note-input"
                    label="Draft note"
                    multiline
                    readOnly={!can}
                    value={state.draftNote}
                    onCommit={(v) => dispatch("NOTE_EDITED", { text: v })}
                  />
                </section>

                <section className="panel publish-panel">
                  <div className="panel-head">
                    <h3>Publish</h3>
                  </div>
                  {state.publishPending ? (
                    <>
                      <p className="publish-state">
                        <span className="dot pulse" />
                        Waiting for confirmation
                      </p>
                      <p className="hint">
                        This action is half done. Any device can pick it up.
                      </p>
                      <button
                        className="btn"
                        disabled={!can}
                        title={can ? undefined : NO_EDIT}
                        onClick={() => dispatch("PUBLISH_CANCELLED", {})}
                      >
                        Cancel publish
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="hint">
                        Start a publish, then switch devices to see a
                        half-finished action survive.
                      </p>
                      <button
                        className="btn primary"
                        disabled={!can}
                        title={can ? undefined : NO_EDIT}
                        onClick={() => dispatch("PUBLISH_STARTED", {})}
                      >
                        Start publish
                      </button>
                    </>
                  )}
                </section>
              </div>
            </>
          )}

          {/* ---------- Preview view ---------- */}
          {state.view === "preview" && (
            <section className="report">
              <h2 className="report-title">
                {state.name || "Untitled dashboard"}
              </h2>
              <p className="hint">
                Stage: {state.stage}. A read-only look at the dashboard as it
                stands now.
              </p>
              <div className="report-total">
                <span className="estimate-num">{total.toFixed(1)}k</span>
                <span className="hint">
                  estimated total, {base.toFixed(1)}k plus {state.growthPct}%
                  growth
                </span>
              </div>
              <div className="widgets">
                {state.widgets.length === 0 && (
                  <div className="empty">
                    <b>Nothing to preview yet</b>
                    Add widgets on the Canvas tab and they appear here.
                  </div>
                )}
                {state.widgets.map((w) => (
                  <div key={w.id} className="tile static">
                    <div className="tile-head">
                      <div>
                        <div className="tile-title">{w.title}</div>
                        <div className="tile-kind">
                          <Icon name={w.type} size={13} />
                          {KIND_LABEL[w.type]}
                        </div>
                      </div>
                    </div>
                    <WidgetPreview widget={w} />
                    <div className="tile-static-value">
                      {(w.value ?? 0).toFixed(1)}k
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ---------- Settings view ---------- */}
          {state.view === "settings" && (
            <div className="stack">
              <section className="panel">
                <div className="panel-head">
                  <h3>Your role</h3>
                </div>
                <p className="hint">
                  Roles control what you can change. The role is part of your
                  session, so it follows you to every device. In a production
                  app it would come from your sign-in.
                </p>
                <div className="roles">
                  {ROLES.map((r) => (
                    <button
                      key={r.id}
                      className="role"
                      aria-pressed={state.role === r.id}
                      onClick={() => dispatch("ROLE_CHANGED", { role: r.id })}
                    >
                      <b>{r.label}</b>
                      <span>{r.desc}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h3>This device</h3>
                </div>
                <p className="hint">
                  Device {deviceId}. {events.length} events stored locally,{" "}
                  {pendingCount} waiting to sync.
                </p>
              </section>
            </div>
          )}
        </main>

        <aside className="rail">
          <Activity events={events} deviceId={deviceId} colorOf={colorOf} />
          <DebugPanel events={events} />
          <button
            className="btn danger-ghost"
            onClick={reset}
            disabled={!can}
            title={can ? undefined : NO_EDIT}
          >
            Reset everything (all devices)
          </button>
        </aside>
      </div>
    </>
  );
}