// Start with --lan only when guests on this network should have access.
// Only the packaged game and the room WebSocket are exposed. No directory root.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import '../src/relay.js';

function wifi() {
  const candidates = Object.entries(networkInterfaces()).flatMap(([name, routes]) =>
    routes
      .filter((ip) => !ip.internal && ip.family === 'IPv4')
      .map((ip) => ({ name, address: ip.address }))
  );
  const allowed = candidates.filter(({ address }) =>
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
  );
  return (allowed.find((a) => a.name === 'en0') || allowed[0])?.address;
}

export function createStation({ host = '127.0.0.1', port = 8174, publicURL = '', grace } = {}) {
  const broker = globalThis.createSquadBroker({ grace });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 49152, perMessageDeflate: false });
  // The portable ZIP keeps its one playable HTML at the top level.
  const portable = new URL('../zero-station-offline.html', import.meta.url);
  const home = existsSync(portable) ? portable : new URL('../dist/index.html', import.meta.url);
  const mime = new Map([
    ['/', 'text/html; charset=utf-8'],
    ['/index.html', 'text/html; charset=utf-8'],
    ['/zero-station-offline.html', 'text/html; charset=utf-8'],
    ['/station-sw.js', 'text/javascript; charset=utf-8'],
    ['/station.webmanifest', 'application/manifest+json'],
    ...[180, 192, 512].map((n) => ['/station-' + n + '.png', 'image/png']),
  ]);
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    const path = req.url.split('?')[0];
    if (!['GET', 'HEAD'].includes(req.method) || !mime.has(path)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const data = readFileSync(
        mime.get(path).startsWith('text/html') ? home : new URL('../dist' + path, import.meta.url)
      );
      res.writeHead(200, {
        'Content-Type': mime.get(path),
        'Content-Length': data.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(503).end('Run npm run build first.');
    }
  });
  const attempts = new Map();
  let base = '';
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const ip = req.socket.remoteAddress,
      now = Date.now();
    const limit = attempts.get(ip);
    if (
      req.url !== '/squad' ||
      sockets.clients.size >= 128 ||
      (limit && limit.end > now && limit.count >= 30)
    )
      return socket.destroy();
    if (!limit || limit.end <= now) attempts.set(ip, { end: now + 30000, count: 1 });
    else limit.count++;
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const connection = broker.accept({
        base,
        send(data) {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (ws.bufferedAmount > 512 * 1024) return ws.terminate();
          ws.send(data);
        },
        close: () => ws.close(),
      });
      ws.on('message', (data, binary) => (binary ? ws.close(1003) : connection.receive(data.toString())));
      ws.on('close', connection.drop);
      ws.on('error', connection.drop);
    });
  });
  let timer;
  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
      const address = host === '0.0.0.0' ? wifi() || '127.0.0.1' : host;
      base = publicURL
        ? new URL('/', publicURL).href
        : 'http://' + address + ':' + server.address().port + '/';
      timer = setInterval(() => {
        broker.tick();
        for (const [ip, limit] of attempts) if (limit.end < Date.now()) attempts.delete(ip);
      }, 1000);
      timer.unref();
      return base;
    },
    async stop() {
      clearInterval(timer);
      broker.dispose();
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const lan = process.argv.includes('--lan');
  const app = createStation({
    host: process.env.STATION_HOST || (lan ? '0.0.0.0' : '127.0.0.1'),
    port: Number(process.env.PORT || (lan ? 8180 : 8174)),
    publicURL: process.env.STATION_URL || '',
  });
  const base = await app.listen();
  console.log('零号哨站 · ' + base + '  /  ' + (lan ? '小队联机 · 仅在可信网络使用' : '本机试玩'));
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => app.stop());
}
