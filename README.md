# VikaTech smart home platform

[![Next.js](https://img.shields.io/badge/Next.js-16.5.3-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Database-emerald?style=for-the-badge&logo=supabase)](https://supabase.com/)
[![ESP32](https://img.shields.io/badge/ESP32-Firmware-red?style=for-the-badge&logo=espressif)](https://www.espressif.com/)
[![PWA](https://img.shields.io/badge/PWA-Offline--Ready-gradient?style=for-the-badge&logo=pwa)](https://web.dev/explore/progressive-web-apps)

A professional, distributed, offline-resilient, and analytics-driven Smart Home automation system. This platform transforms simple device on/off switches into a **Home Intelligence Platform** suitable for homes, warehouses, and businesses.

**Live Web App:** [https://home-automation-mauve-one.vercel.app/](https://home-automation-mauve-one.vercel.app/)

---

## ⚡ Dual-Plane Autonomous Architecture (New)

The platform operates on a **Dual-Plane Control Architecture** supporting both Cloud Synchronization and Local Autonomous Hardware Control:

1. **Local Autonomous Controller (`/local`)**:
   - Operates over ESP32 SoftAP (`HOME-AUTO-LEADER`, IP: `192.168.4.1`) or local LAN (`home-automation.local`).
   - Direct HTTP POST commands deliver **sub-30ms relay execution speed** with instant optimistic UI state updates and glowing micro-loaders.
   - **Zero Internet Requirement**: Works seamlessly when ISP internet or home router is completely offline.

2. **Store-and-Forward Cloud Sync**:
   - Switch toggles made while offline are queued in ESP32 non-volatile storage (NVS).
   - Once internet is restored, the ESP32 automatically flushes queued actions to Supabase with full activity logging preserved.

3. **Wall switch feedback**:
   - Reads four switch inputs directly on GPIO 19, 18, 5 and 15, with a 50 ms debounce in the main loop.
   - Reports each input's **ON / OFF** state to the cloud dashboard and the local mesh leader.

4. **PWA Offline Shell**:
   - Optimized Service Worker (`sw.js`) caches static shell assets and `/_next/static/` JS/CSS bundles.
   - Prevents blank screens or auth hangs when connected to an offline ESP32 SoftAP without internet access.

---

## The 6-Month Hardware Journey

This project evolved over 6 months through rigorous prototyping, solving real-world physical constraints:

### Phase 1: The Breadboard Starter
* **Core:** Arduino Nano + HC-05 Bluetooth module + 4-Relay board.
* **Limitations:** Very short range, frequent disconnections every 30 minutes, parallel wiring (if the manual wall switch was ON, the relay was useless).

### Phase 2: WiFi Upgrade
* **Core:** Upgraded to ESP32 for WiFi range.
* **Limitations:** Inherited parallel wiring overrides. Lack of AC feedback meant no real-time status sync or energy dashboard.

### Phase 3: Hardware Bidirectional Switching (On Paper)
* **Core:** Designed XOR bidirectional switching, AC mains feedback current detectors, and shift registers.
* **Limitations:** Centralized hub architecture resulted in excessive wiring length, high costs, and messy wall modifications.

### Phase 4: Distributed Architecture & Fail-Safe Redundancy (Current Production PCB)
* **Core:** Switched to a **Distributed Node Architecture** where each switchboard has its own ESP32 talking over local WiFi.
* **Direct GPIO I/O:** This firmware controls relay channels directly through ESP32 GPIO outputs (GPIOs 32, 33, 25, 26) and reads the associated physical switch inputs directly through ESP32 GPIOs (19, 18, 5, 15). No shift registers are used by the current firmware.
* **Hardware Independence:** Designed to work with any generic ESP32 version.
* **Hardware Redundancy & Manual Fail-Safe:** If an ESP32 or shift register fails, the physical switches fallback to standard electrical operation, ensuring the home never stops functioning.
* **Cost Efficiency:** Slashed manufacturing costs from 1,200 INR to **~600 INR** for a 4-channel board (including PCB, components, feedback circuit, and sensor headers).

---

## Smart Hardware & Firmware Optimizations

1. **Leader-Follower Network Protocol:** To prevent overloading the Supabase database with parallel connections from multiple switchboards, a master-node protocol was implemented:
   * **1 Leader Node:** Solely communicates with the database via WebSockets and broadcasts local SoftAP REST endpoints (`/api/status`, `/api/devices`, `/api/device/:id/state`).
   * **Follower Nodes:** Communicate directly with the Leader Node over a local network.
   * **Leader Election:** If the active Leader Node goes offline, followers automatically hold an election and assign a new leader.
   * **Known issue:** in the current `esp32.cpp`, local commands to a follower board return 404. The fix is in [`hardware/firmware/vikatech_board_candidate`](hardware/firmware/vikatech_board_candidate/README.md) and needs a bench test.
2. **Server-run alarms and schedules:** The MQTT backend runs them, so they work with the website closed. The board does not store or run them itself, so they need the internet and a running backend. See [`supabase/server_automation.md`](supabase/server_automation.md).
3. **Modular Expansion Headers:** Includes standard plug-and-play headers for optional rotary encoders, OLED screens, light detectors, motion sensors, and millimeter-wave human presence modules.

---

## Software Features

* **Sub-30ms Local Mesh Controller (`/local`):** In-app dedicated control dashboard featuring micro-loaders, latency monitoring, optimistic toggles, and scenario guides.
* **Multilingual AI Assistant (Aura):** Built-in text-to-speech voice assistant supporting **English, Telugu (తెలుగు), and Hindi (हिन्दी)**. Supports website navigation guides, smart control commands, and terms & conditions summaries.
* **Data Log Compaction (Optimized DB Storage):** Uses a two-tier database strategy:
  * **Daily Logs Table:** Tracks raw status changes for 14 days. The owner is then emailed a PDF report with a CSV of every raw record, and only emailed logs are deleted. Run `supabase/activity_log_retention.sql` to turn this on.
  * **Daily Summary Table:** A background function summarizes usage patterns into exactly 1 consolidated row per user per day.
* **Real-time Synchronization:** Built-in Supabase PostgreSQL Realtime channels sync states across all connected client devices in milliseconds.
* **PWA Capability:** Fully installable progressive web application with responsive UI styled for mobile, tablet, and desktop layouts.
* **Smart Analytics & Predictions:** Heatmaps and usage analytics suggest custom schedules based on historic user behavior.

---

## Project Structure

```
finalzzz_antigravity/
├── src/
│   ├── app/          # Next.js App Router pages and API routes
│   ├── components/   # Shared website and dashboard UI
│   ├── hooks/        # Client data and connection hooks
│   ├── lib/          # Supabase clients and server utilities
│   └── utils/        # Shared client utilities
├── public/           # Static assets, 3D models, and published product guide
├── supabase/         # Standalone SQL setup scripts and Edge Functions
├── scripts/          # Feature announcements and product-guide generation
├── docs/             # Product manuals and implementation guides
├── output/pdf/       # Generated hardware manuals
├── hardware/         # Handheld remote firmware and the next board firmware candidate
├── desktop/          # Separate Electron desktop app
├── mobile/           # Separate Capacitor Android app
├── tests/            # Node.js tests
├── esp32.cpp         # Current board firmware; the Admin Panel builds customer files from it
└── package.json      # Website dependencies and commands
```

---

## Local Development Setup

### VikaTech account approvals

Follow the deployment order in
[`supabase/admin_staff_support.md`](supabase/admin_staff_support.md) and the
index in [`supabase/README.md`](supabase/README.md). Configure the server-side
`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `PROVISIONING_ENCRYPTION_KEY`, and
`NEXT_PUBLIC_SITE_URL`. Vercel runs `/api/cron/approval-reminders` daily and
sends a reminder only after 24 hours without the second admin approval.

Vercel Hobby plans do not allow a per-minute cron expression. The notification endpoint (`/api/cron/notifications`) is therefore intentionally not listed in `vercel.json`; configure an external scheduler to call it every minute with `Authorization: Bearer <CRON_SECRET>`. This keeps device power-loss notifications and minute-level schedules timely without causing a Vercel deployment failure.

### Meeting call relay

For calls across restrictive networks, create a TURN key in Cloudflare under **Realtime → TURN Server**. Add the key's `uid` as `TURN_KEY_ID` and its generated secret as `TURN_KEY_API_TOKEN` in Vercel's server-side environment variables. The `/api/admin/meet/ice` endpoint uses those values to request short-lived ICE credentials; it never sends the key secret to meeting participants. Set `TURN_CREDENTIAL_TTL_SECONDS` to `86400` for credentials valid up to 24 hours. Do not prefix these values with `NEXT_PUBLIC_`.

If you run your own Coturn-compatible server instead, configure `TURN_URL` and `TURN_SECRET`. Do not mix the Cloudflare key secret with the self-hosted `TURN_SECRET` setting.

#### Run Coturn with Docker Compose

This repository includes a Coturn service for self-hosted WebRTC relay. On the
Linux server that will host TURN, copy `.env.turn.example` to `.env.turn`, set a
long random `TURN_SECRET`, and replace `TURN_EXTERNAL_IP` with the server's
public IP. Keep `.env.turn` private. Start Coturn from the repository root:

```bash
docker compose --env-file .env.turn -f docker-compose.turn.yml up -d
```

Allow inbound **UDP and TCP 3478** plus **UDP 49160–49200** in the cloud firewall
and host firewall. The relay ports must be forwarded to the same ports. If the
server is behind NAT, set `TURN_EXTERNAL_IP` in Coturn's `public-ip/private-ip`
format using the container's private address, and keep the port mapping
unchanged. Coturn needs a publicly reachable address; Docker by itself cannot
make a local-only or firewalled machine reachable from outside.

In Vercel, set the server-side `TURN_SECRET` to the same value as `.env.turn` and
set `TURN_URL` to both client transports, for example
`turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp`.
Use a DNS-only record for the TURN hostname; a regular HTTP proxy does not relay
TURN media ports. Redeploy the web app after saving the environment variables.
The Coturn Compose service uses the official image and publishes the listener and
bounded relay-port range documented by the project. Calls still need a reachable
public TURN host and matching server-side credentials.

### Feature announcements

Run [`supabase/feature_announcements.sql`](supabase/feature_announcements.sql)
once in the VikaTech application Supabase project. Then publish an update to
every registered user with:

```bash
npm run announce-feature -- --title "New feature" --message "Your update is now available." --url "/local"
```

The command stores the announcement, sends SMTP email to all auth users, and active VikaTech sessions show an in-app and browser notification. Relative
paths such as `/admin` are converted to absolute links using
`NEXT_PUBLIC_SITE_URL`.

When using Gmail, `SMTP_USER` must be the Gmail mailbox that owns the account and
`SMTP_PASS` must be a Google **App Password**, not the normal Gmail password.
Enable 2-Step Verification, create an App Password for this project, and set
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, and `SMTP_SECURE=false`. The command
checks SMTP authentication before inserting the announcement, so invalid
credentials will not create a new announcement.

To run the platform locally on your computer:

```bash
# 1. Clone repository
git clone https://github.com/hemanth174/HOME_AUTOMATION.git
cd HOME_AUTOMATION

# 2. Install dependencies
npm install

# 3. Create your private settings file, then fill in the values
cp .env.example .env.local

# 4. Start local development server
npm run dev
```

On Windows PowerShell, use `Copy-Item .env.example .env.local` for step 3.

Open [http://localhost:3000](http://localhost:3000) in your browser to view the application locally.

### Checks before you deploy

```bash
npm ci
npm test
npm run build
```

### Security rules

- Never commit `.env.local`, generated `.ino` files, or any service-role key. Git
  history keeps a key after the file is deleted, so a leaked key must be replaced.
- `CRON_SECRET` is required. The cron routes reject every call without it.
- `PROVISIONING_ENCRYPTION_KEY` also signs email verification codes.
- `/api/send-email` is closed. Add a purpose-built route with a fixed template and
  a verified recipient instead of accepting an address from the browser.
- Run [`supabase/security_audit_checks.sql`](supabase/security_audit_checks.sql)
  after changing tables or policies.

### Database usage rules

- Use Realtime for changes. Do not add short polling timers.
- For board status, use `startPresenceRefresh` from `src/lib/presenceRefresh.js`.
- Always filter Realtime subscriptions by `user_id`, and pause timers in hidden tabs.
- Update many devices with one `.in('id', ids)` request, not one request each.

### ESP32 local connection

The `/local` page connects directly from the browser to the ESP32 over HTTP. It
does not route hardware commands through Next.js or Supabase:

1. When the home router is unavailable, connect the phone or computer to the
   board's own Wi-Fi. Its name and password are unique to each installation and
   are set in the generated firmware.
2. Open the website, allow the browser's **Local network access** permission,
   and open **Local Control**.
3. The page probes `http://192.168.4.1` and `http://home-automation.local` in
   parallel. The first valid `/api/status` response becomes the active target.
4. Device state is read from `GET /api/devices`; switches use
   `POST /api/device/{0-3}/state` with `{ "state": true|false }`.

When home Wi-Fi is available, the board also syncs with Supabase, but local
commands still go directly to the board. Before flashing `esp32.cpp`, replace
the empty `ssid`/`password` and placeholder credentials with the actual
installation values. Firmware downloaded through Admin → Hardware is already
generated with those values; a raw template build with placeholders cannot
connect to the cloud network.

### Remote relay gateway

The ESP32 does not connect directly to Mosquitto. The current firmware uses
JSON over a secure WebSocket connection to the custom MQTT backend. During
provisioning, the backend injects the public Supabase discovery URL/key and the
shared `DEVICE_WS_TOKEN`. The ESP32 reads the latest `backend_url` from the
`app_discovery` row, converts it to `wss://<host>/device?board=<boardId>`, and
authenticates with `X-Device-Token`. MQTT broker host, port, username, and
password are backend-only settings.

ESP32 boards support 2.4 GHz Wi-Fi only. During enrollment, use the router's
2.4 GHz SSID; a 5 GHz-only SSID cannot be joined by the board even when its
password is correct.

Each firmware file generated by Admin → Hardware carries a new Wi-Fi
provisioning seed. Flashing that generated file intentionally replaces stale
Wi-Fi credentials saved in the ESP32's NVS; downloading it without flashing
does not change the board.

Install the Links2004 `WebSockets` Arduino library alongside ArduinoJson before
compiling the firmware.

If the site is hosted over HTTPS, the browser must allow its Local Network
Access prompt. For the most reliable setup, use the ESP32's direct panel at
`http://192.168.4.1` while connected to its Wi-Fi, or serve the dashboard from
an HTTP origin on the same local network if the browser blocks HTTPS-to-HTTP
local requests.
