# Putting Yaadavar on a test server (Week 10)

The test server is where staff try the portal in usability sessions. It runs with **made-up data only**.
`APP_ENV=test` shows a yellow "Test server: made-up data only" banner on every screen. It also lets an admin reset the mock data between sessions.

## What you need

- A machine the test PCs can reach. An office server, a VM or a small cloud server all work, with 1 CPU and 1 GB RAM.
- Docker with the Compose plugin.
- HTTPS. Browsers only allow **desktop notifications** on HTTPS (or `localhost`). The in-page pop-ups and sound work without it. The included Caddy container provides HTTPS.

## Steps (Docker)

```sh
cp .env.test.example .env
# edit .env:
#   SITE_ADDRESS   the domain name or office IP address staff will open
#   JWT_SECRET     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
#   DEMO_PASSWORD  a password for the demo accounts (not demo1234)
docker compose up -d --build
docker compose ps            # all three services "healthy" / "running"
curl -k https://SITE_ADDRESS/api/health
```

Open `https://SITE_ADDRESS` and sign in:

| Account | Role | Used for |
|---|---|---|
| `s.mousavi`, `a.tehrani` | staff | staff sessions |
| `n.rahimi` | manager | manager sessions, running the usability screens |
| `admin` | admin | resetting test data, staff accounts |

All accounts use the `DEMO_PASSWORD` you set. For real participants, an admin can add an account for each person under **Settings → Staff**. Do this only if you want their own name on screen; a participant code is enough for the test records.

### Certificate on the test PCs

- **Domain name** (for example `portal-test.agency.ir`, pointing at the server, ports 80/443 open): Caddy fetches a Let's Encrypt certificate itself. Nothing to install.
- **IP address or office-only name**: Caddy issues its own certificate. Browsers warn about it, and notifications stay blocked, until the test PCs trust Caddy's root certificate. Install it once on each PC:
  ```sh
  docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./yaadavar-test-root.crt
  ```
  On Windows, double-click the file, choose **Install certificate → Local machine → Trusted Root Certification Authorities**, and restart the browser.

## Without Docker

1. Install Node.js 20+ and MongoDB 7.
2. Set the values from `.env.test.example` in `.env`, plus `MONGODB_URI=mongodb://127.0.0.1:27017/yaadavar`.
3. Run `npm ci --omit=dev && npm start`, and keep it running with a Windows service, systemd or pm2.
4. Put a reverse proxy with HTTPS in front: IIS, nginx or Caddy. If the proxy runs on the same machine, keep `TRUST_PROXY=loopback`.

## Before each usability session: reset the data

Every participant should start from the same clients and the same Today list. Use one of these:

- In the portal: sign in as `admin` → **Settings → Test data**, choose *فارسی*, then **Reset test data**.
- On the server: `docker compose exec app node server/seed.js --reset --fa`

The reset keeps staff accounts, feedback reports, usability sessions and the change log. It rebuilds clients, policies, follow-ups, calls and the reminder rules. It is refused when `APP_ENV=production`.

## Settings

| Variable | Test server | Meaning |
|---|---|---|
| `APP_ENV` | `test` | `development`, `test` or `production`. Test and production refuse to start without a strong `JWT_SECRET`. |
| `JWT_SECRET` | required | 24+ random characters. Signs the sign-in tokens. |
| `DEMO_PASSWORD` | required | Password of the demo accounts when they are first created. A reset keeps existing passwords. |
| `COOKIE_SECURE` | `true` | The sign-in cookie is only sent over HTTPS. |
| `SEED_LOCALE` | `fa` | Language of the made-up clients. |
| `SEED_DEMO` | `true` | Load the mock data when the database is empty. Defaults to `false` in production. |
| `APP_TZ` | `Asia/Tehran` | Sets what "today" and alert times mean. |
| `TRUST_PROXY` | `uniquelocal` (set in compose) | Lets the per-address sign-in limit see the visitor's address behind the proxy. |

## Checking it is up

- `GET /api/health` returns `200 {"ok":true,"db":"up",…}`, or `503` when MongoDB is down. Docker uses it as the container health check, and a monitor can call it too.
- `GET /api/config` shows the environment and version, which also appear in the test banner.
- Errors are logged with a request id. The same id appears in the error message on screen ("ref …"), so a staff screenshot can be matched to the server log: `docker compose logs app | grep <ref>`.

## Updating

```sh
git pull            # or copy the new files
docker compose up -d --build app
```

Browsers check for new scripts on every page load, so staff get the new version after a refresh.

## Backup and clean-up

The test data is made up, so backups are optional. To keep feedback and usability results after testing ends:
- download them with **Feedback → Export CSV** and **Usability tests → Export CSV**;
- or use `docker compose exec mongo mongodump --archive > yaadavar-test.archive`.

`docker compose down -v` deletes everything, including the volumes.
