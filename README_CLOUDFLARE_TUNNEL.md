# E-Serbisyo deployment

## Existing named Cloudflare Tunnel

Use the existing tunnel in your Cloudflare account. The fixed public hostname is:

- https://eserbisyo.ragetech.dev
- Origin: http://127.0.0.1:3000

Configure that published application route in Cloudflare. The React frontend, API, uploaded images and QR verification all share the same HTTPS hostname. No second hostname or tunnel is required.

Run `start.bat`. It starts or reuses XAMPP MySQL on 127.0.0.1:3306, builds the frontend, and starts Express on port 3000.

If your named tunnel already runs independently, leave `TUNNEL_NAME` blank in `deployment.env`. Otherwise set it to the existing tunnel name or UUID and optionally set `TUNNEL_CONFIG` to its configuration file. The launcher does not provision tunnels or configure DNS.

## Local development and offline mode

- `start.bat --local`: run production frontend and API on http://127.0.0.1:3000 without launching a tunnel.
- `start.bat --dev`: run Vite at http://127.0.0.1:5173 and the API on port 3000; no tunnel launched.
- For LAN access, use the local DNS and trusted HTTPS reverse proxy described in `MODERNIZATION.md` and `deployment/Caddyfile.example`.
- Never expose MySQL port 3306 to the public internet.
