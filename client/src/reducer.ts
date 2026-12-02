import type { AppEvent, DashboardState } from './types';

export const initialState: DashboardState = {
  name: 'Untitled Dashboard',
  stage: 'data',
  widgets: [],
  selectedWidgetId: null,
  draftNote: '',
  publishPending: false,
};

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
    case 'NAME_EDITED':
      return { ...s, name: e.payload.name };
    case 'NOTE_EDITED':
      return { ...s, draftNote: e.payload.text };
    case 'PUBLISH_STARTED':
      return { ...s, publishPending: true };
    case 'PUBLISH_CANCELLED':
      return { ...s, publishPending: false };
    default:
      return s;
  }
}