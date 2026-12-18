# E-Serbisyo Barangay System: Integration & Customization Documentation

This document provides complete instructions for developers and administrators to manage, customize, test, and deploy the E-Serbisyo system's new core integrations: **Brevo Transactional Email Service**, **Dynamic QR Document Scanner**, **Scheduled Database & File Backups**, and **Multipart ID Verification Registration**.

---

## 📂 Table of Contents
1. [Core Features Overview](#-core-features-overview)
2. [Default Credentials & Test Accounts](#-default-credentials--test-accounts)
3. [Environment Configuration & Setup](#-environment-configuration--setup)
4. [Verification & Manual Test Procedures](#-verification--manual-test-procedures)
5. [Developer Customization Guide (Emails & Backups)](#-developer-customization-guide-emails--backups)
6. [Technitium Split-Horizon DNS & Local SSL Setup (Caddy)](#-technitium-split-horizon-dns--local-ssl-setup-caddy)
7. [Future Deployment: Public Online Access](#-future-deployment-public-online-access)

---

## 🌟 Core Features Overview

| Feature | Description | File References |
| :--- | :--- | :--- |
| **Brevo Email Service** | Sends real-time HTML notifications for account status changes, document payments, processing status, and claims. Uses encrypted XAMPP outbox; no delivery when disabled. | [emailSender.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/utils/emailSender.js) |
| **QR Code Verification** | Implements a public scanner page on `/verify/:hash?` utilizing webcam, local file uploading, or manual search to verify document hashes dynamically. | [VerifyQR.jsx](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/client/src/pages/public/VerifyQR.jsx) |
| **Backup & Restore** | Generates database dumps and compresses them with encrypted `uploads/` files in ZIP archives. Restores tables query-by-query and decompresses archives. | [backupRestore.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/utils/backupRestore.js) |
| **Automated Backups** | Executes a daily background cron job at midnight to backup the system and rotates/cleans up backups, retaining only the last 7 files. | [server.js:L2090](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js#L2090) |
| **ID Verification Signup** | Accepts resident ID proof attachments (JPG/PNG/PDF) during registration, encrypts file buffers, and registers them to unlock admin verification. | [Login.jsx:L62](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/client/src/pages/public/Login.jsx#L62) |

---

## 🔑 Default Credentials & Test Accounts

### Existing accounts and recovery
Use the existing XAMPP accounts. The public setup and QR seeding endpoints have been removed. To list accounts, open a terminal in server and run node scripts/accounts.js list. To recover an individual active account, use node scripts/accounts.js reset official <username> --confirm or node scripts/accounts.js reset resident <email> --confirm. A randomly generated temporary password will be printed locally. No account is created or promoted.

---

## ⚙️ Environment Configuration & Setup

### 1. Backend Environment Variables

Configure transactional email through the private ignored `server/.env.brevo.local` file as described in [Brevo setup](README_BREVO.md). Keep the API key out of Git-tracked files. QR verification URL remains `https://eserbisyo.ragetech.dev/verify`.

### 2. Frontend Environment Variables
Update the [client/.env](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/client/.env) file to connect the client to the API:

```env
VITE_API_BASE_URL=http://localhost:3000/api/v1
```

---

## 🧪 Verification & Manual Test Procedures

Use the developer testing dashboard **[test-api.html](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/test-api.html)** for verification:

### 1. Verification Test: Brevo Email

Use `npm --prefix server run email:check` for local configuration validation, then `npm --prefix server run email:test -- your-email@example.com --confirm` for one explicit test message. Confirm delivery in the inbox and Brevo logs. See [Brevo setup](README_BREVO.md).

### 2. Verification Test: QR Scanner
1. Open [test-api.html](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/test-api.html).
2. Go to the **QR Document Seeder** block and click **Seed & Generate test-qr.png**.
3. It will seed a dummy issued document in your local database and save a file named `test-qr.png` in the project root directory.
4. Navigate to `http://localhost:5173/verify` in your browser.
5. Select the **Upload Image** tab and upload the generated `test-qr.png`.
6. Confirm that the scanner parses the file and immediately displays the green **"DOCUMENT VERIFIED AUTHENTIC"** badge with owner *Maria Dela Cruz*.

### 3. Verification Test: Database Backups
1. Log in using an existing authorized account.
2. Go to **Database Backups** on the left menu drawer.
3. Click **Create New Backup**. You will see it added to the backups list.
4. Click **Download** to verify download streams, or click **Restore** to test the system synchronization.

---

## 🛠️ Developer Customization Guide (Emails & Backups)

### 1. Customizing Email HTML Templates
Email HTML content is defined inline within [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js). Search for `await sendEmail(` to modify styling or text:

* **Resident Registration Approval Notification**:
  Modifiable at line **586** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
  ```javascript
  await sendEmail(
      email_address,
      `Account Registration Update - ${account_status}`,
      `Hi ${first_name},<br/><br/>Your resident account status for E-Serbisyo Barangay Malaya ${statusDescription}`
  );
  ```

* **Document Request Verified (For Payment)**:
  Modifiable at line **842** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
  ```javascript
  emailSubject = `Document Request Approved - Reference #${refNo}`;
  emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) has been approved!...`;
  ```

* **Document Request Rejected**:
  Modifiable at line **845** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
  ```javascript
  emailSubject = `Document Request Rejected - Reference #${refNo}`;
  emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) was rejected. Reason: ...`;
  ```

* **Document Ready for Pickup**:
  Modifiable at line **1342** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
  ```javascript
  await sendEmail(
      email_address,
      `Document Ready for Pickup - Reference #${reference_no}`,
      `Hi ${first_name},<br/><br/>Your requested document <b>${type_name}</b> (Reference No: <b>${reference_no}</b>) is now printed and <b>Ready for Pickup</b>...`
  );
  ```

### 2. Customizing Auto-Backup Rotation Count
By default, the cron scheduler deletes old backups to keep only the last **7** files to prevent disk usage overflows. 

To increase or decrease this rotation limit, modify line **2102** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
```javascript
// Change "7" to your preferred rotation count (e.g. 30 to retain a month of backups)
const backups = listBackups();
if (backups.length > 7) {
    const olderBackups = backups.slice(7);
    for (const oldBackup of olderBackups) {
        deleteBackup(oldBackup.filename);
    }
}
```

### 3. Customizing the Cron Schedule Time
The daily backup job is scheduled using a standard cron expression `0 0 * * *` (Daily at Midnight). 

To change this schedule (e.g., to run every Sunday at midnight: `0 0 * * 0`, or every hour: `0 * * * *`), update the expression at line **2094** in [server.js](file:///c:/Users/reyma/Desktop/Development/Barangay%20System/server/server.js):
```javascript
cron.schedule('0 0 * * *', async () => {
    // Scheduled backup logic...
});
```

---

## 🌐 Deployment Modes

The system supports two deployment modes as documented in the project architecture:

### Mode A: Local LAN (Offline) — Current

The system runs locally within the Barangay Hall LAN over HTTP. No internet, domain, or certificates required.

| Service | Port | URL |
| :--- | :--- | :--- |
| **Backend API** | 3000 | `http://localhost:3000` or `http://<server-ip>:3000` |
| **Frontend Portal** | 5173 | `http://localhost:5173` or `http://<server-ip>:5173` |

Run: double-click **`start.bat`** at the project root.

> `localhost` is considered a secure context by browsers — camera/QR scanning works on the server machine even over HTTP.

### Mode B: Online Tunnel (Future) — Cloudflare

The system uses the existing named Cloudflare Tunnel at **https://eserbisyo.ragetech.dev**, routing to http://127.0.0.1:3000. Run start.bat, and configure the published application route in your Cloudflare account. See README_CLOUDFLARE_TUNNEL.md for the current deployment instructions.

---

## Technitium Split-Horizon DNS Setup (For Local LAN)

This section details how to configure local DNS resolution inside the Barangay Hall LAN using **Technitium DNS Server**.

### 📋 Architectural Overview
When a device connects to the Barangay Hall Wi-Fi or Ethernet switches:
1. It queries **Technitium DNS** for `portal.brgy143.gov.ph`.
2. Technitium DNS resolves it directly to the local server's private IP (`192.168.1.100`).
3. Users access the system via HTTP directly on the backend (port 3000) and frontend (port 5173).

This setup works **100% offline** — no internet or domain registration required.

---

### 🛠️ Step 1: Technitium DNS Zone Setup
Once physically at the Barangay Hall:
1. Open the Technitium Admin Console at `http://<technitium-ip>:5380`.
2. Click on the **Zones** tab in the top navigation.
3. Click **Create Zone** in the top-right corner.
   * **Zone Name**: `brgy143.gov.ph` (or your chosen domain name)
   * **Zone Type**: Primary
4. Inside the newly created zone, click **Add Record**:
   * **Record 1 (Client Portal)**:
     * **Name**: `portal`
     * **Type**: `A`
     * **IPv4 Address**: `192.168.1.100` (Your local server machine IP)
   * **Record 2 (API Endpoint)**:
     * **Name**: `api`
     * **Type**: `A`
     * **IPv4 Address**: `192.168.1.100` (Your local server machine IP)
5. Navigate to the **Settings** tab -> **Forwarders**. Ensure public resolvers (such as `1.1.1.1` and `8.8.8.8`) are configured so that normal internet queries resolve successfully.

---

### 🔒 Step 2: Access Methods

The system runs on **HTTP** directly on its ports — no reverse proxy or certificates needed for local LAN.

| Service | Port | URL |
| :--- | :--- | :--- |
| **Backend API** | 3000 | `http://localhost:3000` or `http://<server-ip>:3000` |
| **Frontend Portal** | 5173 | `http://localhost:5173` or `http://<server-ip>:5173` |

For LAN devices, use the server's local IP address (e.g., `http://192.168.1.100:5173`).

> **Note:** `localhost` is considered a secure context by browsers, so camera/QR scanning works on the server machine even over HTTP.

---

### 🚀 Step 3: Starting the System

Double-click **`start.bat`** at the project root. This will:
1. Start the backend (port 3000)
2. Start the Vite frontend (port 5173)
3. Display health status and access URLs

Access the system at:
| Service | URL |
| :--- | :--- |
| **Frontend** | `http://localhost:5173` |
| **API** | `http://localhost:3000/api/v1` |

---

### 📶 Step 4: Router/DHCP Configuration
To ensure all devices on the Barangay network automatically query your Technitium DNS server:
1. Log in to your local router's admin panel (usually `http://192.168.1.1` or `http://192.168.0.1`).
2. Locate the **DHCP Server Settings**.
3. Change the **Primary DNS Server (DNS 1)** value to your DNS server's local IP address (e.g., `192.168.1.100`).
4. Set the **Secondary DNS Server (DNS 2)** to a public fallback (e.g., `1.1.1.1`).
5. Save settings and restart the router. Devices will acquire the new DNS server IP next time they reconnect.

---

## Environment Variables Matrix

| Mode | Client Base API URL (`client/.env`) | Server Verification URL (`server/.env`) |
| :--- | :--- | :--- |
| **Local LAN** | `http://localhost:3000/api/v1` | `http://localhost:5173/verify` |
| **Online Tunnel** | Auto-injected by `start-system.ps1` | Auto-updated by `start-system.ps1` |
