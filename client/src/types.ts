export type Stage = 'data' | 'widgets' | 'configure' | 'review';
export type WidgetType = 'chart' | 'table' | 'kpi';
export type View = 'canvas' | 'preview' | 'settings';
export type Role = 'editor' | 'viewer';

export interface Widget {
  id: string;
  type: WidgetType;
  title: string;
  value?: number; // feeds the estimated total
}

export interface DashboardState {
  name: string;
  stage: Stage;
  widgets: Widget[];
  selectedWidgetId: string | null;
  draftNote: string;        // unsaved work
  publishPending: boolean;  // partially completed action
  view: View;               // navigation state
  role: Role;               // permissions
  growthPct: number;        // input to the temporary calculation
}

export type EventPayloads = {
  STAGE_CHANGED: { stage: Stage };
  WIDGET_ADDED: { widget: Widget };
  WIDGET_REMOVED: { id: string };
  WIDGET_SELECTED: { id: string | null };
  WIDGET_VALUE_EDITED: { id: string; value: number };
  NAME_EDITED: { name: string };
  NOTE_EDITED: { text: string };
  ASSUMPTION_EDITED: { growthPct: number };
  VIEW_CHANGED: { view: View };
  ROLE_CHANGED: { role: Role };
  PUBLISH_STARTED: Record<string, never>;
  PUBLISH_CANCELLED: Record<string, never>;
  UI_CONTEXT: { scrollY: number; focus: 'name' | 'note' | null };
};

export type EventType = keyof EventPayloads;

export type AppEvent = {
  [K in EventType]: {
    id: string;
    deviceId: string;
    lseq: number;          // local order on the device that created it
    serverSeq?: number;    // set once the server has ordered it
    baseSeq?: number;      // latest serverSeq this device had seen when it made the edit
    ts: number;
    type: K;
    payload: EventPayloads[K];
  };
}[EventType];

export interface ResumeInfo {
  fromDevice: string;
  lastTs: number;
  changeCount: number;
  scrollY: number;
  focus: 'name' | 'note' | null;
}