# Architectural Reverse Engineering Blueprint: Pterodactyl Panel & Wings

## 1. Executive Summary
This document captures the architectural patterns, communication protocols, lifecycle state machines, and operational UX workflows extracted from **Pterodactyl Panel** (`https://pterodactyl.io/`) and its **Wings** node daemon, adapted for a zero-overhead native Windows Host Agent (`backend/`) paired with a static GitHub Pages Control Panel (`frontend/`).

---

## 2. Two-Tier Control Plane vs. Node Daemon Decoupling

### Pterodactyl Pattern
- **Control Plane (Panel):** Serves the web UI, manages user accounts, RBAC permissions, server metadata, and issues signed REST/WebSocket credentials. It never executes game binaries directly.
- **Execution Plane (Wings):** Runs natively on the host machine, managing server processes, filesystem operations, archives, and resource telemetry.

### Our Native Windows Adaptation
- **Static Control Plane (`frontend/`):** Hosted on GitHub Pages (`React + Vite + TypeScript`). Connects dynamically to any active backend node via a user-configured **Cloudflare Quick Tunnel (`https://*.trycloudflare.com`)** URL stored in `localStorage`.
- **Local Host Agent (`backend/`):** A lightweight **Node.js + Fastify** daemon running natively on Windows. Instead of Docker containers (which add virtualization overhead on Windows), it spawns game processes directly via `node:child_process` (`spawn`) and monitors them via `pidusage` / `systeminformation`.
- **Node Health Heartbeat:** The frontend polls `/api/health` and `/api/system/stats` to verify tunnel reachability, latency, host CPU/RAM, and active server count.

---

## 3. Server Power State Machine

Pterodactyl enforces a strict 4-state lifecycle to prevent race conditions, duplicate processes, and world corruption:

```text
  [offline] ──(power: start)──▶ [starting] ──(ready pattern detected)──▶ [running]
      ▲                                                                      │
      │                                                                      ▼
  (process exit) ◀────────(timeout SIGKILL fallback)──────── [stopping] ◀──(power: stop)
```

- **`offline`:** No child process is active. Only `start` is permitted.
- **`starting`:** Child process spawned; stdout is monitored for engine-specific readiness markers:
  - **Java Edition:** `Done (X.XXXs)! For help, type "help"`
  - **Bedrock Edition:** `Server started.`
- **`running`:** Server is accepting players. `stop`, `restart`, and `kill` are permitted, as well as `stdin` command execution.
- **`stopping`:** Graceful shutdown command (`stop\n`) written to `stdin`. If the process does not exit within a configurable grace timeout (e.g., 15 seconds), the daemon invokes `taskkill /PID <pid> /T /F` (Windows process tree kill) to prevent orphaned processes.

---

## 4. Multiplexed WebSocket Protocol

Pterodactyl's Wings daemon uses a single bidirectional WebSocket per server session with typed JSON frames:

| Direction | Event Name | Payload / Purpose |
| :--- | :--- | :--- |
| Client → Daemon | `auth` | `{ token: "<JWT>" }` — Authenticates the WebSocket session against server RBAC. |
| Client → Daemon | `send command` | `{ command: "say Hello" }` — Writes command to process `stdin` (checked against RBAC). |
| Client → Daemon | `set state` | `{ state: "start" \| "stop" \| "restart" \| "kill" }` — Triggers power state transition. |
| Daemon → Client | `auth success` | Confirms authentication and sends initial ring-buffer log history. |
| Daemon → Client | `status` | `{ status: "offline" \| "starting" \| "running" \| "stopping" }` — Broadcasts state transitions. |
| Daemon → Client | `console output` | `{ raw: "...", arabic: "...", level: "info"\|"warn"\|"error", timestamp }` — Real-time dual-stream log line. |
| Daemon → Client | `stats` | `{ cpuPercent, memoryBytes, memoryLimitBytes, uptimeMs, playersOnline }` — Periodic telemetry. |

---

## 5. Eggs & Startup Variable Injection System

Pterodactyl abstracts game engines into **Eggs** (command templates + stop rules + readiness regex) and **Variables** (user-configurable parameters).

### Supported Native Eggs
1. **Java Edition Egg (Paper / Purpur / Fabric / Forge / Vanilla):**
   - **Template:** `{{JAVA_BIN}} -Xms{{SERVER_MEMORY}}M -Xmx{{SERVER_MEMORY}}M {{JVM_FLAGS}} -jar {{SERVER_JARFILE}} nogui`
   - **Stop Command:** `stop`
   - **Ready Regex:** `/Done \([^)]+\)! For help, type "help"/i`
2. **Bedrock Edition Egg (Official Bedrock Dedicated Server):**
   - **Template:** `{{BEDROCK_EXE}}`
   - **Stop Command:** `stop`
   - **Ready Regex:** `/Server started\./i`

### Configuration Editor (`server.properties`)
- Parsed key-value representation of `server.properties` (preserving comments on write) exposed through a structured REST API (`GET/PUT /api/servers/:id/properties`) for visual form editing in Arabic.

---

## 6. Subuser Granular Permissions (RBAC) & UX Layout

### Role Matrix
| Permission | Owner (`owner` / المالك) | Admin (`admin` / مشرف عام) | Moderator (`moderator` / مراقب) |
| :--- | :---: | :---: | :---: |
| Manage Users & Roles | ✓ | ✗ | ✗ |
| Create / Delete Servers | ✓ | ✗ | ✗ |
| Edit Startup / Eggs / Properties | ✓ | ✓ | ✗ |
| File Manager (Read / Write / Delete) | ✓ | ✓ | ✗ |
| Start / Stop / Restart Server | ✓ | ✓ | ✗ |
| Install Mods & Plugins (Modrinth) | ✓ | ✓ | ✗ |
| Create / Restore / Delete Backups | ✓ | ✓ | ✗ |
| View Live Console & Stats | ✓ | ✓ | ✓ |
| Execute Whitelisted Commands (`kick`, `ban`, `say`, `list`) | ✓ | ✓ | ✓ |
| Execute Arbitrary Console Commands | ✓ | ✓ | ✗ |

### Server-Scoped Navigation Layout
Following Pterodactyl's operational ergonomics, every server opens into a dedicated workspace with 6 clear tabs (localized in Modern Standard Arabic, RTL):
1. **وحدة التحكم الحية (Console):** Live Arabic-translated + raw terminal, telemetry cards, power controls, command bar.
2. **مدير الملفات (Files):** Sandboxed directory explorer, syntax-aware editor, upload/download, rename, delete.
3. **المودات والإضافات (Mods & Plugins):** Modrinth search with game version & loader filters + one-click install.
4. **النسخ الاحتياطي (Backups):** `.zip` archive creation, size/timestamp metadata, download, restore, delete.
5. **إعدادات التشغيل والخصائص (Startup & Properties):** Egg variables, RAM allocation, Java/Bedrock paths, and `server.properties` form.
6. **إدارة المستخدمين والسجلات (Users & Audit Logs):** Team RBAC management and Arabic-translated audit trail.

---

## 7. Client-Side Streaming Backups & Portable State

### Zero-Host-Storage Streaming Backups
- **Download (`GET /api/servers/:id/backups/stream`):** Pipes `archiver('zip')` directly into the HTTP response stream (`reply.raw`) with `Content-Disposition` exposed via CORS. The `.zip` archive is saved directly to the user's browser/device without consuming host disk space.
- **Restore (`POST /api/servers/:id/backups/restore`):** Accepts a multipart `.zip` upload from the user's device and extracts it into the server directory when the server is `offline`.
- **Browser Metadata Persistence:** The frontend records client-side backup history in `IndexedDB` (`mc_panel_idb`), alongside multi-tunnel connection profiles and UI preferences in `localStorage`.

### Portable JSON State Export / Import
- **Export (`GET /api/system/export`):** Exports users, server profiles, and audit logs as a portable JSON snapshot (Owner only).
- **Import (`POST /api/system/import`):** Upserts server profiles and user accounts transactionally into SQLite.
