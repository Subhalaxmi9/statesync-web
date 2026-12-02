import { create } from 'zustand';
import { nanoid } from 'nanoid';
import { dbPromise } from './db';
import { applyEvent, initialState } from './reducer';
import type {
  AppEvent, DashboardState, EventPayloads, EventType, ResumeInfo,
} from './types';

const WS_URL =
  import.meta.env.VITE_WS_URL ?? `ws://${location.hostname}:8080`;
const SEEN_KEY = 'resumeSeenSeq';

function getDeviceId() {
  let id = localStorage.getItem('deviceId');
  if (!id) {
    id = 'dev-' + nanoid(6);
    localStorage.setItem('deviceId', id);
  }
  return id;
}

// State = server-ordered events, then this device's unsent events on top
function derive(events: AppEvent[]): DashboardState {
  const synced = events
    .filter((e) => e.serverSeq !== undefined)
    .sort((a, b) => a.serverSeq! - b.serverSeq!);
  const pending = events
    .filter((e) => e.serverSeq === undefined)
    .sort((a, b) => a.lseq - b.lseq);
  return [...synced, ...pending].reduce(applyEvent, initialState);
}

function maxServerSeq(events: AppEvent[]) {
  return events.reduce((m, e) => Math.max(m, e.serverSeq ?? 0), 0);
}

// Did another device change things since this device last looked?
function buildResume(events: AppEvent[], deviceId: string): ResumeInfo | null {
  const max = maxServerSeq(events);
  let seen = Number(localStorage.getItem(SEEN_KEY) || 0);
  if (seen > max) seen = 0; // server was reset

  const synced = events
    .filter((e) => e.serverSeq !== undefined)
    .sort((a, b) => a.serverSeq! - b.serverSeq!);
  const remote = synced.filter((e) => e.deviceId !== deviceId && e.serverSeq! > seen);
  const real = remote.filter((e) => e.type !== 'UI_CONTEXT');
  if (!real.length) return null;

  const last = real[real.length - 1];
  let scrollY = 0;
  let focus: ResumeInfo['focus'] = null;
  for (let i = remote.length - 1; i >= 0; i--) {
    const e = remote[i];
    if (e.type === 'UI_CONTEXT' && e.deviceId === last.deviceId) {
      scrollY = e.payload.scrollY;
      focus = e.payload.focus;
      break;
    }
  }
  return { fromDevice: last.deviceId, lastTs: last.ts, changeCount: real.length, scrollY, focus };
}

function markSeen() {
  localStorage.setItem(SEEN_KEY, String(maxServerSeq(useStore.getState().events)));
}

interface Store {
  state: DashboardState;
  events: AppEvent[];
  ready: boolean;
  online: boolean;
  manualOffline: boolean;
  deviceId: string;
  resume: ResumeInfo | null;
  init: () => Promise<void>;
  dispatch: <K extends EventType>(type: K, payload: EventPayloads[K]) => void;
  reset: () => void;
  toggleOffline: () => void;
  dismissResume: () => void;
}

let ws: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let lseq = 0;
let resumeChecked = false;
const sent = new Set<string>(); // ids already sent on the current connection

export const useStore = create<Store>((set, get) => ({
  state: initialState,
  events: [],
  ready: false,
  online: false,
  manualOffline: false,
  deviceId: getDeviceId(),
  resume: null,

  init: async () => {
    const db = await dbPromise;
    const events = await db.getAll('events');
    const mine = events.filter((e) => e.deviceId === get().deviceId);
    lseq = mine.reduce((m, e) => Math.max(m, e.lseq), 0);
    set({ events, state: derive(events), ready: true });
    window.addEventListener('offline', () => ws?.close());
    window.addEventListener('online', () => connect());
    connect();
  },

  dispatch: (type, payload) => {
    const baseSeq = maxServerSeq(get().events);
    const event = {
      id: nanoid(),
      deviceId: get().deviceId,
      lseq: ++lseq,
      baseSeq,
      ts: Date.now(),
      type,
      payload,
    } as AppEvent;
    set((s) => ({ events: [...s.events, event], state: applyEvent(s.state, event) }));
    dbPromise.then((db) => db.put('events', event));
    flush();
  },

  reset: () => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'reset' }));
    else alert('Go online first: reset clears the shared session on the server.');
  },

  toggleOffline: () => {
    const manualOffline = !get().manualOffline;
    set({ manualOffline });
    if (manualOffline) ws?.close();
    else connect();
  },

  dismissResume: () => {
    set({ resume: null });
    markSeen();
  },
}));

function connect() {
  if (useStore.getState().manualOffline) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(retry);

  const socket = new WebSocket(WS_URL);
  ws = socket;

  socket.onopen = () => {
    useStore.setState({ online: true });
    const lastServerSeq = maxServerSeq(useStore.getState().events);
    socket.send(JSON.stringify({ type: 'hello', lastServerSeq }));
    flush();
  };

  socket.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type === 'sync') {
      mergeIncoming(msg.events);
      if (!resumeChecked) {
        resumeChecked = true; // only decide once per page load
        const { events, deviceId } = useStore.getState();
        useStore.setState({ resume: buildResume(events, deviceId) });
      }
    } else if (msg.type === 'events') {
      mergeIncoming(msg.events);
    } else if (msg.type === 'reset') {
      wipeLocal();
    }
  };

  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    sent.clear();
    useStore.setState({ online: false });
    retry = setTimeout(connect, 1500);
  };

  socket.onerror = () => socket.close();
}

function flush() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const pending = useStore
    .getState()
    .events.filter((e) => e.serverSeq === undefined && !sent.has(e.id))
    .sort((a, b) => a.lseq - b.lseq);
  if (!pending.length) return;
  pending.forEach((e) => sent.add(e.id));
  ws.send(JSON.stringify({ type: 'push', events: pending }));
}

function mergeIncoming(incoming: AppEvent[]) {
  if (!incoming.length) return;
  const byId = new Map(useStore.getState().events.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e); // adopts serverSeq for our own events
  const events = [...byId.values()];
  useStore.setState({ events, state: derive(events) });
  if (resumeChecked) markSeen(); // live updates the user can see count as seen
  dbPromise.then(async (db) => {
    const tx = db.transaction('events', 'readwrite');
    incoming.forEach((e) => tx.store.put(e));
    await tx.done;
  });
}

async function wipeLocal() {
  const db = await dbPromise;
  await db.clear('events');
  sent.clear();
  lseq = 0;
  localStorage.removeItem(SEEN_KEY);
  useStore.setState({ events: [], state: initialState, resume: null });
}