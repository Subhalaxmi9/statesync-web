export type Stage = 'data' | 'widgets' | 'configure' | 'review';
export type WidgetType = 'chart' | 'table' | 'kpi';

export interface Widget {
  id: string;
  type: WidgetType;
  title: string;
}

export interface DashboardState {
  name: string;
  stage: Stage;
  widgets: Widget[];
  selectedWidgetId: string | null;
  draftNote: string;        // unsaved work
  publishPending: boolean;  // partially completed action
}

export type EventPayloads = {
  STAGE_CHANGED: { stage: Stage };
  WIDGET_ADDED: { widget: Widget };
  WIDGET_REMOVED: { id: string };
  WIDGET_SELECTED: { id: string | null };
  NAME_EDITED: { name: string };
  NOTE_EDITED: { text: string };
  PUBLISH_STARTED: Record<string, never>;
  PUBLISH_CANCELLED: Record<string, never>;
  UI_CONTEXT: { scrollY: number; focus: 'name' | 'note' | null };
};

export type EventType = keyof EventPayloads;

export type AppEvent = {
  [K in EventType]: {
    id: string;
    deviceId: string;
    lseq: number;          
    serverSeq?: number;
    baseSeq?: number;    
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