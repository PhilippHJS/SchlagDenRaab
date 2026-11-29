// Spielt im echten Browser mit zwei Geräten (Laptop + Handy): Raum öffnen, per Link
// beitreten, alle sechs Spiele anspielen, Neuladen von Gast und Gastgeber.
// Läuft einmal mit Direktverbindung und einmal nur über die Vermittler.
// Braucht die devDependencies (npm install) und einen installierten Chrome.
//   node test/e2e.mjs                 Bilder landen in test/shots/
//   CHROME=/pfad/zu/chrome node test/e2e.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { Aedes } from 'aedes';
import { WebSocketServer, createWebSocketStream } from 'ws';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || path.join(root, 'test', 'shots');
const WEB_PORT = 8134;
const RELAY_PORTS = [9134, 9135];
const RELAYS = RELAY_PORTS.map((port) => `ws://127.0.0.1:${port}`).join(',');
const BASE = `http://127.0.0.1:${WEB_PORT}/`;
fs.mkdirSync(shots, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const web = http
  .createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(WEB_PORT, '127.0.0.1');

// Lokale Vermittler anstelle der öffentlichen
async function startBroker(port) {
  const broker = await Aedes.createBroker();
  const server = http.createServer();
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket, req) => broker.handle(createWebSocketStream(socket), req));
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    async stop() {
      for (const socket of sockets.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => broker.close(resolve));
    },
  };
}
const brokers = [];
for (const port of RELAY_PORTS) brokers.push(await startBroker(port));

const problems = [];
const check = (ok, text) => {
  if (!ok) problems.push(text);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--no-proxy-server', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
});

async function device(label, opts) {
  const context = await browser.newContext({ locale: 'de-DE', ...opts });
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`${label}: Seitenfehler ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/WebSocket|ERR_CONNECTION|favicon/.test(msg.text())) problems.push(`${label}: ${msg.text()}`);
  });
  page.on('dialog', (d) => d.accept());
  return page;
}

const shot = async (page, name) => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
};
const turnPage = async (a, b) => ((await a.locator('.score.p0.turn').count()) ? a : b);
const waitText = (page, text, timeout = 15000) => page.getByText(text, { exact: false }).first().waitFor({ timeout });

async function pickGame(page, name, target = 1) {
  await page.locator('.game-card', { hasText: name }).click();
  await page.waitForTimeout(400);
  await page.locator('select').first().selectOption(String(target));
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /starten/ }).click();
}

async function finishRound(a, b) {
  for (const p of [a, b]) {
    const btn = p.getByRole('button', { name: /^(Weiter|Zum Ergebnis)/ });
    if (await btn.count()) await btn.first().click();
  }
}

async function run(mode) {
  const direct = mode === 'direkt';
  const extra = direct ? '' : '&direkt=0';
  console.log(`\n--- ${mode} ---`);
  const host = await device(`Gastgeber ${mode}`, { viewport: { width: 1200, height: 900 } });
  const guest = await device(`Gast ${mode}`, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  await host.goto(`${BASE}?relay=${RELAYS}${extra}`);
  await host.fill('input[placeholder="Dein Name"]', 'Phil');
  await host.getByRole('button', { name: 'Neuen Raum erstellen' }).click();
  await host.waitForSelector('.games');
  const code = new URL(host.url()).searchParams.get('raum');
  check(/^[A-Z]{5}$/.test(code ?? ''), `Raumcode ${code}`);

  const link = await host.locator('.share input').inputValue();
  check(link.includes(`raum=${code}`), 'Einladungslink enthält den Raum');
  await guest.goto(`${link}${extra}`);
  await guest.fill('input[placeholder="Dein Name"]', 'Stefan');
  await guest.getByRole('button', { name: `Raum ${code} beitreten` }).click();
  await guest.waitForSelector('.games', { timeout: 20000 });
  await host.waitForSelector('.player-card.p1:not(.empty)', { timeout: 10000 });
  check(true, 'Gast ist im Raum');
  if (direct) {
    await waitText(guest, 'Direkt verbunden', 20000).then(
      () => check(true, 'Direktverbindung steht'),
      () => check(false, 'Direktverbindung steht'),
    );
  }
  await host.waitForTimeout(1500);
  check((await host.locator('.player-card .dot.off').count()) === 0 && (await guest.locator('.player-card .dot.off').count()) === 0, 'Beide als verbunden angezeigt');
  await shot(host, `${mode}_1_lobby_host`);
  await shot(guest, `${mode}_1_lobby_guest`);

  // Schätzen bis 1
  await pickGame(guest, 'Schätzen', 1);
  await host.waitForSelector('[data-keep=guess]');
  await host.fill('[data-keep=guess]', '1000');
  await host.getByRole('button', { name: 'Abgeben' }).click();
  await guest.waitForSelector('[data-keep=guess]');
  await guest.fill('[data-keep=guess]', '2000');
  await guest.getByRole('button', { name: 'Abgeben' }).click();
  await waitText(host, 'daneben');
  await shot(guest, `${mode}_2_schaetzen_guest`);
  // Gast lädt mitten im Spiel neu
  await guest.reload();
  await waitText(guest, 'daneben', 20000).then(
    () => check(true, 'Gast nach Neuladen wieder im Spiel'),
    () => check(false, 'Gast nach Neuladen wieder im Spiel'),
  );
  await finishRound(host, guest);
  await host.waitForTimeout(800);
  await finishRound(host, guest);
  await waitText(host, 'Revanche', 15000).then(
    () => check(true, 'Schätzen: Ergebnis'),
    () => check(false, 'Schätzen: Ergebnis'),
  );
  await host.getByRole('button', { name: 'Anderes Spiel' }).click();
  await host.waitForSelector('.games');

  // Stimmt's
  await pickGame(host, "Stimmt's?", 1);
  await host.getByRole('button', { name: '✔ Stimmt' }).click();
  await guest.getByRole('button', { name: '✘ Stimmt nicht' }).click();
  await waitText(guest, 'Das stimmt');
  check(true, "Stimmt's: Auflösung");
  await shot(guest, `${mode}_3_stimmts_guest`);
  await host.getByRole('button', { name: /Abbrechen/ }).click();
  await host.waitForSelector('.games');

  // Wo liegt das?
  await host.locator('.game-card', { hasText: 'Wo liegt das?' }).click();
  await host.waitForTimeout(400);
  await host.locator('select').nth(2).selectOption('deutschland');
  await host.waitForTimeout(400);
  await host.getByRole('button', { name: /starten/ }).click();
  for (const p of [host, guest]) {
    await p.waitForSelector('.map-box .leaflet-container', { timeout: 15000 });
    await p.waitForTimeout(1200);
    const box = await p.locator('.map-box').boundingBox();
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await p.getByRole('button', { name: 'Hier liegt’s!' }).click();
  }
  await waitText(host, 'entfernt');
  check(true, 'Wo liegt das: Auflösung');
  await shot(host, `${mode}_4_karte_host`);
  await shot(guest, `${mode}_4_karte_guest`);
  await host.getByRole('button', { name: /Abbrechen/ }).click();
  await host.waitForSelector('.games');

  // Sortieren: einmal einsortieren
  await pickGame(host, 'Sortieren', 1);
  let p = await turnPage(host, guest);
  await p.locator('.chip').first().click();
  await p.locator('.slot').first().click();
  await host.waitForTimeout(800);
  check(true, 'Sortieren: Zug ausgeführt');
  await shot(guest, `${mode}_5_sortieren_guest`);
  await host.getByRole('button', { name: /Abbrechen/ }).click();
  await host.waitForSelector('.games');

  // Zuordnen: eine Verbindung
  await pickGame(host, 'Zuordnen', 1);
  p = await turnPage(host, guest);
  await p.locator('[data-side=l]').first().click();
  await p.locator('[data-side=r]').first().click();
  await host.waitForTimeout(800);
  check(true, 'Zuordnen: Zug ausgeführt');
  await shot(host, `${mode}_6_zuordnen_host`);
  await host.getByRole('button', { name: /Abbrechen/ }).click();
  await host.waitForSelector('.games');

  // Wer weiß mehr: Unsinn nennen, Gegner lehnt ab
  await pickGame(host, 'Wer weiß mehr?', 1);
  p = await turnPage(host, guest);
  const other = p === host ? guest : host;
  await p.fill('[data-keep=wwm]', 'Quatschantwort');
  await p.getByRole('button', { name: 'Nennen' }).click();
  await other.getByRole('button', { name: 'Nein, falsch' }).click();
  await waitText(host, 'Nicht genannt');
  check(true, 'Wer weiß mehr: Einspruch und Auflösung');
  await shot(other, `${mode}_7_wwm`);

  // Gastgeber lädt neu: Raum ist wieder offen, Gast kommt zurück
  await host.reload();
  await host.waitForSelector('.games', { timeout: 15000 });
  await host.waitForSelector('.player-card.p1:not(.empty)', { timeout: 30000 }).then(
    () => check(true, 'Nach Neuladen des Gastgebers ist der Gast wieder da'),
    () => check(false, 'Nach Neuladen des Gastgebers ist der Gast wieder da'),
  );
  check(new URL(host.url()).searchParams.get('raum') === code, 'Gleicher Raumcode nach Neuladen');

  // Gastgeber schließt den Raum
  await host.getByRole('button', { name: 'Raum schließen' }).click();
  await waitText(guest, 'geschlossen', 15000).then(
    () => check(true, 'Gast erfährt, dass der Raum zu ist'),
    () => check(false, 'Gast erfährt, dass der Raum zu ist'),
  );
  await host.context().close();
  await guest.context().close();
}

try {
  await run('direkt');
  await run('vermittler');
} catch (err) {
  problems.push(`Abbruch: ${err.message.split('\n')[0]}`);
  console.error(err);
}

await browser.close();
for (const b of brokers) await b.stop();
web.close();
console.log(problems.length ? `\n${problems.length} Problem(e):\n- ${problems.join('\n- ')}` : '\nAlles in Ordnung.');
process.exit(problems.length ? 1 : 0);
