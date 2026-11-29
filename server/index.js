// Einstiegspunkt: liefert die Webseite aus und betreibt die WebSocket-Verbindung unter /ws.
//   npm start            -> http://localhost:3000
//   PORT=8080 npm start  -> anderer Port
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { connect } from './rooms.js';
import { dataSummary } from './data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;

const MOUNTS = [
  ['/vendor/leaflet/', path.join(ROOT, 'node_modules/leaflet/dist/')],
  ['/vendor/topojson/', path.join(ROOT, 'node_modules/topojson-client/dist/')],
  ['/', path.join(ROOT, 'public/')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const gzCache = new Map();

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  for (const [prefix, dir] of MOUNTS) {
    if (!pathname.startsWith(prefix)) continue;
    const file = path.join(dir, pathname.slice(prefix.length));
    if (!file.startsWith(dir)) break;
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) continue;
      const ext = path.extname(file);
      const type = TYPES[ext] ?? 'application/octet-stream';
      const headers = { 'Content-Type': type, 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300' };
      const compressible = /text|json|javascript|svg/.test(type);
      if (compressible && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
        const key = `${file}:${stat.mtimeMs}`;
        let gz = gzCache.get(key);
        if (!gz) {
          gz = zlib.gzipSync(await fs.readFile(file));
          gzCache.set(key, gz);
        }
        res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
        return res.end(gz);
      }
      res.writeHead(200, { ...headers, 'Content-Length': stat.size });
      return res.end(await fs.readFile(file));
    } catch {
      continue;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Nicht gefunden');
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, data: dataSummary() }));
  }
  serveStatic(req, res).catch(() => {
    res.writeHead(500);
    res.end();
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  connect(ws);
});
// Verbindungen am Leben halten (Hoster trennen sonst inaktive Sockets)
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25_000).unref();

server.listen(PORT, () => {
  console.log(`Schlag den Raab läuft auf http://localhost:${PORT}`);
  console.log('Daten:', dataSummary());
});
