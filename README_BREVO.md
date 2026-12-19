# Brevo transactional email setup

E-Serbisyo sends transactional messages using the [Brevo HTTPS API](https://developers.brevo.com/docs/send-a-transactional-email), not Gmail SMTP or Nodemailer.

## Configure

1. Sign in to [Brevo](https://app.brevo.com/). In the account settings, generate a dedicated **API key** (not an SMTP key).
2. Set up a verified sender address in Brevo under Senders and Domains. For a custom domain such as ragetech.dev, authenticate the sending domain using the DNS values shown by Brevo. Do not invent DNS records; the web tunnel route is separate. See [Brevo sender setup](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email). Use an email address you actually control.
3. Run `start.bat --setup-env` from the project root to generate missing configuration files automatically. Edit the private `server/.env.brevo.local` file:

   ```env
   EMAIL_SERVICE_ENABLED=true
   BREVO_API_KEY=your_actual_brevo_api_key
   BREVO_SENDER_EMAIL=your_verified_sender@example.com
   BREVO_SENDER_NAME="E-Serbisyo Barangay Malaya"
   ```

   Never commit or paste the API key into a public repository or frontend configuration. The local file is ignored by Git and overrides the fallback email settings in server/.env. Explicit operating-system environment variables take priority.

4. Run `npm --prefix server run email:check` from the project root. This checks local configuration without contacting Brevo, sending messages or consuming delivery quota.
5. To explicitly send **one** non-sensitive test message to an address you control:

   ```bat
   npm --prefix server run email:test -- your-email@example.com --confirm
   ```

   A successful result means Brevo accepted the request; verify inbox delivery and the Brevo transactional logs independently.
6. Restart `start.bat` to load the new settings. Verify password reset, resident approval/rejection, payment, processing and issuance notifications with synthetic accounts first.

## Operation

- Existing notifications are queued in encrypted XAMPP MySQL storage (tbl_EmailOutbox); no R2 or extra mail server required.
- The worker sends due records every 15 seconds, up to ten per run, with a 12-second API timeout. Failures retain the queue record and use backoff; rate-limit responses honor Retry-After. Reset notices expire after 55 minutes; other notifications after seven days.
- Existing encrypted queued messages remain compatible. Brevo idempotency keys reduce duplicate sends during the provider's deduplication window, but cannot guarantee exactly-once delivery after that window.
- When disabled or lacking a key/sender, no mail is sent or newly queued. Password recovery reports temporary unavailability. When configured but WAN is down, new notifications remain queued until the connection returns or messages expire.
- Account sender verification, IP/API access restrictions, transactional quota and delivery are controlled in Brevo. Check your account plan/limits before enabling public use. The application sends no test message automatically and does not create subscriptions.

## Troubleshooting

| Symptom | Action |
|---|---|
| Local configuration check fails | Fill the private file with the actual key and verified sender, enable the service. |
| HTTP 401/403 | Check the API key, account access, sender/domain verification and any IP restrictions. |
| HTTP 429 | Check Brevo quota/rate limits; queued messages back off. |
| Accepted but absent from inbox | Check transactional logs, bounce status and spam folder. |
| WAN unavailable | Restore connectivity before queued records expire. |
| Email disabled during startup | Application itself remains available; configure Brevo before password-reset use. |

Automated tests use mocked HTTPS responses and database calls and never send real email. Live acceptance requires your verified Brevo configuration.
