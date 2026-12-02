import type { AppEvent, DashboardState } from './types';

export const initialState: DashboardState = {
  name: 'Untitled Dashboard',
  stage: 'data',
  widgets: [],
  selectedWidgetId: null,
  draftNote: '',
  publishPending: false,
  view: 'canvas',
  role: 'editor',
  growthPct: 10,
};

// A temporary calculation: derived from state, never stored
export function computeEstimate(s: DashboardState) {
  const base = s.widgets.reduce((sum, w) => sum + (w.value ?? 0), 0);
  return { base, total: base * (1 + s.growthPct / 100) };
}

export function applyEvent(s: DashboardState, e: AppEvent): DashboardState {
  switch (e.type) {
    case 'STAGE_CHANGED':
      return { ...s, stage: e.payload.stage };
    case 'WIDGET_ADDED':
      return { ...s, widgets: [...s.widgets, e.payload.widget] };
    case 'WIDGET_REMOVED':
      return {
        ...s,
        widgets: s.widgets.filter((w) => w.id !== e.payload.id),
        selectedWidgetId:
          s.selectedWidgetId === e.payload.id ? null : s.selectedWidgetId,
      };
    case 'WIDGET_SELECTED':
      return { ...s, selectedWidgetId: e.payload.id };
    case 'WIDGET_VALUE_EDITED':
      return {
        ...s,
        widgets: s.widgets.map((w) =>
          w.id === e.payload.id ? { ...w, value: e.payload.value } : w
        ),
      };
    case 'NAME_EDITED':
      return { ...s, name: e.payload.name };
    case 'NOTE_EDITED':
      return { ...s, draftNote: e.payload.text };
    case 'ASSUMPTION_EDITED':
      return { ...s, growthPct: e.payload.growthPct };
    case 'VIEW_CHANGED':
      return { ...s, view: e.payload.view };
    case 'ROLE_CHANGED':
      return { ...s, role: e.payload.role };
    case 'PUBLISH_STARTED':
      return { ...s, publishPending: true };
    case 'PUBLISH_CANCELLED':
      return { ...s, publishPending: false };
    default:
      return s;
  }
}