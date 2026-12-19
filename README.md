# E-Serbisyo

Barangay document requests, resident verification, cashier workflows, QR verification, official announcements, reports and system administration. The implementation follows the original system specification (see `Final Document-1-81 (1).pdf` and `REQUIREMENTS_VERIFICATION.md`).

## Architecture

- Frontend: React, Vite, Material UI and Recharts.
- Backend: Node.js, Express and REST API.
- Database: **XAMPP bundled MySQL**, bound to `127.0.0.1:3306`. XAMPP may report its bundled engine as MariaDB; do not install a separate database server.
- Files: encrypted binary assets stored in the application database; no Cloudflare R2.
- Production: Express serves the compiled frontend and API together at `http://127.0.0.1:3000`.
- Public hostname: `https://eserbisyo.ragetech.dev`, using an existing named Cloudflare Tunnel.

## Requirements

- Windows 10/11; an existing XAMPP installation (default `C:\xampp`).
- Node.js 24.10 or newer (with npm), Git and adequate disk space for database backups.
- Internet access for initial dependency installation and optional Cloudflare/Brevo email features.

## Professor / reviewer quick start

For a clean, functional local demonstration without real resident records or paid/external services:

1. Install Git, Node.js 24.10+ and XAMPP (Apache is not required). Keep the XAMPP MySQL port at 3306.
2. Clone the submitted branch and enter the repository directory.
3. Run from Command Prompt:

   ```bat
   start.bat --reviewer
   ```

4. Wait for startup to finish, then open http://127.0.0.1:3457. The console prints the synthetic Super Admin, Admin, Captain, Secretary, Treasurer and Resident sign-in credentials on first setup. Save the generated passwords privately. Run the same command again to reuse the reviewer database.

The launcher generates missing configuration, installs locked dependencies, starts/reuses XAMPP, builds the database and frontend, and checks API readiness. Reviewer mode uses a separate `eserbisyo_reviewer` database, local-only port 3457, separate encryption keys, sample document types and a watermarked demo template. No real email or tunnel is started. Do not use sample documents as official documents. Live email verification and password recovery require a separately configured Brevo account.

## First-time setup (normal deployment)

1. Clone the repository and open Command Prompt in its root.
2. Optionally run `start.bat --setup-env` to generate the private configuration files without starting or installing anything. Edit `deployment.env` if XAMPP is installed elsewhere, or `server/.env` if your local database credentials differ. Existing configuration is preserved.
3. Run:

   ```bat
   start.bat --local
   ```

   Startup installs locked dependencies, creates the database and applies additive schema migrations, builds the frontend and automatically provisions a first Super Admin on an empty database. The username and random initial password are displayed only when created. Save the password privately and change it at first sign-in. No existing official accounts are replaced.

4. Open http://127.0.0.1:3000. Configure real barangay details, create authorized staff, add document types, and upload the official document template and Captain signature. Configure Brevo separately for live transactional email.

For public deployment use a dedicated password-protected database user with permissions limited to the application database, including schema migration privileges. Never expose MySQL on the public network.

## Database SQL

The submission includes [database/eserbisyo_db.sql](database/eserbisyo_db.sql), a clean schema with all 13 application tables, indexes and safe default settings, but no real residents, officials, requests or credentials. If required, import it with XAMPP phpMyAdmin or the MySQL command-line client. The launcher normally creates the schema itself, so manual import is not needed. The SQL targets XAMPP's bundled database engine. Do not import over a live database without a verified backup. To regenerate or validate the submission SQL, run `node scripts/export-schema.js` or `node scripts/export-schema.js --check`.

## Startup commands

| Command | What it does |
|---|---|
| `start.bat` | Normal startup: dependency checks, XAMPP, database creation/migrations, build, local health checks and existing named tunnel diagnostics. |
| `start.bat --reviewer` | Isolated local reviewer demo with generated synthetic accounts and sample documents. |
| `start.bat --setup-env` | Create missing configuration files only, without installing dependencies or touching the database. |
| `start.bat --local` | Same application without launching or probing a tunnel. |
| `start.bat --dev` | Backend on configured origin, Vite hot reload on http://127.0.0.1:5173; no tunnel. |
| `start.bat --repair` | Force reinstall locked dependencies and rebuild; preserve database and secrets. |
| `start.bat --setup-only` | Prepare dependencies, database and build without starting the API/tunnel. Stop the existing app before schema migration. |
| `start.bat --check` | Validate running XAMPP and database credentials without changing data or starting services. |
| `start.bat --check-public` | Compare local and public API health to diagnose a proxy/route failure. |
| `start.bat --migrate-assets` | Copy old local upload assets into database storage. |
| `start.bat --no-db-start` | Require XAMPP MySQL to be started manually. |
| `start.bat --help` | List arguments. |

The launcher automatically detects missing/stale packages, retries a failed production build after reinstalling dependencies once, checks API readiness and attempts bounded recovery after unexpected backend exits. It never deletes or reinitializes XAMPP data, changes existing passwords, regenerates existing encryption keys, or terminates unrelated processes. Keep the launcher window open; Ctrl+C stops only its own app/tunnel children. XAMPP remains running because other local applications may use it.

## Named Cloudflare Tunnel

In the existing tunnel, configure the published application route:

| Setting | Value |
|---|---|
| Hostname | `eserbisyo.ragetech.dev` |
| Type | HTTP |
| Service URL | `http://127.0.0.1:3000` (on this host) |

Both frontend and API use this single origin. Do not point the tunnel at Vite (5173), MySQL (3306), or an old API port. If the Cloudflare connector is already running as a service, leave `TUNNEL_NAME` blank. Otherwise specify your existing named tunnel or UUID and optional config path in `deployment.env`. Startup does not create a tunnel or change DNS. No Quick Tunnel or R2 is used.

For a 502, run `start.bat --check-public` while the normal launcher is running. Local failure means check XAMPP/backend; local success plus remote failure means check tunnel connector, published hostname, service URL and proxy/cache rules. Disable caching for API and HTML routes; hashed static assets are safe to cache. See [deployment details](README_CLOUDFLARE_TUNNEL.md). For LAN operation without WAN, see `deployment/Caddyfile.example` and `MODERNIZATION.md`.

## Transactional email (Brevo)

Configure a verified sender and dedicated Brevo API key in the ignored private file `server/.env.brevo.local`. See [Brevo setup](README_BREVO.md) for configuration, queue behavior, and a one-message test command.

## Account recovery

From the `server` directory:

```bat
node scripts/accounts.js list
node scripts/accounts.js reset official YOUR_USERNAME --confirm
```

The reset command only resets a specifically named active existing account and generates a temporary password. Existing roles remain unchanged.

## Tests

```bat
npm --prefix server test
npm --prefix client run lint
npm --prefix client run build
node scripts/test-ui.js
```

The UI smoke test uses headless Microsoft Edge and synthetic API responses at 360, 768 and 1280 pixels; it checks layout overflow, runtime exceptions and positive chart dimensions without touching real accounts. Set EDGE_PATH if Edge is installed elsewhere.

For real XAMPP integration, stop the normal XAMPP instance first, then run `npm --prefix server run test:integration`. It requires free ports 3306 and 3456, creates a disposable XAMPP data directory, uses synthetic accounts, and checks the actual data directory before modifying anything. It must never target a real barangay database. See `TESTING_MANUAL.md` and `REQUIREMENTS_VERIFICATION.md` for acceptance procedures.

## Security and publishing to GitHub

Do not commit production `server/.env`, `client/.env`, `deployment.env`, SQL dumps containing records, credentials, backups, uploads, or Cloudflare token/config files. Keep only configuration examples, `server/schema.sql`, migrations and the sanitized `database/eserbisyo_db.sql` in the public repository. The legacy history may already track configuration or SQL dumps; inspect `git ls-files` and remove sensitive paths from Git tracking before pushing (without deleting local copies), then rotate any previously exposed credentials. Untracking alone does not remove historical copies; if private records were previously committed, distribute a new sanitized repository without that history. Preserve the existing encryption key privately with backups; losing it makes encrypted records unrecoverable. A blank XAMPP root password is suitable only for isolated local setup, not public deployment.

## Further documentation

- [Submission checklist](SUBMISSION_CHECKLIST.md)
- [System integration](SYSTEM_INTEGRATION_DOCUMENT.md)
- [Modernization notes](MODERNIZATION.md)
- [Functional and non-functional requirements](REQUIREMENTS_VERIFICATION.md)
- [Testing manual](TESTING_MANUAL.md)
