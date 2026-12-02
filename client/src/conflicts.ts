import type { AppEvent } from './types';

export interface Conflict {
  id: string;
  field: string;
  label: string;
  ref?: string;
  loserDevice: string;
  loserValue: string;
  winnerDevice: string;
  winnerValue: string;
}

function describe(
  e: AppEvent
): { field: string; label: string; value: string; ref?: string } | null {
  switch (e.type) {
    case 'NAME_EDITED':
      return { field: 'name', label: 'Dashboard name', value: e.payload.name };
    case 'NOTE_EDITED':
      return { field: 'note', label: 'Note', value: e.payload.text };
    case 'STAGE_CHANGED':
      return { field: 'stage', label: 'Workflow stage', value: e.payload.stage };
    case 'PUBLISH_STARTED':
      return { field: 'publish', label: 'Publish action', value: 'started' };
    case 'PUBLISH_CANCELLED':
      return { field: 'publish', label: 'Publish action', value: 'cancelled' };
    case 'ASSUMPTION_EDITED':
      return {
        field: 'growth',
        label: 'Growth assumption',
        value: String(e.payload.growthPct),
      };
    case 'ROLE_CHANGED':
      return { field: 'role', label: 'Role', value: e.payload.role };
    case 'WIDGET_VALUE_EDITED':
      return {
        field: `value:${e.payload.id}`,
        label: 'Widget value',
        value: String(e.payload.value),
        ref: e.payload.id,
      };
    default:
      return null; // navigation, selection and widget add/remove never conflict
  }
}

export function detectConflicts(events: AppEvent[]): Conflict[] {
  const synced = events
    .filter((e) => e.serverSeq !== undefined)
    .sort((a, b) => a.serverSeq! - b.serverSeq!);

  const last = new Map<string, AppEvent>();
  const open = new Map<string, Conflict>();
  const all: Conflict[] = [];

  for (const e of synced) {
    const d = describe(e);
    if (!d) continue;

    const prev = last.get(d.field);
    const prevInfo = prev ? describe(prev) : null;

    if (
      prev && prevInfo &&
      prev.deviceId !== e.deviceId &&
      e.baseSeq !== undefined &&
      e.baseSeq < prev.serverSeq!
    ) {
      // This edit was made without knowing about prev: a true conflict
      const c: Conflict = {
        id: e.id,
        field: d.field,
        label: d.label,
        ref: d.ref,
        loserDevice: prev.deviceId,
        loserValue: prevInfo.value,
        winnerDevice: e.deviceId,
        winnerValue: d.value,
      };
      open.set(d.field, c);
      all.push(c);
    } else {
      const c = open.get(d.field);
      if (c && c.winnerDevice === e.deviceId) c.winnerValue = d.value; // same device kept editing
      else open.delete(d.field);
    }
    last.set(d.field, e);
  }

  return all.filter((c) => c.loserValue !== c.winnerValue);
}