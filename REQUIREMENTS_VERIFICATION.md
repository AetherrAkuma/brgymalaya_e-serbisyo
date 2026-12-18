# E-Serbisyo requirements verification

Reference: Final Document-1-81 (1).pdf, Chapter 2, pages 14–31. This is a code/acceptance checklist, not a certification. The live XAMPP server was unavailable at 127.0.0.1:3306 during this revision. No production records, accounts, DNS, tunnel, or database schemas were changed on the running machine.

Status: **Implemented** = functionality is present, acceptance test still required against a disposable XAMPP database; **Partial** = material limitation remains. **Operational** = requires deployment or measured evidence. No FR/NFR is marked fully validated merely because its source compiles.

## Functional requirements (17)

| ID | Status | Current implementation and acceptance check |
|---|---|---|
| FR1 | Implemented | Login with roles, revoked sessions, temporary password handling, SQL parameters, successful/failed/denied login audit. Provision a Secretary/Treasurer, sign in, attempt unauthenticated/restricted routes. Rate-limited attempts should also be tested. |
| FR2 | Implemented | Mandatory registration, encrypted ID, duplicate email/name-address check, Pending approval, Active-only authentication. Register twice, approve, log in. Registration and CSV import serialize duplicate checks with a named DB lock; verify with concurrent requests. |
| FR3 | Partial | Residents and officials in schema; Super Admin is an official role following actual ERD, rather than a third account table as prose says. Validate malformed field values and real restrictions across all entry points. |
| FR4 | Implemented | Approve creates encrypted PDF snapshot with template, active Captain signature image, reference, QR, address, approval date and official contact settings; request and archive transaction together. Snapshot reprint is byte-identical. Configure and inspect a real template first. Signature image is not a cryptographic certificate-based signature. Approval date is printed; actual issue/pickup date is recorded by issuance. Confirm template positions with actual forms. |
| FR5 | Implemented | Scheduled start/end (Manila), published-only filtering, audience-limited resident notifications and server-sent change events with four-second polling fallback. Publish in one browser, watch another, schedule and expire; measure under five seconds including network delay. Admin clerk approval workflow retained. |
| FR6 | Partial | AES-256-GCM sensitive contact/files/backup/outbox and SHA-256 passwords per required algorithm; enforce HTTPS for the public host and HSTS, local origin restricted to loopback. Confirm stored hashes/ciphertext and HTTPS on public/LAN clients. SHA-256 alone is weaker than modern password hashing; changing algorithm needs spec approval. |
| FR7 | Implemented | Unique QR on archived document, issued-only validity, expiration and Super Admin revocation. Scan after approval, issue, and revoke; verify true status. |
| FR8 | Partial | Super Admin can create/read/edit/delete official accounts, correct all resident profile fields with duplicate validation and audit logging, manage resident status and other scoped data. Arbitrary destructive deletion of resident/request history would violate FR12/audit preservation; clarify authorized deletion/retention rules before adding permanent deletion. Test denied access for standard officials. |
| FR9 | Implemented | System settings and account management restricted to Super Admin; public contact data and newly approved PDFs reflect settings. Update contact, block resident and verify immediate denial. |
| FR10 | Partial | Responsive layouts and mobile controls exist; test 320px, 450px, tablet portrait/landscape, 1920px, keyboard and touch on every critical workflow. No full visual matrix run yet. |
| FR11 | Implemented | XAMPP native transaction-consistent dump, encrypted compressed archive with database and legacy files, daily Philippine midnight schedule, maintenance gate, pre-restore recovery backup. Restore a test database only, change a setting, restore, compare rows and file hashes. Old unencrypted ZIPs require manual offline restore; keep original encryption key separately. Restore includes destructive DDL and is not atomic; never test against real data. |
| FR12 | Implemented | Status transitions and audit insert in one transaction, chronological history, rejection reason, reprint, resident cancellation only before payment. Payment already transactional; legacy history may be incomplete. Online and walk-in creation share a resident-row lock, transactional asset storage and creation audit. Execute every transition and inspect timestamps/actor. |
| FR13 | Partial | Audit search by user/date with pagination, authentication and critical modifications logged; several older mutation routes still need transaction-coupled audit coverage and tamper-evident external storage. Verify actor, IP, timestamp and actions. |
| FR14 | Implemented | Time-limited reset token consumed transactionally; encrypted durable Brevo API outbox retries outages, expires reset mail within 55 minutes, resident notification UI. Validate real Brevo delivery, duplicate token race, expiry and delivery after an outage. No email delivery if Brevo disabled/misconfigured. |
| FR15 | Implemented | Analytics screen with requested date range, status counts, monthly counts, average time to issue, active age demographics, document demand, chart text alternatives. Compare against SQL aggregates; no fabricated KPI data. |
| FR16 | Implemented | Role-restricted resident CSV import preview/validation and export of resident/request data. Test mixed valid/invalid rows and Excel formula safety; exact document export scope needs acceptance review. |
| FR17 | Implemented | Registration/request toggles enforced at backend and frontend routes; server-sent events refresh UI after successful changes (four-second polling fallback). Disable and check link, deep URL and direct API. SSE delivery and scheduled announcement timing require live browser verification. |

## Non-functional requirements (15)

| ID | Status | Current implementation / evidence needed |
|---|---|---|
| NFR1 | Operational | 99.98% availability requires continuous server, network, power, tunnel and independent monitoring. 30-day downtime budget is about 8.64 minutes. Measure over an agreed period; a local laptop does not establish an SLA. |
| NFR2 | Operational | XAMPP, React and API remain local; encrypted email retry queue. Configure Technitium split DNS and trusted LAN HTTPS proxy; test with WAN disconnected. Internet-only weather/remote imagery and email are non-core dependencies and may be unavailable. Offline means LAN server reachable, not a disconnected device storing sensitive data. |
| NFR3 | Operational | Indexed queries, lazy route loading, bounded pool/queue and read-only performance sampling script. Test authenticated workflows and concurrent load on target hardware; 2-second guarantee not measured. |
| NFR4 | Partial | Encryption, role checks, minimized audit payloads, protected assets and backups. Requires retention, access review, credential rotation, consent/privacy policies and security testing; no legal-compliance certification. |
| NFR5 | Operational | Loopback origin, public-host HTTPS redirection and HSTS. Configure Cloudflare HTTPS and trusted LAN HTTPS for hostname. Localhost HTTP is retained for development, not production client traffic. |
| NFR6 | Operational | Existing MUI workflow UI, feedback, history and analytics. Run usability tasks with nontechnical barangay staff. |
| NFR7 | Implemented | Startup, migration, backup, deployment and acceptance guides updated; document API and service boundaries further as refactoring proceeds. |
| NFR8 | Implemented | Exact duplicate of NFR7 in PDF; same maintainability evidence. |
| NFR9 | Operational | Modern React/Vite build; test latest two major Chrome, Firefox and Edge versions on their actual versions. |
| NFR10 | Partial | Added actionable error responses for common validation, template, request status, restore, audit errors. Remaining legacy generic handlers and UI messages need systematic testing. |
| NFR11 | Partial | Existing MUI theme and shared components retained for new views. Full visual audit required across portals. |
| NFR12 | Operational | Added request, audit, announcement and outbox indexes; benchmark with realistic current volume and 150% dataset on isolated test DB. No degradation claim without measurement. |
| NFR13 | Partial | Owner-approved XAMPP-only Windows launcher, fixed local port 3306. Standard Linux portability conflicts with the Windows-specific launcher and XAMPP path verification. A supported Linux equivalent requires a separately approved deployment configuration. |
| NFR14 | Implemented | Database pool session timezone +08:00, cron Asia/Manila, explicit display timezone and Philippine wall time inputs. Confirm timestamps on different client timezones and existing legacy data. |
| NFR15 | Partial | Accessible labels, text alternatives for new analytics, responsive forms, keyboard focus styling, reduced-motion preferences and 44px controls; full WCAG 2.1 AA assessment (contrast, keyboard, zoom, focus, screen readers, errors, status and QR alternatives) not yet completed. |

## Run acceptance tests

1. Start XAMPP MySQL, confirm 3306, run `start.bat --check`. Use a disposable test schema and test accounts; do not run restore tests against real residents.
2. Launch `start.bat --local`. Add a real test document template and signature using the official account, then exercise FR1–FR17 in the table.
3. `npm --prefix server test`, `npm --prefix client run lint`, `npm --prefix client run build`.
4. For a read-only sample: `node scripts/verify-runtime.js http://127.0.0.1:3000 20 5000`. When public route exists, repeat with `https://eserbisyo.ragetech.dev`. This measures the selected endpoints only, not full uptime or load compliance.
5. Enable the existing Cloudflare Tunnel route to `http://127.0.0.1:3000`; use local DNS + trusted proxy from `deployment/Caddyfile.example` for LAN access. Don't open the MySQL port to LAN/WAN. Test local HTTPS with WAN disconnected and reconnect.
6. Rehearse backup and restore against disposable XAMPP data using a local browser (no Cloudflare request timeout). Preserve the original encryption key; copy recovery backups off host and protect access. Confirm archive restores encrypted documents, settings and records intact. If a restore fails mid-operation, stop the server and recover using the pre-restore backup before reopening access.
7. Record actual observations, browser/viewport versions, timings, accessibility issues and expected/actual results. Only then mark individual acceptance criteria passed.

## Latest implementation regression evidence

- Automated backend suite: separately test validation, encryption, role/session enforcement, audit transactions, duplicate CSV preview, event delivery, request submission and persisted PDF behavior.
- Frontend: ESLint and production compilation completed. This does not establish visual or accessibility acceptance.
- An isolated real XAMPP integration runner is available via `npm --prefix server run test:integration`. It requires free ports 3306 and 3456; it creates a randomized temporary XAMPP data directory, verifies the actual server data directory before executing SQL, seeds synthetic accounts, and shuts down only its own test process. Never run against a live XAMPP service. During this revision the environment denied a bind to port 3306 (EACCES), so the real-database integration run remains blocked. It is not counted as a pass.
- Existing database records, account credentials and Cloudflare tunnel routing were not changed.

## Launcher and mobile regression

- Database initialization helper verifies the XAMPP engine first, creates a missing application schema without importing the historical dump, preserves existing databases, and refuses system database names; tests cover new/existing/check-only and rejected-server paths.
- Backend automated tests: 21 passed. Frontend lint and production build passed.
- Headless Edge smoke test: 12 passes at viewport widths 360, 768 and 1280 pixels on the Super Admin dashboard, alternate Command Center, announcements and analytics. Synthetic API fixtures only; no runtime exceptions, document/content overflow or negative Recharts dimensions observed. Run with `node scripts/test-ui.js` after building. This is targeted regression evidence, not whole-system WCAG certification.
- Live XAMPP check: installation found but no reachable MySQL at 127.0.0.1:3306. Public diagnostic: local origin timed out and public DNS did not resolve within this execution environment. Therefore a running Cloudflare origin was not verified.
