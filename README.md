# StateSync Web: Websites That Resume Themselves

Reconstructs a user's exact working state across devices, instead of just restoring saved data.

**Live demo:** (add your Vercel link)
**Track:** Web Development, SNH-WD-01

## The idea
Start building a dashboard on Laptop A, lose connectivity, open Tablet B, and the app says:
"You were editing Sales Dashboard at stage Configure, with 3 widgets, an unsaved note and a publish waiting for confirmation." One click puts you back in the same field.

## How it works
- **Event sourcing:** every action is an immutable event. State is derived by replaying events.
- **State capture:** events are written to IndexedDB instantly, so a crash or closed tab loses nothing.
- **Synchronization:** a WebSocket server assigns a global order (`serverSeq`) and broadcasts events. Sync is idempotent.
- **Offline/online:** a service worker caches the app shell, and unsent events queue locally and replay on reconnect.
- **Conflict resolution:** each event records `baseSeq`, the latest server event the device had seen. An edit is a true conflict only if another device changed the same field after that point. Users see what was kept and replaced, and can restore the replaced value. Edits to different things merge silently.
- **Cross-device recovery:** UI context (focused field, scroll) is recorded as events. A device that opens fresh shows a "Pick up where you left off" banner built from the reconstructed state.
- **Time-travel debugging:** a slider replays the event log to show state at any point.

## State captured
UI position, unsaved work, workflow stage, selected components, partially completed actions (publish).

## Tech
React, TypeScript, Vite, Zustand, IndexedDB (idb), Node, WebSocket (ws), Service Worker.

## Run locally
    cd server && npm install && npm start
    cd client && npm install && npm run dev
Open http://localhost:5173 in a normal window and an Incognito window to simulate two devices.

## Limitations and future work
Last-writer-wins per field (a CRDT such as Yjs would allow character-level merging), file-based event storage (swap for Postgres), no authentication yet.