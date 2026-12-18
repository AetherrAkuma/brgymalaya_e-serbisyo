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

## First-time setup

1. Clone or download the repository and open Command Prompt in its root.
2. Copy `deployment.env.example` to `deployment.env` if your XAMPP path or deployment port differs from the defaults. Existing files are retained.
3. Run:

   ```bat
   start.bat --setup-only
   ```

   The launcher creates `server/.env` with random JWT and encryption secrets if missing, installs locked dependencies, starts or reuses XAMPP MySQL, creates the application database if missing, applies the schema and additive migrations, and builds the frontend. It does **not** import `eserbisyo_db.sql` or reset an existing database.

   A fresh XAMPP install normally uses the local root account; if credentials differ, edit `server/.env` (`DB_USER`, `DB_PASSWORD`, `DB_NAME`) and rerun. For deployment use a dedicated, password-protected database user with permissions limited to the application database, including schema migration privileges. Never expose MySQL on the public network.

4. If this is a **new, empty** database, create the first Super Admin:

   ```bat
   cd server
   node scripts/bootstrap-admin.js superadmin admin@example.invalid --confirm
   cd ..
   ```

   Replace the example username and email. The command refuses to create an account when any official already exists. A random temporary password is printed once; save it privately and change it at first sign-in. Existing account credentials are not modified automatically.

5. Start the application:

   ```bat
   start.bat --local
   ```

   Open http://127.0.0.1:3000. Sign in, configure barangay details, create authorized staff, add document types and upload the official document template and Captain signature.

## Startup commands

| Command | What it does |
|---|---|
| `start.bat` | Normal startup: dependency checks, XAMPP, database creation/migrations, build, local health checks and existing named tunnel diagnostics. |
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

Do not commit production `server/.env`, `client/.env`, `deployment.env`, SQL dumps containing records, credentials, backups, uploads, or Cloudflare token/config files. Keep only examples and `server/schema.sql` in the public repository. The legacy history may already track configuration or SQL dumps; inspect `git ls-files` and remove sensitive paths from Git tracking before pushing (without deleting local copies), then rotate any previously exposed credentials. Preserve the existing encryption key privately with backups; losing it makes encrypted records unrecoverable. A blank XAMPP root password is suitable only for isolated local setup, not public deployment.

## Further documentation

- [System integration](SYSTEM_INTEGRATION_DOCUMENT.md)
- [Modernization notes](MODERNIZATION.md)
- [Functional and non-functional requirements](REQUIREMENTS_VERIFICATION.md)
- [Testing manual](TESTING_MANUAL.md)
