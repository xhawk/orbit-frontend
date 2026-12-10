# orbit-frontend

Orbit-dashboard osoitteeseen **orbit.home.arpa**. Näyttää selaimessa, mitkä sovellukset (Docker-kontit) ovat käynnissä dev-platformilla (192.168.50.28).

## Endpointit

- `GET /` → dashboard (HTML, päivittyy 10 s välein)
- `GET /api/apps` → JSON: kontit Docker-socketin kautta (`/var/run/docker.sock`)
- `GET /health` → `200 OK` + `{"status":"ok","uptime":...}`

## Paikallinen ajo

```bash
DOCKER_SOCKET=/var/run/docker.sock npm start   # kuuntelee http://0.0.0.0:8080/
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
