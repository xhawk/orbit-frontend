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

Sama malli kuin test-service:

1. `.github/workflows/deploy.yml` buildaa imagen jokaisesta `main`-haaran pushista ja puskee sen GHCR:ään (`ghcr.io/xhawk/orbit-frontend:latest` ja `:sha`), minkä jälkeen deploy-jobi ajaa SSH:lla dev-platformilla `/opt/apps/orbit-frontend/deploy.sh`.
2. Dev-platformilla `/opt/apps/orbit-frontend/` sisältää `compose.yaml` (verkko `caddy_proxy`, docker.sock mountattuna), `.env` (GHCR-tunnukset) ja `deploy.sh` (pull + up + health check + rollback).
3. Caddy reitittää osoitteen `orbit.home.arpa` konttiin: `/etc/caddy/conf.d/orbit.caddy` → `reverse_proxy orbit-frontend:8080`.
