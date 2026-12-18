# E-Serbisyo Verification Test Guide

Use this guide to test the newly integrated Brevo transactional email, QR Document Scanner, and Cloudflare Tunnel features yourself.

---

## Test 1: Brevo Email Verification

Configure Brevo using [README_BREVO.md](README_BREVO.md), then run:

```bat
npm --prefix server run email:check
npm --prefix server run email:test -- your-email@example.com --confirm
```

The check sends nothing. The second command sends one message to your requested address. Check provider logs and your inbox. The application outbox is separately tested with mocked API responses.

---

## 🧪 Test 2: QR Document Scanner Verification
This script inserts a dummy authentic document in your database and generates a physical QR image file (`test-qr.png`) at your project root. You can then upload this image in your browser to verify it.

1. Open a terminal in the `server` folder.
2. Run the seeder script:
   ```bash
   node test-qr-seed.js
   ```
3. You will see a `test-qr.png` file created in your root directory.
4. Open your browser and navigate to the verification page:
   `http://localhost:5173/verify`
5. Go to the **Upload Image** tab.
6. Click **Select Document QR Image** and choose the generated `test-qr.png` file from your project root.
7. Confirm that it immediately displays a green card: **"DOCUMENT VERIFIED AUTHENTIC"** with the resident name: *Maria Dela Cruz*.

---

## 🧪 Test 3: Online Tunnel Verification
This test verifies that the system can be exposed over the internet via Cloudflare Tunnel (needed for remote QR verification).

1. Configure the existing named Cloudflare Tunnel route: eserbisyo.ragetech.dev -> http://127.0.0.1:3000.
2. Run start.bat and wait for both application readiness checks.
3. Open https://eserbisyo.ragetech.dev on an internet-connected device.
4. Check https://eserbisyo.ragetech.dev/api/v1/health.
5. Confirm the same hostname remains after restarting the application.
