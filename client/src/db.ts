import { openDB, type DBSchema } from 'idb';
import type { AppEvent } from './types';

interface Schema extends DBSchema {
  events: { key: string; value: AppEvent };
}

export const dbPromise = openDB<Schema>('statesync-v2', 1, {
  upgrade(db) {
    db.createObjectStore('events', { keyPath: 'id' });
  },
});