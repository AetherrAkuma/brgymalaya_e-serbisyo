# E-Serbisyo modernization and startup

## Specification and approved deviations

React 19 / Material UI 7, Express 5, Node.js >=24.10, XAMPP MySQL (bundled database engine) and the prescribed four logical layers are retained. No Supabase or R2 account is needed. The owner approved replacing Cloudflare R2 with a local XAMPP MySQL file repository and using the existing named Cloudflare tunnel instead of temporary tunnels. This is a deviation from PDF sections 2.4.3/2.8, not a claim that Cloudflare R2 was implemented. The ten specified core tables remain; additive migration 001 adds a separate tbl_StoredFiles table with AES-256-GCM encrypted LONGBLOB data.

## Startup

Run from the repository root:
- start.bat --check: non-mutating environment and database check.
- start.bat: check dependencies, check DB, apply additive schema initialization/migrations, build React, serve the API and compiled UI on port 3000, and verify that both respond before reporting readiness.
- start.bat --dev: run the backend and separate Vite frontend at http://127.0.0.1:5173 with live reload and an API proxy; do not start a tunnel. An independently running tunnel is not stopped, and the public production UI is not served in this mode.
- start.bat --repair: reinstall each project's locked dependencies before startup.
- start.bat --migrate-assets: additionally copy and verify legacy uploads; originals intentionally remain intact.
- start.bat --local: don't launch a configured named tunnel process.
- start.bat --no-db-start: require the existing XAMPP MySQL instance to be running.

The launcher will not overwrite an existing server/.env, kill unrelated Node or cloudflared processes, apply destructive schema repair, or create temporary tunnels. If server/.env does not exist it creates a template with generated random keys and stops for database configuration. Existing encryption keys must be preserved until old data is migrated. The database is exclusively the existing XAMPP MySQL instance at 127.0.0.1:3306 (C:\xampp). A normal startup reuses it if listening or starts the bundled mysqld if that port is free; it never stops MySQL on exit. No separate MariaDB/MySQL installation is required. The XAMPP binary identifies its bundled engine as MariaDB 10.4.32; this differs from the original PDF version requirement. The installed XAMPP my.ini specifies max_allowed_packet=1M in [mysqld]; the launcher supplies 32M for a launcher-started process. If already running from XAMPP Control Panel, change the server-side setting to max_allowed_packet=32M and restart manually to support 5 MB file uploads and binary backups. --check never starts the database; use --no-db-start to require an already-running instance.

## Cloudflare

Configure the existing named tunnel's published application route:

  eserbisyo.ragetech.dev -> http://127.0.0.1:3000

There is no need for a second API hostname or quick tunnel. Requests to /api/v1 and /uploads are handled by the same application. The default deployment.env uses the above hostname and port. If cloudflared is already running leave TUNNEL_NAME empty. Otherwise copy deployment.env.example to deployment.env and explicitly set the name and optional config path. The launcher runs only that tunnel. Use your existing Cloudflare account/dashboard to configure the route; the launcher does not change DNS or tunnel settings. An external live route has not been tested.

## Internal LAN access / offline mode

For the documented split-horizon implementation, configure Technitium DNS to resolve eserbisyo.ragetech.dev to the server's LAN IP for internal clients. LAN access must use a locally trusted HTTPS reverse proxy certificate for the hostname (not a Cloudflare origin-only certificate in browsers). Keep the database on the local server. HTTPS LAN configuration and offline testing require your local DNS/proxy setup. The launcher currently exposes the app on HTTP port 3000 for the local reverse proxy/tunnel; this is not full NFR2/NFR5 compliance.

## Database files

New private files are encrypted and persisted in the database; no paid storage. New public announcement images are database-backed too. Legacy files remain readable. Run the migration command after backup for existing assets. Allocate sufficient database storage, max_allowed_packet and backup capacity. Local backup archives must be copied to separate secure storage for disaster recovery. Do not delete the original files before validating the copied data and backups.

## Super Admin

Restricted management endpoints now use the actual Super Admin role. The legacy setup route used the Captain role for a default account; no account was changed automatically. A trusted operator can explicitly promote an existing account after reviewing the username and taking a backup:
  cd server
  node scripts/promote-superadmin.js <existing-username> --confirm
Sign in again after changes. No default/password setup endpoint remains.

### Local account recovery

With XAMPP MySQL running, execute `node server/scripts/accounts.js list` from the project root to list existing account identifiers, roles and status without exposing hashes. If a password is forgotten, `node server/scripts/accounts.js reset official <username> --confirm` or `node server/scripts/accounts.js reset resident <email> --confirm` generates a new temporary password for exactly one existing active account and logs the reset. No account is created, activated or promoted. Keep the temporary password private and change it on first login.

## Security and verification

Existing JWT sessions require fresh login; session validity is checked against DB status/password/role. Password hashing remains SHA-256 because FR6 explicitly mandates it; approval is needed for modern password-hardening migration. AES-256-GCM is used for new encrypted text/assets, with backward read compatibility. Ignore rules and example env files are included. Existing .env files were already tracked; .gitignore cannot remove them from the index or history. The workspace Git metadata is read-only, so untrack and rotate exposed credentials separately (preserve encryption keys until decryption/migration). Do not commit server/.env or old database data dumps.

Run server unit tests: cd server; npm test.
Run frontend lint/build: cd client; npm run lint; npm run build.

## Remaining compliance work

See `REQUIREMENTS_VERIFICATION.md` for all 17 FRs and 15 NFRs, source implementation status and live acceptance checks. Approval archives an encrypted PDF snapshot, history and cancellation are available, announcements are time scheduled, analytics and audit search are connected, and XAMPP-native encrypted backups and offline email retry are implemented. A real database, configured signature/template, Brevo API delivery and restore rehearsal are still required to verify those changes. Exact Citizen's Charter fees, receipt generation, full CRUD retention policy, complete audit coverage, availability/load benchmarks, browser and WCAG testing remain open. Do not expose real resident data publicly until a test database passes authorization, backup/restore and workflow tests.
