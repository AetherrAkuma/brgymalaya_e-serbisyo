# E-Serbisyo — Verification Test Guide

Use this guide with the [main README](README.md) and [functional/non-functional requirements assessment](REQUIREMENTS_VERIFICATION.md).

## 1. Local reviewer evaluation

Start an isolated synthetic instance:

```bat
.\start.bat --reviewer
```

Open http://127.0.0.1:3457. Save the six generated passwords, then follow the [suggested evaluation workflow](README.md#suggested-evaluation-workflow). Verify the request history, payment status, PDF watermark, issuance, dashboard and audit trail. Repeat with a free document type to test the no-fee path.

## 2. QR verification

Use a sample document issued through reviewer mode, rather than inserting a dummy document into a live database.

1. Submit, verify and process a demo request through the applicable roles.
2. As Secretary or Captain, print/download the generated PDF, mark it ready for pickup and issue it.
3. In the reviewer browser, open http://127.0.0.1:3457/verify.
4. Scan or upload the QR image from the issued document, or follow its QR URL on the reviewer PC.
5. Confirm the issued, unexpired sample is valid within the test system.
6. As Super Admin, revoke the sample and verify that its QR no longer validates.

The PDF is a synthetic, non-official sample. Do not use it as an authentic barangay document. Initial reviewer QR URLs are local to the host, not public.

## 3. Automated tests

```console
node scripts/export-schema.js --check
npm --prefix server test
npm --prefix client run lint
npm --prefix client run build
node scripts/test-ui.js
```

For the disposable XAMPP integration suite, stop the application and normal MySQL instance first, then run:

```console
npm --prefix server run test:integration
```

The suite requires free ports 3306 and 3456; it must never use the live barangay database.

## 4. Optional Brevo email verification

This checks actual external email delivery, not required by reviewer mode. Configure your own verified sender and API key using [README_BREVO.md](README_BREVO.md), in normal deployment mode:

```console
npm --prefix server run email:check
npm --prefix server run email:test -- your-email@example.com --confirm
```

The check sends nothing. The second command sends one message to your requested address. Check provider logs and your inbox; acceptance by the provider is not proof of inbox delivery. Outbox functionality is separately tested with mocked API responses.

## 5. Optional online tunnel verification

1. Configure the existing named Cloudflare Tunnel route from `eserbisyo.ragetech.dev` to `http://127.0.0.1:3000`.
2. Run `.\start.bat` and wait for the application readiness checks.
3. Open https://eserbisyo.ragetech.dev and https://eserbisyo.ragetech.dev/api/v1/health on an internet-connected device.
4. Run `.\start.bat --check-public` from another terminal while the application is running.
5. Confirm the public hostname and service route remain consistent after restarting the application.

Do not expose the reviewer instance or MySQL over the internet. For full acceptance testing, consult the [requirements verification checklist](REQUIREMENTS_VERIFICATION.md) and record actual observations, limitations and test environment.
