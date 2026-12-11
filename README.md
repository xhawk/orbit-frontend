# orbit-frontend

Orbit-dashboard osoitteeseen **orbit.home.arpa**. Näyttää selaimessa dev-platformin (192.168.50.28) sovellukset.

## Tietolähde

- `ORBIT_API_URL` asetettu (esim. `http://100.123.237.50:8090` dev-platformilla): sovellukset haetaan **orbit-serverin** rekisteristä (`GET /api/applications`). Näkyvissä ovat vain Orbit-rekisterin sovellukset — ei kaikkia Docker-kontteja (caddy, orbit-frontend).
- `ORBIT_API_URL` tyhjä: vanha tila, kontit luetaan Docker-socketista (`/var/run/docker.sock`).

## Endpointit

- `GET /` → dashboard (HTML, päivittyy 10 s välein)
- `GET /api/apps` → JSON: sovellukset orbit-serveriltä tai Docker-socketin kautta
- `GET /health` → `200 OK` + `{"status":"ok","uptime":...}`

## Paikallinen ajo

```bash
ORBIT_API_URL=http://100.123.237.50:8090 npm start   # Orbit-serverin rekisteri (suositus)
DOCKER_SOCKET=/var/run/docker.sock npm start         # fallback: suoraan Docker-socketista
PORT=3000 npm start
```

## Docker

```bash
docker build -t orbit-frontend .
docker run -p 8080:8080 -v /var/run/docker.sock:/var/run/docker.sock:ro orbit-frontend
curl http://localhost:8080/health
```

Dockerfile käyttää samaa multi-stage rakennetta kuin test-service: `run`-vaihe on kevyt `node:20-alpine` -image joka ajaa vain `server.js`:n. Kontti tarvitsee lukuoikeuden Docker-sockettiin (`/var/run/docker.sock`, read-only), jotta se näkee dev-platformin kontit. Koska kontti ajaa `node`-käyttäjänä, compose.yaml:ssa on lisäksi `group_add: ["983"]` (hostin docker-ryhmän gid), muuten sockettiin ei pääse käsiksi.

## Deployment dev-platformille

Deploy-malli (GHCR-image → SSH → `/opt/apps/orbit-frontend/deploy.sh`, Caddy-reititys `orbit.home.arpa`) on dokumentoitu erikseen repossa **[xhawk/dev-platform](https://github.com/xhawk/dev-platform)** (ks. `docs/deployment.md`).
