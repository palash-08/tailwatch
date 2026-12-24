# Tailwatch

Self-hosted status dashboard for the palash.pro Tailnet: HP Omen PC, Oracle Cloud VM, AWS VM, Raspberry Pi 4, OnePlus 12, and Galaxy S22.

Linux hosts are probed over SSH, or locally on the Oracle VM. Phones report Tailscale reachability only. The UI stays in demo mode until real hosts or Tailscale credentials are configured.

Repository: [github.com/palash-08/tailwatch](https://github.com/palash-08/tailwatch)

## Quick start

```bash
git clone https://github.com/palash-08/tailwatch.git
cd tailwatch
cp .env.example .env
cp config.example.yaml config.yaml
npm install
npm run build
npm test
DEMO_MODE=true npm start
```

Open `http://127.0.0.1:8787`.

For development with hot reload:

```bash
npm run dev
```

Vite serves the UI on port 5173 and proxies `/api` to the collector on 8787.

## Configuration

`config.yaml` lists the six machines. Each Linux node uses `mode: ssh` or `mode: local`. Use `local` for the Oracle Cloud VM when the dashboard runs on that machine.

Environment variables in `.env` override YAML:

| Variable | Purpose |
| --- | --- |
| `HOST` / `PORT` | Listen address, default `0.0.0.0:8787` |
| `DEMO_MODE` | `true` serves live-ticking sample telemetry |
| `PUBLIC_REDACT_IPS` | Hide Tailscale IPs and hostnames from public visitors |
| `ADMIN_TOKEN` | Bearer token for unredacted details and refresh |
| `TRUST_CLOUDFLARE_ACCESS` | Honor Cloudflare Access email only when the app is reachable solely through Access |
| `ADMIN_EMAIL` | Allowed Cloudflare Access email when `TRUST_CLOUDFLARE_ACCESS=true` |
| `TAILSCALE_API_KEY` | Tailscale API v2 access token |
| `TAILSCALE_OAUTH_CLIENT_ID` / `TAILSCALE_OAUTH_CLIENT_SECRET` | OAuth alternative |
| `TAILSCALE_TAILNET` | Tailnet name, or `-` for the default |
| `POLL_INTERVAL_MS` | Collector interval, default 10000 |
| `HISTORY_PATH` | JSON history file, default `./data/history.json` |
| `CONFIG_PATH` | YAML inventory path, default `./config.yaml` |
| `MACHINES_PATH` | Live inventory path, default `./data/machines.json` |

If the Tailscale API is unset, the collector falls back to `tailscale status --json` on the host.

Never commit `.env`, `config.yaml`, SSH private keys, or files under `data/`.

## Web Admin Panel

Set `ADMIN_TOKEN` in `.env` before using the website admin panel. If the token is missing, every admin read and write returns `503` with `ADMIN_TOKEN must be configured in .env to use the web admin panel`.

Open **Admin** in the header, or run `Manage machines (Admin)` from `⌘K`. Unlock with the token; it is stored in `sessionStorage` only. From the panel you can add, edit, reorder, test, and remove machines, discover Tailscale peers, export `machines.json`, or reset to the default six-machine seed.

Saves write `data/machines.json` atomically and hot-reload the collector. The dashboard updates over SSE with no process restart. Public visitors still see the same redaction rules: Tailscale IPs, hostnames, SSH usernames, and process command lines stay hidden when `PUBLIC_REDACT_IPS=true`.

Admin routes:

- `GET /api/admin/status`
- `GET|POST /api/admin/machines`
- `GET|PUT|PATCH|DELETE /api/admin/machines/:id`
- `POST /api/admin/machines/reorder`
- `POST /api/admin/machines/test`
- `POST /api/admin/machines/reset`
- `GET /api/admin/machines/export`
- `GET /api/admin/tailscale/discover`

Send `Authorization: Bearer $ADMIN_TOKEN` or `X-Admin-Token`.

## SSH

The collector uses OpenSSH multiplexing:

- `ControlMaster=auto`
- `ControlPersist=120s`
- `BatchMode=yes`
- `ConnectTimeout=5`

Put the dashboard user's public key on each Linux host. Unreachable machines are marked `OFFLINE` with the last successful timestamp. Other hosts keep polling.

The probe reads `/proc`, `df`, thermal zones, `systemctl`, optional `docker stats`, and `nvidia-smi` on the HP Omen PC.

## Public domain on the Oracle Cloud VM

1. Build and run the service with `deploy/tailwatch.service`.
2. Point `status.palash.pro` at the VM.
3. Install the nginx site from `deploy/nginx.conf`. Disable buffering on `/api/stream`.
4. Issue a certificate with Certbot.
5. Set `DEMO_MODE=false` after SSH and Tailscale are working.
6. Keep `PUBLIC_REDACT_IPS=true` for the public site. Unlock details with `Authorization: Bearer $ADMIN_TOKEN`.

Docker:

```bash
cp .env.example .env
cp config.example.yaml config.yaml
docker compose up --build -d
```

`mode: local` inside Docker reads the container filesystem. For host metrics on the Oracle VM, run the systemd unit instead of Docker.

## API

- `GET /api/health`
- `GET /api/snapshot`
- `GET /api/stream` (SSE)
- `GET /api/nodes/:id/history?range=15m|1h|6h|24h`
- `POST /api/refresh` (rate limited)

## Keyboard

- `⌘K` or `/` opens the command palette
- `1`–`4` focus PC, Oracle, AWS, and RPi 4
- `R` refreshes
- Escape closes the palette or node drawer
- Unlock admin details from the command palette when `ADMIN_TOKEN` is set
- Open **Admin** or `Manage machines (Admin)` to edit the live inventory
