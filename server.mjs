import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';
import { createElectionService } from './lib/election-service.mjs';
import { loadOfficial } from './lib/official-source.mjs';
import { createV2Service, parseV2Query } from './lib/v2-service.mjs';

const root = dirname(fileURLToPath(import.meta.url));
// Read-only, independently checked 2026-11-28 sample. It remains explicitly
// stale after a restart and is replaced only by a freshly validated CEC load.
const archive = JSON.parse(readFileSync(join(root, 'artifacts/sample-response.json'), 'utf8'));
const service = createElectionService({ load: loadOfficial, archivedData: archive.data });
const v2 = createV2Service({ mayorService: service });
const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8' };
const publicFiles = new Set(['index.html', 'snapshot.json', 'taiwan-counties.geojson', 'taiwan-counties.topo.json']);

export function createApp({ electionService = service, v2Service = v2, filesRoot = root } = {}) {
  const rate = new Map();
  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return;
    }
    if (pathname === '/api/election') {
      const body = await electionService.refresh();
      const status = body.data ? 200 : 503;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (req.method === 'GET') res.end(JSON.stringify(body)); else res.end();
      return;
    }
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'GET' ? JSON.stringify({ ok: true }) : '');
      return;
    }
    if (pathname.startsWith('/api/v2/')) {
      const key = req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const bucket = rate.get(key) || { start: now, count: 0 };
      if (now - bucket.start >= 60_000) { bucket.start = now; bucket.count = 0; }
      bucket.count++;
      rate.set(key, bucket);
      if (bucket.count > 120) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' });
        res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
        return;
      }
      try {
        let body, status = 200;
        if (pathname === '/api/v2/catalog') body = await v2Service.catalog();
        else if (pathname === '/api/v2/results') {
          body = await v2Service.results(url.searchParams.get('category'), url.searchParams.get('contestId'));
          status = body.status === 'not_found' ? 404 : body.status === 'unavailable' ? 503 : 200;
        } else if (pathname === '/api/v2/search') body = await v2Service.search(parseV2Query(url));
        else { res.writeHead(404); res.end(); return; }
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'GET' ? JSON.stringify(body) : '');
      } catch (error) {
        const badInput = /^Invalid /.test(error.message);
        res.writeHead(badInput ? 400 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'GET' ? JSON.stringify({ error: badInput ? error.message : 'Official data unavailable' }) : '');
      }
      return;
    }
    if (pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (req.method === 'GET') res.end(JSON.stringify({ server: 'ok', election: electionService.result().status })); else res.end();
      return;
    }
    let name;
    try { name = decodeURIComponent(pathname === '/' ? '/index.html' : pathname).slice(1); }
    catch { res.writeHead(400); res.end(); return; }
    if (!publicFiles.has(name)) { res.writeHead(404); res.end(); return; }
    const path = resolve(join(filesRoot, name));
    if (!path.startsWith(resolve(filesRoot) + sep)) { res.writeHead(404); res.end(); return; }
    try {
      const info = await stat(path);
      if (!info.isFile()) throw new Error('not a file');
      const body = await readFile(path);
      const extension = name.slice(name.lastIndexOf('.'));
      res.writeHead(200, { 'Content-Type': types[extension] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': name === 'index.html' ? 'no-cache' : 'public, max-age=3600' });
      if (req.method === 'GET') res.end(body); else res.end();
    } catch { res.writeHead(404); res.end(); }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8000);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1-65535');
  const host = process.env.HOST || '0.0.0.0';
  const server = createApp().listen(port, host, () => {
    console.log(JSON.stringify({ event: 'listening', host, port }));
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
