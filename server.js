'use strict';

const http = require('http');

const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const DOCKER_SOCKET = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
// Kun ORBIT_API_URL on asetettu, sovellukset haetaan Orbit Controllerin
// rekisteristä (vain rekisteröidyt sovellukset) eikä Docker-socketista.
const ORBIT_API_URL = (process.env.ORBIT_API_URL || '').replace(/\/+$/, '');

function dockerGet(path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: DOCKER_SOCKET, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('Docker API aikakatkaisu')));
    req.end();
  });
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} pv ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

// collectOrbitApps hakee sovellukset Orbit-serverin admin-API:sta
// (GET /api/applications) ja muotoilee ne samaan korttimalliin kuin
// Docker-tila. Näin näkyvissä ovat vain Orbit-rekisterin sovellukset
// (esim. test-service), eivät kaikki Docker-kontit (caddy, orbit-frontend).
async function collectOrbitApps() {
  const res = await fetch(ORBIT_API_URL + '/api/applications', {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error('Orbit API ' + ORBIT_API_URL + ' vastasi HTTP ' + res.status);
  const body = await res.json();
  const apps = (body.applications || [])
    .map((a) => {
      const running = a.status === 'running' || a.status === 'healthy' || a.status === 'succeeded';
      return {
        name: a.name,
        image: a.image,
        state: running ? 'running' : (a.status || 'unknown'),
        running,
        status: a.domain || '',
        uptimeSec: null,
        ports: [],
        labels: {},
        digest: a.current_digest || '',
      };
    })
    .sort((a, b) => (b.running - a.running) || a.name.localeCompare(b.name));
  return {
    dockerAvailable: true,
    source: 'orbit-server',
    apps,
    generatedAt: new Date().toISOString(),
  };
}

async function collectApps() {
  if (ORBIT_API_URL) return collectOrbitApps();
  const [containersRes, infoRes, versionRes] = await Promise.all([
    dockerGet('/containers/json?all=true'),
    dockerGet('/info').catch(() => null),
    dockerGet('/version').catch(() => null),
  ]);

  if (!containersRes || containersRes.status !== 200 || !Array.isArray(containersRes.data)) {
    return {
      dockerAvailable: false,
      error: 'Docker-sockettia ei saatu auki — tarkista että /var/run/docker.sock on mountattu konttiin.',
      apps: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const now = Date.now() / 1000;
  const apps = containersRes.data
    .map((c) => {
      const status = c.Status || '';
      const state = c.State || '';
      const running = state === 'running';
      let uptimeSec = null;
      if (running && typeof c.Created === 'number') uptimeSec = Math.max(0, now - c.Created);
      return {
        name: (c.Names && c.Names[0] ? c.Names[0] : `ct-${c.Id}`).replace(/^\//, ''),
        image: c.Image,
        state,
        running,
        status,
        uptimeSec,
        ports: (c.Ports || []).map((p) => ({
          privatePort: p.PrivatePort,
          publicPort: p.PublicPort || null,
          type: p.Type || 'tcp',
        })),
        labels: c.Labels || {},
      };
    })
    .sort((a, b) => (b.running - a.running) || a.name.localeCompare(b.name));

  return {
    dockerAvailable: true,
    host: infoRes && infoRes.status === 200 && infoRes.data ? {
      name: infoRes.data.Name,
      containers: infoRes.data.Containers,
      containersRunning: infoRes.data.ContainersRunning,
      containersStopped: infoRes.data.ContainersStopped,
      serverVersion: infoRes.data.ServerVersion,
    } : null,
    dockerVersion: versionRes && versionRes.status === 200 && versionRes.data ? versionRes.data.Version : null,
    apps,
    generatedAt: new Date().toISOString(),
  };
}

const PAGE = `<!DOCTYPE html>
<html lang="fi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orbit · dev-platform</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; padding: 2rem;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1200px 600px at 80% -10%, #1e2a4a 0%, #0b0f1a 55%) fixed, #0b0f1a;
    color: #e6e9f0;
  }
  header { display: flex; align-items: baseline; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.25rem; }
  h1 { font-size: 1.6rem; margin: 0; letter-spacing: 0.02em; }
  h1 .dot { color: #7aa2ff; }
  .sub { color: #9aa3b8; margin: 0 0 1.5rem; }
  .meta { margin-left: auto; color: #6b7488; font-size: 0.8rem; }
  .summary { display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1.5rem; }
  .pill {
    background: #141a2b; border: 1px solid #232c46; border-radius: 999px;
    padding: 0.35rem 0.9rem; font-size: 0.85rem; color: #c6cede;
  }
  .pill b { color: #fff; }
  .pill .ok { color: #4ade80; }
  .pill .down { color: #f87171; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1rem; }
  .card {
    background: #111726; border: 1px solid #222b45; border-radius: 14px; padding: 1rem 1.1rem;
    transition: border-color 0.2s;
  }
  .card.running { border-left: 3px solid #4ade80; }
  .card.stopped { border-left: 3px solid #f87171; opacity: 0.75; }
  .card h2 { margin: 0 0 0.2rem; font-size: 1.05rem; word-break: break-all; }
  .badge { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; border-radius: 6px; padding: 0.15rem 0.5rem; vertical-align: middle; margin-left: 0.5rem; }
  .badge.running { background: rgba(74, 222, 128, 0.15); color: #4ade80; }
  .badge.stopped { background: rgba(248, 113, 113, 0.15); color: #f87171; }
  .image { color: #8b93a9; font-size: 0.8rem; word-break: break-all; }
  .row { display: flex; justify-content: space-between; color: #9aa3b8; font-size: 0.8rem; margin-top: 0.6rem; }
  .ports { margin-top: 0.6rem; display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .port { background: #1a2238; border: 1px solid #2a3554; border-radius: 8px; padding: 0.2rem 0.55rem; font-size: 0.75rem; color: #aeb8d0; text-decoration: none; }
  .port:hover { border-color: #7aa2ff; color: #fff; }
  .warn {
    background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.4);
    color: #fca5a5; border-radius: 12px; padding: 1rem 1.2rem; margin-bottom: 1.5rem;
  }
  .empty { color: #6b7488; padding: 2rem; text-align: center; }
</style>
</head>
<body>
<header>
  <h1>orbit<span class="dot">.</span>home<span class="dot">.</span>arpa</h1>
  <span class="meta" id="meta"></span>
</header>
<p class="sub" id="sub">Dev-platformin (192.168.50.28) käynnissä olevat sovellukset</p>
<div class="summary" id="summary"></div>
<div id="warn"></div>
<div class="grid" id="grid"></div>
<script>
async function refresh() {
  try {
    const res = await fetch('/api/apps', { cache: 'no-store' });
    const data = await res.json();
    render(data);
  } catch (e) {
    document.getElementById('warn').innerHTML = '<div class="warn">API-virhe: ' + e.message + '</div>';
  }
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function render(data) {
  const meta = document.getElementById('meta');
  meta.textContent = 'päivitetty ' + new Date(data.generatedAt).toLocaleTimeString('fi-FI');
  document.getElementById('sub').textContent = data.source === 'orbit-server'
    ? 'Dev-platformin (192.168.50.28) Orbit-sovellukset — orbit-serverin rekisteri'
    : 'Dev-platformin (192.168.50.28) käynnissä olevat sovellukset — Docker-kontit';
  const warn = document.getElementById('warn');
  warn.innerHTML = data.dockerAvailable ? '' : '<div class="warn">' + esc(data.error || 'Tietolähde ei saatavilla') + '</div>';
  const running = data.apps.filter(a => a.running);
  const stopped = data.apps.filter(a => !a.running);
  document.getElementById('summary').innerHTML =
    '<span class="pill">Käynnissä: <b class="ok">' + running.length + '</b></span>' +
    '<span class="pill">Pysähtyneet: <b class="down">' + stopped.length + '</b></span>' +
    (data.host ? '<span class="pill">Isäntä: <b>' + esc(data.host.name) + '</b></span>' : '') +
    (data.dockerVersion ? '<span class="pill">Docker <b>' + esc(data.dockerVersion) + '</b></span>' : '');
  const grid = document.getElementById('grid');
  if (!data.apps.length) {
    grid.innerHTML = '<div class="empty">Ei kontteja.</div>';
    return;
  }
  grid.innerHTML = data.apps.map(a => {
    const ports = a.ports.filter(p => p.publicPort).map(p =>
      '<a class="port" href="http://' + location.hostname + ':' + p.publicPort + '" target="_blank" rel="noopener">' + p.publicPort + ' → ' + p.privatePort + '/' + esc(p.type) + '</a>'
    ).join('');
    const digest = a.digest ? ' · ' + esc(a.digest.replace(/^sha256:/, '').slice(0, 12)) : '';
    return '<div class="card ' + (a.running ? 'running' : 'stopped') + '">' +
      '<h2>' + esc(a.name) + '<span class="badge ' + (a.running ? 'running">käynnissä' : 'stopped">pysähtynyt') + '</span></h2>' +
      '<div class="image">' + esc(a.image) + digest + '</div>' +
      '<div class="row"><span>' + esc(a.status) + '</span><span>käyttöaika: ' + esc(a.running ? (a.uptimeSec != null ? Math.round(a.uptimeSec / 60) + ' min' : '–') : '–') + '</span></div>' +
      (ports ? '<div class="ports">' + ports + '</div>' : '') +
    '</div>';
  }).join('');
}
refresh();
setInterval(refresh, 10000);
</script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', uptime: process.uptime() }));
    return;
  }

  if (url.pathname === '/api/apps' && req.method === 'GET') {
    try {
      const data = await collectApps();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ dockerAvailable: false, error: String(err.message || err), apps: [] }));
    }
    return;
  }

  if (url.pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PAGE);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(`Orbit dashboard listening on http://${HOST}:${PORT}/ (${ORBIT_API_URL ? 'orbit API: ' + ORBIT_API_URL : 'docker socket: ' + DOCKER_SOCKET})`);
});
