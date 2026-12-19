# E-Serbisyo | Barangay Malaya

**Barangay Document Request and Management System**

A web-based community extension project for digitizing barangay services, from resident registration and document requests to verification, cashier payments, issuance, QR validation, announcements, and administrative oversight.

![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0078D4)
![Node.js](https://img.shields.io/badge/Node.js-24.10%2B-339933)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Database](https://img.shields.io/badge/database-XAMPP%20MySQL-FB7A24)

> [!IMPORTANT]
> **For the professor/evaluator:** Follow the [Quick start](#quick-start-for-the-evaluator) below. Reviewer mode sets up a separate demonstration database, six test accounts, and sample document templates automatically. A Cloudflare account, Brevo account, and production credentials are not required for local evaluation.

## Table of contents

- [System features](#system-features)
- [Quick start for the evaluator](#quick-start-for-the-evaluator)
- [Evaluation accounts](#evaluation-accounts)
- [Suggested evaluation workflow](#suggested-evaluation-workflow)
- [Technology stack and architecture](#technology-stack-and-architecture)
- [Project structure](#project-structure)
- [Database setup](#database-setup)
- [Environment configuration](#environment-configuration)
- [Startup commands](#startup-commands)
- [Normal deployment](#normal-deployment)
- [Testing and verification](#testing-and-verification)
- [Troubleshooting](#troubleshooting)
- [Security and data protection](#security-and-data-protection)
- [Documentation](#documentation)

## System features

| Module | Description |
| --- | --- |
| Resident portal | Registration, resident profile, service selection, request tracking, notifications and cancellation where permitted. |
| Resident management | Staff review, approval or rejection of resident records, quick registration and CSV import/export. |
| Document management | Configurable service types, fees, PDF templates, layouts, signature images, validity periods and archived documents. |
| Request processing | Online and walk-in requests, verification, payment clearance, processing, pickup and issuance. |
| Cashier management | Treasury queue, fee collection records, exemptions and payment audit history. |
| QR verification | Check whether an issued document is valid, expired or revoked. |
| Announcements | Drafting, approval, publication, scheduling and audience selection. |
| Reports and analytics | Request summaries, collections, document demand, demographics and date-filtered reports. |
| System administration | Official accounts, access control, settings, audit logs and backup/restore. |
| Transactional email | Email verification, password recovery and notifications through Brevo when configured. |

## Quick start for the evaluator

This is the recommended installation procedure for a new Windows laptop or desktop.

### Step 1 — Install prerequisites

| Required software | Installation |
| --- | --- |
| Windows 10 or 11 | Local host platform supported by the launcher. |
| Git | [Download Git for Windows](https://git-scm.com/download/win). |
| Node.js 24.10 or newer | [Download Node.js](https://nodejs.org/en/download). npm is included. |
| XAMPP | [Download XAMPP](https://www.apachefriends.org/download.html). Default installation directory: `C:\xampp`. |
| Web browser | A current Microsoft Edge, Google Chrome or Firefox browser. |

Internet access is needed for the first dependency installation. XAMPP's bundled MySQL service must be available on port **3306**. The bundled database may identify itself as MariaDB; a separate database installation is not required. Apache does not need to be running for the application.

Confirm Git and Node.js are installed by opening Command Prompt or PowerShell:

```console
git --version
node --version
npm --version
```

### Step 2 — Clone the repository

```console
git clone --branch dev https://github.com/AetherrAkuma/brgymalaya_e-serbisyo.git
cd brgymalaya_e-serbisyo
```

These instructions target the **dev** submission branch. If evaluating a different published branch, clone that branch instead.

### Step 3 — Run the application

From the repository root, execute:

```bat
.\start.bat --reviewer
```

On the first run, the launcher:

1. Generates missing private environment files and unique security keys.
2. Installs frontend and backend dependencies using the included npm lockfiles.
3. Starts or reuses XAMPP MySQL and verifies its identity.
4. Creates the isolated `eserbisyo_reviewer` database and applies the schema/migrations.
5. Creates six synthetic user accounts, three sample document types, a demo PDF template and a sample announcement.
6. Builds the React frontend and starts the Express server.
7. Checks database, backend, public API and frontend readiness.

Installation can take several minutes depending on network speed and hardware. Wait for `[OK] Frontend ready` before proceeding.

> [!TIP]
> If XAMPP is not installed at `C:\xampp`, run `.\start.bat --setup-env`, edit `XAMPP_ROOT` in the generated `deployment.env` to point to the actual installation, then run reviewer mode. If your XAMPP MySQL account uses a password, update `DB_USER` and `DB_PASSWORD` in `server/.env`.

### Step 4 — Open the website

Open **[http://127.0.0.1:3457](http://127.0.0.1:3457)** in a browser.

The frontend and REST API are served from the same address. No additional frontend command is necessary.

Keep the startup terminal open while using the application. When finished, press **Ctrl+C** in that terminal. XAMPP MySQL remains running to avoid interrupting other local applications.

### Step 5 — Restart on later use

Run the same command:

```bat
.\start.bat --reviewer
```

The reviewer database, accounts and security keys are retained. The launcher does not reset existing records or regenerate passwords on subsequent launches.

## Evaluation accounts

The initial reviewer setup prints the following accounts with **randomly generated passwords** in the terminal. Save the passwords privately before closing the window.

| User role | Sign-in username or email | Review purpose |
| --- | --- | --- |
| Resident | `reviewresident@example.invalid` | Submit and monitor document requests. |
| Secretary | `reviewsecretary` | Verify requests, manage documents and issue certificates. |
| Treasurer | `reviewtreasurer` | Record fee payments and eligible exemptions. |
| Captain | `reviewcaptain` | Review and approve requests and oversee workflows. |
| Admin | `reviewstaff` | Review residents, process requests and manage announcements within assigned permissions. |
| Super Admin | `reviewadmin` | Manage officials, settings, audits and system administration. |

All demo resident records and credentials are generated on the evaluator's computer. The reviewer database is separate from production, and demo PDFs are watermarked **DEMO — NOT VALID**. Their approval images are placeholders, not actual official signatures.

Live transactional emails, Cloudflare Tunnel and scheduled background jobs are disabled in reviewer mode. The seeded resident is already active so the core workflows can be evaluated without registering a real email address. No real money is collected by the demonstration.

## Suggested evaluation workflow

Use the same reviewer instance and sign out before switching roles (or use separate browser profiles).

| Step | Role | Action and expected result |
| --- | --- | --- |
| 1 | Public visitor | Open the home page. View the sample announcement and available document types. |
| 2 | Resident | Sign in, request **DEMO Barangay Clearance**, enter a purpose and submit. The request is visible with a reference number. |
| 3 | Secretary or Captain | Open the request queue and verify/approve the pending request. The paid document moves to the payment stage. |
| 4 | Treasurer | Open the payment queue and record a **simulated** payment for the demo fee (PHP 50), using a unique test receipt number. |
| 5 | Secretary or Captain | Confirm processing, generate/print the PDF, mark ready for pickup and issue the document. |
| 6 | Resident | Check My Requests and confirm the updated document status. |
| 7 | Public visitor | Open `/verify` and scan/upload the QR from the issued sample PDF, or open its QR URL on the running reviewer PC. |
| 8 | Super Admin | Inspect official accounts, audit history and system settings. Revoke the issued sample document if desired, then verify its QR again. |
| 9 | Captain or Admin | Test announcement publication using synthetic text and observe the public page. |
| 10 | Authorized staff | Inspect the dashboard and analytics for the newly recorded request/payment. |

Also try a free sample service, such as **DEMO Certificate of Residency**, to verify the no-fee path. Some features are permission-dependent; the app may hide unauthorized actions based on the signed-in role. For backup/restore testing, use a disposable database only and refer to [the acceptance checklist](REQUIREMENTS_VERIFICATION.md).

## Technology stack and architecture

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite 8, Material UI, React Router, Recharts, Axios |
| Backend | Node.js, Express 5, REST API |
| Database | XAMPP bundled MySQL-compatible server, mysql2 driver |
| Authentication | JWT sessions and role-based access control |
| File storage | Encrypted binary assets in the local database |
| PDF and QR | pdf-lib, QRCode, html5-qrcode, PDF.js |
| Email (optional) | Brevo transactional HTTPS API and durable database outbox |
| Public deployment (optional) | Existing named Cloudflare Tunnel |

```mermaid
flowchart LR
    U[Resident / Barangay Staff] --> B[Web Browser]
    B --> A[Express application]
    A --> F[Compiled React frontend]
    A --> R[REST API / Services]
    R --> D[(XAMPP MySQL)]
    R -. optional .-> E[Brevo Email API]
    C[Named Cloudflare Tunnel] -. optional public access .-> A
```

The standard local origin is `127.0.0.1:3000`. Reviewer mode uses `127.0.0.1:3457`. Development mode additionally runs Vite on port 5173. Database access is restricted to `127.0.0.1:3306`. The production build is served by Express using same-origin API URLs under `/api/v1`; no separate frontend server or cloud file-storage account is needed.

## Project structure

```text
brgymalaya_e-serbisyo/
├── client/                      # React frontend source
│   ├── public/                  # Static public assets
│   ├── src/
│   │   ├── components/          # Shared UI components
│   │   ├── context/             # Application state and feature configuration
│   │   ├── layouts/             # Portal layouts
│   │   ├── pages/               # Public, resident and official pages
│   │   ├── theme/               # UI styles and theme
│   │   └── utils/               # Frontend helpers and API configuration
│   ├── .env.example
│   ├── package.json
│   └── package-lock.json
├── server/                      # Express backend source
│   ├── config/                  # Environment and database connection
│   ├── middleware/              # Authentication and request validation
│   ├── migrations/              # Additive database changes
│   ├── repositories/            # Data access
│   ├── scripts/                 # Setup, seed and maintenance commands
│   ├── services/                # Business logic and email workflows
│   ├── tests/                   # Automated backend tests
│   ├── utils/                   # Encryption, PDF and backup utilities
│   ├── .env.example
│   ├── .env.brevo.local.example
│   ├── schema.sql
│   ├── server.js
│   ├── package.json
│   └── package-lock.json
├── database/
│   └── eserbisyo_db.sql          # Clean, complete submission SQL
├── scripts/                     # Launcher, configuration and test utilities
├── deployment.env.example
├── start.bat                    # Windows setup and startup
└── README.md                    # Main installation and project guide
```

## Database setup

**Required SQL submission:** [database/eserbisyo_db.sql](database/eserbisyo_db.sql).

The SQL contains the complete schema, foreign keys, indexes and safe default settings. It does not contain real resident records, production accounts or plaintext credentials.

| Category | Tables |
| --- | --- |
| Identity | `tbl_BarangayOfficials`, `tbl_Residents` |
| Documents | `tbl_DocumentTypes`, `tbl_DigitalSignatures`, `tbl_Requests`, `tbl_StoredFiles` |
| Finance | `tbl_Payments` |
| Administration | `tbl_Announcements`, `tbl_SystemSettings`, `tbl_AuditLogs` |
| Authentication and email | `tbl_EmailVerification`, `tbl_PasswordReset`, `tbl_EmailOutbox` |

**Total: 13 tables.** The launcher normally creates the database automatically, using [server/schema.sql](server/schema.sql) and [migrations](server/migrations). No manual import is necessary for the quick start.

<details>
<summary>Optional manual SQL import (standard database)</summary>

Use this only when a separate SQL import is required for evaluation:

1. Open the XAMPP Control Panel and start MySQL. Start Apache temporarily if using phpMyAdmin.
2. Open [http://localhost/phpmyadmin](http://localhost/phpmyadmin).
3. Select **Import**, choose `database/eserbisyo_db.sql`, and execute the SQL import.
4. Confirm that `eserbisyo_db` exists and contains 13 tables.
5. Run `.\start.bat --local` to apply any required migrations and create the first administrator if no officials exist.

The SQL file creates the **standard** database `eserbisyo_db`; reviewer mode uses `eserbisyo_reviewer` instead. Do not manually import over a live database without a verified backup.

</details>

To check or regenerate the distributable SQL:

```console
node scripts/export-schema.js --check
node scripts/export-schema.js
```

## Environment configuration

Private configuration is generated automatically. To generate it without installing packages or starting MySQL:

```bat
.\start.bat --setup-env
```

| Generated local file | Purpose |
| --- | --- |
| `server/.env` | Database access, JWT secret, encryption key and backend settings |
| `client/.env` | Frontend API settings |
| `deployment.env` | Application port, XAMPP installation path and optional named tunnel |
| `server/.env.brevo.local` | Optional private Brevo credentials |
| `server/.env.reviewer.local` | Separate reviewer secrets generated upon first reviewer setup |

Existing configuration files are retained. Examples are included in Git; generated private files should never be committed.

Common settings:

| Setting | Default | Notes |
| --- | --- | --- |
| `DB_HOST` | `127.0.0.1` | Local XAMPP only |
| `DB_PORT` | `3306` | Required by the launcher |
| `DB_NAME` | `eserbisyo_db` | Reviewer mode overrides this to `eserbisyo_reviewer` |
| `DB_USER` | `root` | Change for a dedicated deployment database account |
| `DB_PASSWORD` | Empty | Set to the actual local MySQL password, if applicable |
| `XAMPP_ROOT` | `C:\xampp` | Set in `deployment.env` for a custom installation |
| `PORT` | `3000` | Reviewer mode uses 3457 |
| `EMAIL_SERVICE_ENABLED` | `false` | Enable only with valid Brevo configuration |

JWT and database encryption keys are randomly generated. If migrating an existing database to a different PC, restore its original encryption key privately rather than creating a new one for the old encrypted records.

## Startup commands

Run these commands from the repository root.

| Command | Purpose |
| --- | --- |
| `.\start.bat --reviewer` | Recommended evaluator mode, local synthetic database and sample accounts. |
| `.\start.bat` | Standard startup, local origin and optional existing named tunnel. |
| `.\start.bat --local` | Standard application without tunnel startup or probing. |
| `.\start.bat --dev` | Hot reload using Vite and the backend. |
| `.\start.bat --setup-env` | Create missing environment files only. |
| `.\start.bat --setup-only` | Prepare dependencies, database and frontend without starting the API. |
| `.\start.bat --repair` | Force dependency reinstall and frontend rebuild, preserving data. |
| `.\start.bat --reviewer --repair` | Repair the evaluation installation without overwriting its accounts. |
| `.\start.bat --check` | Read-only runtime and database checks for the standard configuration. |
| `.\start.bat --check-public` | Compare local and public API availability. |
| `.\start.bat --migrate-assets` | Migrate legacy uploads to database storage. |
| `.\start.bat --no-db-start` | Require XAMPP MySQL to be running manually. |
| `.\start.bat --help` | List launcher options. |

The launcher detects missing or stale dependencies, retries a failed build after reinstalling packages once, and performs bounded backend recovery. It does not delete XAMPP databases, replace existing accounts, regenerate existing secrets or terminate unrelated applications.

## Normal deployment

Reviewer mode is intended for grading and demonstration. To set up a real instance:

1. Run `.\start.bat --setup-env` and configure the local database credentials if necessary.
2. Run `.\start.bat --local`.
3. Open [http://127.0.0.1:3000](http://127.0.0.1:3000).
4. If the database has no official accounts, the launcher creates a Super Admin (`superadmin`) and prints a random temporary password. Sign in and change it.
5. Configure barangay settings, authorized personnel, document types, genuine templates and authorized signature images before issuing actual documents.
6. Configure a dedicated password-protected database account for public deployment.

### Optional public access — named Cloudflare Tunnel

The existing tunnel routes the public hostname to the local application:

| Setting | Value |
| --- | --- |
| Hostname | `eserbisyo.ragetech.dev` |
| Service | `http://127.0.0.1:3000` |
| Protocol | HTTP from the tunnel connector to the loopback origin |

If the connector is already running as a service, leave `TUNNEL_NAME` blank. Otherwise configure your existing tunnel name/UUID and optional config path in `deployment.env`; then run `.\start.bat`. Do not route a tunnel to port 3306, 5173 or the reviewer port. No Quick Tunnel or Cloudflare R2 is used. See the [Cloudflare deployment guide](README_CLOUDFLARE_TUNNEL.md).

### Optional email — Brevo

For a normal deployment, configure your own verified sender and Brevo API key in `server/.env.brevo.local`, then enable email delivery. See the [Brevo setup guide](README_BREVO.md). The API key is not included in the repository. Local reviewer functionality does not depend on Brevo.

### Account recovery (standard database)

From the project root:

```console
cd server
node scripts/accounts.js list
node scripts/accounts.js reset official YOUR_USERNAME --confirm
cd ..
```

This creates a temporary password for a specified active account; it does not change its role or reactivate disabled accounts. For reviewer password recovery, see [the troubleshooting section](#troubleshooting).

## Testing and verification

Run from the repository root after dependencies are installed:

```console
node scripts/export-schema.js --check
npm --prefix server test
npm --prefix client run lint
npm --prefix client run build
node scripts/test-ui.js
```

The browser smoke test uses headless Microsoft Edge, synthetic responses, and widths of 360, 768 and 1280 pixels. Set `EDGE_PATH` if Edge is installed elsewhere.

To run the real XAMPP integration suite, **stop the normal application and XAMPP MySQL first**. The suite requires ports 3306 and 3456 to be free and uses a disposable data directory:

```console
npm --prefix server run test:integration
```

### Recorded verification results (pre-submission checks)

| Check | Result |
| --- | --- |
| Automated backend suite | 31/31 passed |
| Real isolated XAMPP HTTP integration | 27 HTTP checks passed |
| Clean SQL import | Passed |
| First administrator initialization | Passed |
| Reviewer seed and repeated setup | Passed |
| Frontend ESLint | 0 errors, 0 warnings |
| Frontend production build | Passed; large-bundle warning remains |
| Fresh environment file generation | Passed |
| Completely fresh dependency installation | Not fully verified: offline npm cache lacked a package |
| Responsive browser smoke test | Inconclusive: browser DevTools connection timed out |
| Live Brevo delivery, public deployment, performance/accessibility acceptance | Requires separate operational verification |

These results reflect the local regression run, not a certification of every functional/non-functional requirement. Run the tests again on the final cloned version. See [requirements verification](REQUIREMENTS_VERIFICATION.md) and [the testing manual](TESTING_MANUAL.md) for additional acceptance procedures.

## Troubleshooting

| Problem | Resolution |
| --- | --- |
| `node` or `npm` not recognized | Install Node.js 24.10+, then open a new terminal. |
| Git not recognized | Install Git for Windows and reopen the terminal. |
| XAMPP MySQL not found | Correct `XAMPP_ROOT` in generated `deployment.env`. |
| Database connection denied | Confirm the MySQL username/password in `server/.env`; port 3306 must belong to XAMPP. |
| A different service uses port 3306 | Stop that separately installed database service if authorized, then start XAMPP MySQL. |
| npm installation fails | Check internet access, npm registry access and available disk space. Retry `.\start.bat --reviewer --repair`. |
| Frontend does not open | Keep the launcher terminal running, wait for the readiness message, and use the correct local port. |
| Port 3457 is already in use | Stop the previous reviewer instance or other known process using it; do not end unrelated processes blindly. |
| Email not received | Reviewer mode does not send real mail. Normal mode requires a verified Brevo sender/API key. |
| Public website returns 502 | Run `.\start.bat --check-public` while the normal app is running. Check the local origin, tunnel connector and published service URL. |
| Setup does not reprint demo passwords | Accounts are intentionally retained on later startup; use the local reset procedure below if needed. |

<details>
<summary>Reset a forgotten reviewer password locally (Command Prompt)</summary>

Stop the reviewer app. Open **Command Prompt** in the repository root, and temporarily select the reviewer database:

```bat
cd server
set "DB_NAME=eserbisyo_reviewer"
node scripts/accounts.js reset official reviewadmin --confirm
set "DB_NAME="
cd ..
```

For the demo resident, use `node scripts/accounts.js reset resident reviewresident@example.invalid --confirm` while the reviewer database is selected. Save the new temporary password privately. Restart `.\start.bat --reviewer` and change the password after login. This procedure is for the local reviewer database only; do not reset production accounts accidentally.

</details>

## Security and data protection

- Never publish generated environment files, API keys, tunnel credentials, uploads, backups or SQL dumps containing personal data.
- The clean database SQL includes schema/default settings only.
- Reviewer data is synthetic and uses separate encryption keys and a separate local database; never treat demo documents as genuine.
- Keep database access local and use a password-protected application account in normal deployment.
- Preserve original encryption keys privately for recovery of encrypted records and backups.
- If private records or credentials were committed previously, removing files from the latest commit does not erase the earlier Git history. Revoke exposed credentials and use a sanitized history-free repository for public distribution.

## Documentation

| Document | Purpose |
| --- | --- |
| [README.md](README.md) | Main setup, evaluation and architecture guide |
| [Submission checklist](SUBMISSION_CHECKLIST.md) | Release, repository safety and fresh-clone checks |
| [Database SQL](database/eserbisyo_db.sql) | Complete clean database schema and defaults |
| [Requirements verification](REQUIREMENTS_VERIFICATION.md) | Functional and non-functional requirements assessment |
| [Testing manual](TESTING_MANUAL.md) | Test and acceptance procedures |
| [System integration document](SYSTEM_INTEGRATION_DOCUMENT.md) | Integration and system architecture details |
| [Modernization notes](MODERNIZATION.md) | Development and modernization decisions |
| [Brevo configuration](README_BREVO.md) | Transactional email setup |
| [Cloudflare configuration](README_CLOUDFLARE_TUNNEL.md) | Existing named tunnel deployment |
| [Original system specification](Final%20Document-1-81%20%281%29.pdf) | Source requirements document |

---

**E-Serbisyo · Community Extension Project · Barangay Malaya**
