import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import fs from 'node:fs';

const FILE = './events.json';
const PORT = process.env.PORT || 8080;

let log = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : [];
const byId = new Map(log.map((e) => [e.id, e]));

const save = () => fs.writeFileSync(FILE, JSON.stringify(log));
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('StateSync server OK');
});

const wss = new WebSocketServer({ server });

server.listen(PORT, () =>
  console.log(`StateSync server on port ${PORT} (${log.length} events loaded)`)
);

// Keep connections alive through proxies
setInterval(() => {
  for (const c of wss.clients) if (c.readyState === 1) c.ping();
}, 25000);

wss.on('connection', (ws) => {
  console.log('client connected, total:', wss.clients.size);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'hello') {
      send(ws, { type: 'sync', events: log.slice(msg.lastServerSeq ?? 0) });
    }

    if (msg.type === 'push' && Array.isArray(msg.events)) {
      const reply = [];
      const fresh = [];
      for (const e of msg.events) {
        let stored = byId.get(e.id);
        if (!stored) {
          stored = { ...e, serverSeq: log.length + 1 };
          log.push(stored);
          byId.set(stored.id, stored);
          fresh.push(stored);
        }
        reply.push(stored);
      }
      if (fresh.length) {
        save();
        for (const c of wss.clients) if (c !== ws) send(c, { type: 'events', events: fresh });
      }
      send(ws, { type: 'events', events: reply });
    }

    if (msg.type === 'reset') {
      log = [];
      byId.clear();
      save();
      for (const c of wss.clients) send(c, { type: 'reset' });
    }
  });
});