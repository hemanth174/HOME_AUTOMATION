# VikaTech Video Storylines (2–3 Minutes)

Project inspected: **VikaTech — Smart Home Intelligence & Analytics Platform** (`README.md`, `src/app/layout.jsx`, `src/components/LandingHero.jsx`, `src/components/LandingDualPlane.jsx`, `public/models/*`, `public/hero-vikatech-home*.png`).

---

## Storyline A (Recommended): "The Blackout Test" — A Moment in Someone's Day / One Continuous Take + World Transitions
*Why recommended:* Anchors every technical feature in one relatable crisis—a Wi-Fi outage at home—so a stranger remembers why VikaTech's Dual-Plane architecture matters.

- **Device & Form:** A moment in someone's evening (`21:14`, storm knocks out ISP Wi-Fi) carried through **object-to-object match transitions** across four color-coded worlds (never one flat color).
- **Viewer experience:** Viewers feel the frustration of "cloud-only" smart switches dying when Wi-Fi drops, then watch a single toggle travel from a phone in local SoftAP mode (`HOME-AUTO-LEADER`, `< 25ms`), through the custom ESP32 PCB, into a warm home floorplan, and finally back to the Supabase cloud analytics dashboard once Wi-Fi returns.
- **First two seconds:** Frame 0 opens on a bright warm-amber living-room light switch & phone screen (`21:14`) as a red `Wi-Fi Disconnected` banner snaps across the top—while the VikaTech toggle still flips ON in `24 ms`.
- **Beats (`~150 s` / 2 min 30 s):**
  `Hook (0–10s: Wi-Fi dies, VikaTech toggle still fires in <25ms) → Tension (10–25s: traditional cloud IoT stalls vs. physical wall switch conflicts) → Reveal (25–38s: VikaTech Dual-Plane Architecture + brand lockup) → Proof 1: Local SoftAP Mesh (38–65s: HOME-AUTO-LEADER at 192.168.4.1, sub-30ms relay execution) → Proof 2: Hardware Journey & Fail-Safe PCB (65–95s: 6-month evolution from breadboard to ~600 INR 4-channel ESP32 node + Leader-Follower election) → Proof 3: Store-and-Forward + Aura Voice & Analytics (95–125s: NVS queue flush to Supabase, English/Telugu/Hindi Aura voice control, daily log compaction) → Payoff & Claim (125–140s: whole-home synced state + energy schedule) → End Card (140–150s: VikaTech mark, live URL, CTA)`
- **Look (Multi-Color System):** Shifts deliberately across 4 distinct color worlds: **Warm Amber & Cream** (`#FFF8EB` / `#F59E0B`) for offline/local power, **Deep Cobalt & Teal** (`#0F172A` / `#06B6D4`) for ESP32 hardware & PCB schematics, **Emerald Mint & Soft Slate** (`#ECFDF5` / `#10B981`) for Supabase cloud sync & energy analytics, and **Coral/Violet accents** (`#F43F5E` / `#8B5CF6`) for Aura multilingual voice waves. Animated **`caption-pill-karaoke`** + **`caption-editorial-emphasis`** captions pop word-by-word in sync.
- **Sound:** Driving 118 BPM warm electronic pulse that strips back to sub-bass + tactile relay clicks during the outage, blooms with full bright chords when cloud sync reconnects, and finishes on a clean bar-end fade.

---

## Storyline B: "Inside the Switchboard" — The Object Is the Explanation / Flight Through One 3D-to-UI World
*Why consider it:* Ideal for hardware founders, engineers, and investors who want to see the 6-month hardware evolution and ~600 INR PCB engineering up close.

- **Device & Form:** **The object is the explanation** carried as a **continuous guided flight** from the actual wall switch → inside `pcb_custom_front.png` & `esp32_wroom.glb` → out into the distributed room nodes and Next.js dashboard.
- **Viewer experience:** Feels like a high-craft hardware teardown documentary (clean studio lighting, multi-color copper/solder-mask/signal traces) showing *how* VikaTech cut board cost from 1,200 INR to ~600 INR and eliminated single-hub failure.
- **First two seconds:** Macro close-up of the real `pcb_custom_front.png` board against a crisp off-white studio sweep (`#F4F4F0`) as signal pulses race from GPIO 19/18/5/17 to relay GPIOs 32/33/25/26.
- **Beats (`~150 s` / 2 min 30 s):**
  `Hook (0–10s: Real PCB macro + 1,200 → 600 INR cost drop) → Tension (10–30s: Phase 1 Arduino+HC-05 dropouts → Phase 2 WiFi without AC feedback → Phase 3 centralized hub wiring) → Reveal (30–45s: Phase 4 Distributed Node Architecture) → Proof 1: Direct GPIO + Manual Fail-Safe (45–75s: wall switch fallback if MCU fails) → Proof 2: Leader-Follower Election & EEPROM Timers (75–105s: 1 Leader WebSocket node + autonomous local alarms) → Proof 3: Software & Analytics Stack (105–135s: PWA offline shell, /local sub-30ms dashboard, 2-tier DB compaction, Aura voice) → End Card (135–150s: VikaTech hardware + web platform CTA)`
- **Look (Multi-Color System):** Studio **Warm Stone** (`#F5F3EE`) paired with **PCB Emerald** (`#059669`), **Copper Gold** (`#D97706`), **Signal Cyan** (`#0284C7`), and **Alert Coral** (`#E11D48`) color-coding every signal path. Animated **`caption-highlight`** + **`caption-clip-wipe`** captions track each technical beat.
- **Sound:** Crisp rhythmic minimal synth (112 BPM) with mechanical relay clicks, soldering-spark risers on phase transitions, and clean percussive hits when numbers land.

---

## Storyline C (Bold): "Three Languages, Zero Lag" — Type & Split-Screen Carry the Argument / Cut on the Beat
*Why bold:* Built specifically for high social reach (YouTube/LinkedIn/Reels promo)—fast, kinetic, colorful multi-panel energy that grabs scrolling viewers every 2–3 seconds.

- **Device & Form:** **Split-screen to one + kinetic typography cut on the beat**, alternating bold color-blocked frames with real VikaTech UI captures (`hero-vikatech-home.png`, mobile/desktop views, Aura Telugu/Hindi/English voice cards).
- **Viewer experience:** High-energy, punchy product showcase where split panes show Cloud vs. Local vs. Wall Switch vs. Voice happening simultaneously before snapping into one unified home scene.
- **First two seconds:** A 3-way vertical color-block split (**Coral `#FF4D4D`**, **Electric Amber `#FFB800`**, **Emerald `#10B981`**) slams open with giant kinetic text: **"NO WIFI? NO PROBLEM."** as all three switches toggle live.
- **Beats (`~135 s` / 2 min 15 s):**
  `Hook (0–8s: 3-way color split + NO WIFI? NO PROBLEM.) → Tension (8–22s: 3 common smart-home failures rapidly crossed out on beat) → Reveal (22–34s: VikaTech — Built for 100% Uptime) → Proof 1: Speed & Offline Mesh (34–60s: <25ms local control + NVS store-and-forward) → Proof 2: Aura Speaks Your Language (60–88s: English, తెలుగు, हिन्दी voice command showcase) → Proof 3: Hardware & Analytics (88–118s: ~600 INR ESP32 PCB + Leader Election + Usage Heatmaps) → Payoff & End Card (118–135s: Full app showcase + VikaTech lockup & CTA)`
- **Look (Multi-Color System):** Bold editorial color-blocking across **Coral Red** (`#FF4D4D`), **Solar Amber** (`#F59E0B`), **Vivid Teal** (`#0D9488`), **Royal Indigo** (`#4F46E5`), and **Crisp Cream** (`#FFFDF7`) grounds—never dark-void monochrome. Animated **`caption-gradient-fill`** + **`caption-kinetic-slam`** captions sync to the beat.
- **Sound:** Upbeat 124 BPM electro-pop/tech groove with sharp beat cuts, whooshes on split collapses, and a rising drop into the Aura multilingual showcase.
