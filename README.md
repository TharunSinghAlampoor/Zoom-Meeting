# Sabha Meetings — Video Conferencing & Workplace Platform

**Sabha** (*The Meeting Platform*, built on the Zoom Clone codebase under `Zoom-Clone/`) is a full-stack real-time video conferencing and workplace app powered by **Java 21 + Spring Boot 3.3.5 + MySQL 8.0 + Flyway (`V1`–`V16`)** on the backend, **React 18.3.1 + Vite 6.0.3 + Tailwind CSS 3.4.17** on the frontend, and **STOMP over SockJS + WebRTC Mesh + LiveKit SFU** for signaling and media.

---

## Technology Stack

| Layer | Technologies & Verified Versions |
| --- | --- |
| **Backend Core** | Java 21, Spring Boot `3.3.5` (Web, Validation, Security, Data JPA, WebSocket, Actuator), Lombok |
| **Database & Migrations** | MySQL `8.0` (local) / TiDB Cloud Serverless (prod), Flyway Core & Flyway MySQL (`V1`–`V16`, `20` tables), Hibernate `ddl-auto: validate`, `open-in-view: false` |
| **Authentication & Security** | Spring Security (`STATELESS`, HSTS, strict `prod` CORS headers & `application-prod.yml`), BCrypt, OAuth 2.0 + PKCE, `jjwt` `0.12.6` (HS256 `access` 24h, `refresh` 7d, `join` 2h, `media` 1h), Bucket4j `8.10.1` (`bucket4j-spring-boot-starter:0.12.8`) proxy-safe rate limiting + `is_admin` / `is_banned` checks |
| **Media, Backgrounds & Encryption** | Peer-to-Peer WebRTC Mesh (`<= 4` peers), LiveKit SFU (`io.livekit:livekit-server` `0.17.1`, `livekit-client` `^2.26.3`), `@mediapipe/tasks-vision` `^1.3.0` (`11` virtual backgrounds + blur), Web Crypto `ECDH P-256` + `AES-256-GCM` chat encryption (`e2ee.js`) |
| **Recording & Storage** | LiveKit Composite Egress + Webhook Verification (`MP4` to Cloudflare R2 via AWS S3 SDK `2.29.51` or Cloudinary `1.39.0`), optional `ffmpeg`, browser `MediaRecorder` WebM upload, WebVTT subtitles (`V16`), `video.js` `^8.24.2` |
| **Email & Scheduling** | Brevo (`com.sendinblue:sib-api-v3-sdk` `7.0.0`, `com.squareup.okio:okio:3.6.0`), Spring `@EnableScheduling` (`300000ms` 5-min reminder scan), RFC-5545 `.ics` calendar import/export |
| **API Docs** | `springdoc-openapi-starter-webmvc-ui` `2.6.0` (`/swagger-ui.html`, `/v3/api-docs` in `dev`; disabled in `prod`) |
| **Frontend Core & UI** | React `18.3.1`, React Router DOM `6.28.0`, Axios `1.7.9`, `@stomp/stompjs` `7.0.0`, `sockjs-client` `1.6.1`, `lucide-react` `^1.89.0`, `three` `^0.187.0`, `@fontsource/{inter,lato,plus-jakarta-sans}`, Tailwind CSS `3.4.17` |
| **CI/CD, Containers & Hosting** | GitHub Actions ([backend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/backend-ci-cd.yml), [frontend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/frontend-ci-cd.yml)), Docker Compose (`mysql:8.0`), Non-root multi-stage Backend `Dockerfile` (`appuser:appgroup`), Render (`render.yaml`), Vercel (`vercel.json`) & Cloudflare Pages (`_redirects`, `_headers`) |

---

## How the App Works (Plain-English Overview)

1. **Two Separate Paths for Speed — Regular Actions vs. Live Video:**
   - Everyday actions like signing in, scheduling meetings, sending chat messages, running polls, creating booking pages, and muting people go through standard Spring Boot web APIs and WebSocket messaging.
   - Live camera, microphone, and screen-share streams travel separately over WebRTC or LiveKit so video calls stay smooth even when lots of events happen at once.
2. **Direct Calls for Small Groups, Server Relay for Larger Calls:**
   - When `1` to `4` people are in a call (in `mesh` mode), browsers send video directly to each other to save server bandwidth.
   - Once a 5th person joins (above `sfu-threshold = 4`, or when started in `sfu` mode), the server creates a LiveKit room and smoothly switches everyone in the call over to the LiveKit media server so the call can scale to 50+ participants.
3. **Three Separate Login & Call Tokens:**
   - **Access token (`24` hours):** Keeps you signed into your Sabha account for dashboard, settings, calendar, chat, hub, and host actions.
   - **Refresh token (`7` days):** Saved only as a one-way SHA-256 hash in the database (`refresh_tokens`) so raw tokens are never stored in plain text.
   - **Join token (`2` hours, or `15` minutes while in a waiting room):** Stored only in React memory for the call currently open. It lets signed-in users and unauthenticated guests talk inside that one room without giving access to personal account settings.
4. **Simple 3-Layer Backend Code:**
   - **Controllers** (`17` classes in `com.zoomclone.controller`, including `SignalingController`) accept web requests, check inputs, and verify permissions.
   - **Services** enforce all business rules inside database transactions so partial changes never get saved halfway.
   - **Repositories** (`20` JPA interfaces) read and write data across `20` MySQL tables managed sequentially by Flyway (`V1`–`V16`).
5. **Workplace Suite & Sabha Visual Features:**
   - **Sabha Intro & Auth (`/` -> `/login`):** Starts with the WebGL2 `SideRays` beam + bubble-splash logo reveal ([SabhaIntroPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/SabhaIntroPage.jsx)) and transitions into a micro-interactive glass auth experience with OTP verification and Google/Facebook/X/Microsoft OAuth 2.0.
   - **Workplace Workspace (`/home`, `/meetings`, `/chat`, `/scheduler`, `/hub`):** Gives signed-in users a daily schedule dashboard, interactive meeting calendar with `.ics` import/export, persistent team chat channels, public booking pages (`/book/:slug`), and a Hub for documents, spreadsheets, data tables, whiteboards, notes, and clips—plus synced profile photos, theme modes (`Light`, `Dark`, `System`), and accent colors (`/api/users/me`).
   - **In-Call Polish (`/meeting/:code`):** Features smart solo camera sizing (`640x360` when off; aspect-fit full frame when on), `11` MediaPipe virtual backgrounds, optimistic multi-click floating emoji reactions (supporting compact tiles, screen-share stage, mobile speaker pills, and reduced-motion mode), WebVTT subtitle capture (`V16`), voice/chime recording alerts, breakout rooms, live polls, and ECDH P-256 / AES-256-GCM verification codes.

```mermaid
flowchart TB
    subgraph ClientTier ["1. Frontend App (React 18 + Vite :3000)"]
        SPA["Pages (Intro, Auth, Home, Meetings, Chat, Scheduler, PublicBooking, Hub, Join, Meeting, Admin)"]
        Hooks["Hooks & Utils (useAuth, useMediaDevices, useProcessedVideoStream, useSignaling, useWebRTC, useMeetingRecorder, e2ee, voiceAnnouncements)"]
        Ctx["Contexts (AuthContext, ThemeContext, ToastContext)"]
    end

    subgraph MediaTier ["2. Live Video & Storage"]
        P2PMesh["WebRTC Browser-to-Browser (1 to 4 Peers)"]
        LiveKitSFU["LiveKit Media Server (5+ Peers & Breakout Sub-Rooms)"]
        S3Storage["Cloudflare R2 / S3 OR Local Disk (./recordings)"]
    end

    subgraph SecurityTier ["3. Security Filters (:8080)"]
        HttpFilter["JwtAuthFilter + Bucket4j RateLimitFilter + SecurityConfig"]
        WsFilter["StompAuthChannelInterceptor (WebSocket Auth & Admission Check)"]
    end

    subgraph ControllerTier ["4. REST & WebSocket Endpoints"]
        AuthC["AuthController & UserController"]
        MeetC["MeetingController, RecordingController & WebhookController"]
        RoomC["BreakoutController, PollController & SignalingController"]
        WorkC["CalendarController, ChatChannelController, HubController, SchedulerController & SearchController"]
        ObsC["AdminController, HealthController & Swagger UI"]
    end

    subgraph ServiceTier ["5. Business Logic Layer"]
        CoreS["AuthService, MeetingService, SignalingService, LiveKitService, RecordingService"]
        CollabS["BreakoutService, PollService, EmailService, ReminderScheduler"]
        WorkS["CalendarService, ChatChannelService, HubService, SchedulerService, SearchService, AdminService"]
    end

    subgraph DataTier ["6. Database Layer"]
        Repos["20 Spring Data JPA Repositories"]
        MySQL[("MySQL 8.0 + Flyway V1 to V16 (20 Tables)")]
    end

    SPA --> Hooks
    Hooks --> Ctx
    Hooks -->|"REST API (Axios)"| HttpFilter
    Hooks -->|"WebSocket (SockJS / STOMP)"| WsFilter
    Hooks <-->|"Direct Mesh"| P2PMesh
    Hooks <-->|"LiveKit SFU"| LiveKitSFU

    HttpFilter --> AuthC
    HttpFilter --> MeetC
    HttpFilter --> RoomC
    HttpFilter --> WorkC
    HttpFilter --> ObsC
    WsFilter --> RoomC

    AuthC --> CoreS
    MeetC --> CoreS
    RoomC --> CoreS
    RoomC --> CollabS
    WorkC --> WorkS
    ObsC --> WorkS
    ObsC --> CoreS

    CoreS -->|"Create / Delete Rooms"| LiveKitSFU
    CoreS <-->|"MP4 / WebM Files"| S3Storage

    CoreS --> Repos
    CollabS --> Repos
    WorkS --> Repos
    Repos --> MySQL
```

---

## Database Schema (Flyway `V1`–`V16`)

### How the Database Is Organized

- **Step-by-Step Migrations:** Spring Boot runs Flyway on startup using [`V1__init_schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V1__init_schema.sql) through [`V16__recording_subtitles.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V16__recording_subtitles.sql), bringing the schema to `20` MySQL tables. (`database/schema.sql` contains the earlier baseline `V1`–`V4` setup script.)
- **Guest Friendly:** Columns like `meeting_participants.user_id`, `chat_messages.sender_id`, and `recordings.recorded_by` allow `NULL` values so guests without accounts can join meetings, chat, and vote cleanly.
- **Duplicate Protection:** Unique database keys prevent duplicate user emails (`uk_users_email`), duplicate meeting codes (`uk_meetings_code`), duplicate booking page slugs (`uk_scheduler_pages_slug`), duplicate breakout assignments (`uk_ba_participant`), and duplicate poll option votes (`uk_pv_vote`).

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ MEETINGS : hosts
    USERS ||--o{ MEETING_PARTICIPANTS : joins
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ RECORDINGS : records
    USERS ||--o{ CALENDAR_EVENTS : schedules
    USERS ||--o{ HUB_ASSETS : saves
    USERS ||--o{ SCHEDULER_BOOKING_PAGES : publishes
    USERS ||--o{ CHAT_CHANNELS : creates

    SCHEDULER_BOOKING_PAGES ||--o{ SCHEDULER_BOOKINGS : receives
    CHAT_CHANNELS ||--o{ CHAT_CHANNEL_MEMBERS : has
    CHAT_CHANNELS ||--o{ CHAT_CHANNEL_MESSAGES : contains

    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ CHAT_MESSAGES : logs
    MEETINGS ||--o{ RECORDINGS : stores
    MEETINGS ||--o{ BREAKOUT_ROOMS : splits_into
    MEETINGS ||--o{ POLLS : hosts
    MEETINGS ||--o{ MEETING_INVITES : dispatches

    BREAKOUT_ROOMS ||--o{ BREAKOUT_ASSIGNMENTS : contains
    MEETING_PARTICIPANTS ||--o{ BREAKOUT_ASSIGNMENTS : assigned_to

    POLLS ||--o{ POLL_OPTIONS : defines
    POLLS ||--o{ POLL_VOTES : collects
    POLL_OPTIONS ||--o{ POLL_VOTES : receives
    MEETING_PARTICIPANTS ||--o{ POLL_VOTES : casts
```

| Migration | Tables Added or Updated |
| --- | --- |
| `V1__init_schema.sql` | Creates `users`, `meetings`, `meeting_participants`, `chat_messages`, `recordings` |
| `V2__meetings_step3_fields.sql` | Widens `meetings.passcode`, adds `locked` & `duration_minutes`, sets `ADMITTED` status |
| `V3__refresh_tokens.sql` | Creates `refresh_tokens` (`token_hash`, `expires_at`, `revoked`) |
| `V4__step7_8_features.sql` | Adds DM columns on `chat_messages`, recording metadata, `breakout_rooms`, `breakout_assignments`, `polls`, `poll_options`, `poll_votes` |
| `V5__step8a_cloud_recording.sql` | Adds `COMPLETED` status and `error_message` to `recordings` |
| `V6__step8b_breakout_rooms.sql` | Adds `livekit_room_name` and `closed_at` to `breakout_rooms` |
| `V7__step8c_polls.sql` | Adds `created_by`, `type`, `launched_at`, and `LAUNCHED` status to `polls` |
| `V8__breakout_timer.sql` | Adds `closes_at` countdown timestamp to `breakout_rooms` |
| `V9__meeting_email_notifications.sql` | Adds `reminder_sent_at` & `recording_ready_sent_at` to `meetings`; creates `meeting_invites` |
| `V10__add_admin_flag.sql` | Adds `is_admin` and `is_banned` to `users` |
| `V11__zoom_workplace_features.sql` | Creates `calendar_events`, `hub_assets`, `scheduler_booking_pages`, `scheduler_bookings`, `chat_channels`, `chat_channel_members`, `chat_channel_messages` |
| `V12__meeting_host_passcode.sql` | Adds `host_passcode` to `meetings` so hosts can view or copy room passcodes |
| `V13__user_profile_and_preferences.sql` | Expands `users.avatar_url` to `MEDIUMTEXT` and adds `users.preferences_json` (`MEDIUMTEXT`) |
| `V14__cloudinary_and_auth_otp.sql` | Adds `recordings.public_id` and `users` email verification / OTP columns (`email_verified`, `otp_code`, `otp_purpose`, `otp_expires_at`) |
| `V15__oauth_social_accounts.sql` | Makes `users.password_hash` nullable for social logins, adds `auth_provider`, and creates `oauth_accounts` |
| `V16__recording_subtitles.sql` | Adds `subtitle_vtt` (`MEDIUMTEXT`) to `recordings` for synced subtitle playback |

---

## Repository Structure

```text
Zoom-Clone/
├── .env                          # Single gitignored file holding ALL local APIs & env settings (backend + frontend)
├── .github/workflows/            # GitHub Actions Java 21 backend & React/Vite frontend CI/CD pipelines
│   ├── backend-ci-cd.yml
│   └── frontend-ci-cd.yml
├── docker-compose.yml              # MySQL 8.0 service (port 3306, healthcheck, mysql_data volume)
├── database/schema.sql             # Standalone baseline DDL script (V1..V4 core tables)
├── IMPLEMENTATION_BY_PROMPT.md     # Chronological build log across Prompt 1..22 in plain English
├── MERMAID_DIAGRAMS.md           # Visual architecture, auth, media, and CI/CD diagrams
├── README.md                       # System architecture, setup, CI/CD, API & security guide
├── render.yaml                     # Render Docker Blueprint (rootDir: backend, /api/health, prod profile)
├── backend/                        # Spring Boot 3.3.5 / Java 21 API & Signaling
│   ├── .dockerignore
│   ├── Dockerfile                # Multi-stage Maven build running as non-root appuser:appgroup
│   ├── pom.xml
│   └── src/
│       ├── main/java/com/zoomclone/{config,controller,dto,entity,exception,repository,security,service}
│       └── main/resources/{application.yml,application-prod.yml,db/migration/V1..V16}
└── frontend/                       # React 18 + Vite 6 + Tailwind 3 SPA
    ├── vercel.json                 # Vercel SPA rewrites + edge security headers
    ├── package.json
    ├── vite.config.js
    ├── tailwind.config.js
    ├── public/
    │   ├── _headers                # Cloudflare Pages edge security headers
    │   ├── _redirects              # Cloudflare Pages SPA fallback (/* /index.html 200)
    │   └── images/                 # 3 active Sabha logo/emblem PNGs, 11 virtual backgrounds, 1 join illustration
    └── src/{api,components,context,hooks,pages,styles,utils}
```

---

## Environment Variables

### Single Environment Configuration (`.env`, [application.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml), & [render.yaml](file:///d:/Zoom%20Clone/Zoom-Clone/render.yaml))

All real local API keys and environment variables live in **one gitignored file** at `Zoom-Clone/.env` (read automatically by both Spring Boot via `spring.config.import` and Vite via `envDir: '..'`), while [application.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml) holds only `${VAR:default}` placeholders:

| Variable | Dev Default (`dev` profile) | Production (`prod` / [application-prod.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application-prod.yml)) | Purpose |
| --- | --- | --- | --- |
| `SPRING_PROFILES_ACTIVE` | `dev` | `prod` (set in `render.yaml`) | Activates strict production hardening (no stacktraces, no Swagger UI, no fallback JWT key) |
| `PORT` | `8080` | `8080` | HTTP + SockJS/STOMP server port |
| `DB_URL` | `jdbc:mysql://localhost:3306/zoomclone?...` | Required (TiDB Cloud TLS JDBC URL) | JDBC connection string |
| `DB_USERNAME` / `DB_PASSWORD` | `zoom` / `zoompass` | Required | MySQL / TiDB credentials |
| `JWT_SECRET` | 62-char dev fallback (`>= 32` bytes) | **Strictly Required (`>= 32` bytes, no fallback)** | HS256 signing secret |
| `JWT_EXPIRATION_MS` | `86400000` (24h) | `86400000` | Access token lifetime in ms |
| `JWT_REFRESH_EXPIRATION_MS` | `604800000` (7d) | `604800000` | Refresh token lifetime in ms |
| `FRONTEND_URL` | `http://localhost:3000` | Deployed frontend origin(s) | Comma-separated CORS, SockJS, email & OAuth frontend URL |
| `APP_MEDIA_MODE` (`MEDIA_MODE`) | `auto` | `auto` | Default room mode (`mesh`, `sfu`, or `auto`) |
| `MEDIA_SFU_THRESHOLD` | `4` | `4` | Peer count that triggers switching from mesh to LiveKit SFU |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` / `LIVEKIT_WEBHOOK_SECRET` | `""` | `""` | LiveKit SFU connection & webhook secrets |
| `RECORDING_STORAGE_DIR` | `./recordings` | `./recordings` | Local folder for uploaded WebM recordings |
| `RECORDING_PUBLIC_BASE_URL` | `http://localhost:8080` | `""` | Base URL used when streaming local recordings |
| `RECORDING_FFMPEG_ENABLED` | `false` | `false` | Enables `FFMPEG` recording mode tag when LiveKit Egress is absent |
| `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` / `R2_REGION` / `R2_PUBLIC_URL` | `""` (`region: auto`) | `""` (`region: auto`) | Cloudflare R2 / S3 storage settings (fallback `STORAGE_*`) |
| `EMAIL_PROVIDER` / `EMAIL_API_KEY` / `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | `brevo` / `""` (`TEST_MODE`) / `noreply@zoomclone.local` / `Zoom` | `brevo` / Secret / Configured sender | Brevo email settings (`EMAIL_BASE_URL` & `EMAIL_REMINDER_RATE_MS` default `300000`) |
| `RATE_LIMIT_ENABLED` / `RATE_LIMIT_AUTH_PER_MIN` / `RATE_LIMIT_JOIN_PER_MIN` | `true` / `10` / `20` | `true` / `10` / `20` | Rate limits for login/register (`10/min` per IP) & meeting joins (`20/min`) |

### Frontend (Root `.env` & [vercel.json](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/vercel.json))

| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8080` | REST API base URL |
| `VITE_WS_URL` | `http://localhost:8080/ws` | SockJS + STOMP URL (`https://...` in production, as SockJS requires `http:`/`https:`) |
| `VITE_MEDIA_MODE` | `auto` | Media engine mode override (`auto`, `mesh`, or `sfu`) |
| `VITE_LIVEKIT_URL` | `""` | Optional LiveKit WebSocket override (`wss://...`) |
| `VITE_TURN_URL` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL` | `""` | Optional TURN relay server for strict firewalls |

> [!IMPORTANT]
> Never expose `LIVEKIT_API_SECRET`, `LIVEKIT_WEBHOOK_SECRET`, `R2_ACCESS_KEY_ID`, or `R2_SECRET_ACCESS_KEY` with a `VITE_` prefix in frontend deploys. Keep those secrets strictly on the backend host (`render.yaml` / server environment), and configure CORS on your R2 bucket if streaming recordings from a separate frontend domain.

---

## Quick Start (Local Development)

1. **Start MySQL 8.0** (from `Zoom-Clone/`):
   ```powershell
   docker compose up -d
   ```
   Wait until MySQL is healthy (`localhost:3306`, DB `zoomclone`, user `zoom` / `zoompass`).

2. **Run the Spring Boot Backend** (from `Zoom-Clone/backend`, uses the `dev` profile automatically):
   ```powershell
   mvn spring-boot:run
   ```
   Check health at `http://localhost:8080/api/health` (`{"status":"UP"}`), detailed status at `http://localhost:8080/actuator/health`, and Swagger docs at `http://localhost:8080/swagger-ui.html`.

3. **Run the React Frontend** (from `Zoom-Clone/frontend`; reads `VITE_*` variables from root `Zoom-Clone/.env`):
   ```powershell
   npm install
   npm run dev
   ```
   Open `http://localhost:3000/`.

4. **Build & Test Commands:**
   - **Backend test suite (`mvn -B clean test`):** runs all unit and integration suites under `backend/src/test/java/` (`31` Java files, `115` tests).
   - **Frontend production bundle:**
     ```powershell
     npm run build
     ```

5. **CI/CD & Production Security Architecture:**
   - **GitHub Actions:** [backend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/backend-ci-cd.yml) runs with `permissions: contents: read`, `persist-credentials: false`, MySQL `8.0` service container, Java 21 `mvn -B clean test`, non-root Docker build inspection, and optional `RENDER_DEPLOY_HOOK_URL` trigger on `main`. [frontend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/frontend-ci-cd.yml) runs Node `20`, `npm ci`, `npm audit --omit=dev --audit-level=critical`, and `npm run build`.
   - **Backend & Edge Hardening:** [application-prod.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application-prod.yml) disables Swagger/OpenAPI and detailed Actuator/error payloads in production and mandates `JWT_SECRET` without fallback; [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java) enforces HSTS and explicit CORS headers; [RateLimitFilter.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/RateLimitFilter.java) uses framework-resolved `remoteAddr` (blocking spoofed `X-Forwarded-For` bypasses) and bounded bucket memory (`10,000` entries); [Dockerfile](file:///d:/Zoom%20Clone/Zoom-Clone/backend/Dockerfile) runs as non-root `appuser:appgroup`; [vercel.json](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/vercel.json) and [_headers](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/public/_headers) apply matching frontend edge security headers.

---

## Complete REST API & STOMP Reference

### REST Endpoints

| Domain | Method & Path | Access Rule | Purpose |
| --- | --- | --- | --- |
| **Auth** | `POST /api/auth/register` | Public | Create user account (`201` `UserResponse` without issuing login tokens) |
| **Auth** | `POST /api/auth/login` | Public | Verify email & password, save SHA-256 refresh token, return 24h access + 7d refresh JWTs |
| **Auth** | `GET /api/auth/me` | Signed in (`access`) | Get current user profile, admin/ban status & saved preferences |
| **Profile & Settings** | `GET / PUT / PATCH /api/users/me` | Signed in (`access`) | Read or update display name, avatar image (`MEDIUMTEXT`), and Workplace preferences JSON |
| **Profile & Settings** | `PUT / PATCH /api/users/me/preferences` | Signed in (`access`) | Save theme, avatar accent, audio/video toggles, virtual background & notification preferences |
| **Meetings** | `POST /api/meetings` | Signed in (`access`) | Create a scheduled/instant meeting and add the creator as `HOST` (`201`) |
| **Meetings** | `GET /api/meetings/mine?page=0&size=10` | Signed in (`access`) | List paginated meetings hosted or joined by the current user |
| **Meetings** | `GET /api/meetings/{code}` | Public | Read public meeting summary (`passcodeRequired`, `waitingRoomEnabled`, `locked`) |
| **Meetings** | `POST /api/meetings/{code}/join` | Public or `access` | Join a room (checks ended/locked/passcode rules; returns `WAITING` 15m or `ADMITTED` 2h `joinToken`) |
| **Meetings** | `POST /api/meetings/{code}/livekit-token` | Admitted (`join` or `access`) | Issue a 2h LiveKit token when upgrading a call to SFU mode |
| **Meetings** | `GET /api/meetings/{code}/chat?since=...&limit=50` | Admitted (`join` or `access`) | Fetch public room chat plus private DMs involving the caller |
| **Meetings** | `GET /api/meetings/{code}/waiting` | Host (`access`) | List guests currently in the waiting room |
| **Meetings** | `PATCH /api/meetings/{code}` | Host (`access`) | Update title, passcode (set or clear), room lock, or waiting room toggle |
| **Meetings** | `POST /api/meetings/{code}/invite` | Host (`access`) | Validate emails and send Brevo calendar invites (`.ics`) |
| **Meetings** | `POST /api/meetings/{code}/end` | Host (`access`) | End active call for everyone, notify clients, close LiveKit room, email host if recorded |
| **Meetings** | `POST /api/meetings/{code}/cancel`, `DELETE /api/meetings/{id}` | Host (`access`) | Cancel a `SCHEDULED` meeting (`204`) and send cancellation emails |
| **Calendar** | `GET / POST /api/calendar/events`, `DELETE /api/calendar/events/{id}` | Signed in (`access`) | Manage calendar events (can auto-generate a linked meeting code & passcode) |
| **Calendar** | `GET /api/calendar/events/{id}/ics`, `GET /api/calendar/export.ics`, `POST /api/calendar/import-ics` | Signed in (`access`) | Import/export standard `.ics` calendar schedules |
| **Team Chat** | `GET / POST /api/chat/channels`, `GET / POST /api/chat/channels/{id}/messages` | Signed in (`access`) | Create workplace chat channels (`SPACE`, `DIRECT`, `CHANNEL`) and read/send persistent messages |
| **Hub** | `GET / POST /api/hub/assets`, `GET / PUT / DELETE /api/hub/assets/{id}` | Signed in (`access`) | Create and manage saved documents, spreadsheets, data tables, whiteboards, notes, and clips |
| **Scheduler** | `GET / POST /api/scheduler/pages`, `GET /api/scheduler/bookings` | Signed in (`access`) | Create shareable booking links and view confirmed guest bookings |
| **Scheduler** | `GET /api/scheduler/public/{slug}`, `POST /api/scheduler/bookings` | Public | Load a host's active booking page and confirm a slot (`CONFIRMED`) |
| **Search** | `GET /api/search?q=...` | Signed in (`access`) | Search across meetings, calendar events, chat channels, and Hub items |
| **Recordings** | `POST /api/meetings/{code}/recordings/{start,stop}` (`/recording/*`) | Host (`access`) | Start/stop LiveKit Composite Egress (`MP4` on R2) or upload browser WebM recording |
| **Recordings** | `GET /api/meetings/{code}/recordings`, `/active` | Host / Admitted | List room recordings or check if recording is currently active (`200` / `204`) |
| **Recordings** | `GET /api/recordings/mine`, `GET /{id}/presigned-url`, `GET /{id}/media`, `DELETE /{id}` | Owner / Token | List personal recordings, stream via 1h presigned R2 URL or local byte-range stream, or delete |
| **Webhooks** | `POST /api/webhooks/livekit` | LiveKit Signed/Secret | Update recording status (`COMPLETED` or `FAILED`) when cloud egress finishes |
| **Breakouts** | `GET / POST /api/meetings/{code}/breakout-rooms`, `POST / PATCH /assign`, `POST /{open,close,broadcast,{roomId}/join}` | Admitted / Host | Create `1..50` breakout rooms, assign participants, open/close sub-rooms, broadcast messages, hop rooms |
| **Polls** | `GET / POST /api/meetings/{code}/polls`, `POST / GET /api/polls/{id}/{launch,vote,end,results,share,export}` | Admitted / Host | Create single/multiple-choice polls, vote/update votes, view host-only voter lists, share bars, export CSV |
| **Admin** | `GET /api/admin/{stats,users,meetings}`, `POST /users/{id}/{ban,unban}`, `DELETE /meetings/{id}` | Admin (`is_admin`) | Moderation panel API for user banning, usage stats, and meeting cleanup |
| **Health & Docs** | `GET /api/health`, `/actuator/health`, `/swagger-ui.html`, `/v3/api-docs` | Public | Server & DB health checks and interactive OpenAPI documentation |

> [!NOTE]
> Scheduler bookings (`POST /api/scheduler/bookings`) currently save a `CONFIRMED` slot in `scheduler_bookings` and do not yet auto-generate a `Meeting` room code (`meetingCode`). To host a booked session today, start or schedule a meeting in the **Meetings** / **Home** tab and share its meeting code or join link (`/join?code=...`).

### STOMP WebSocket Destinations (`/ws` with SockJS)

| Client `SEND` (`/app/...`) | Server Output Destination | Purpose |
| --- | --- | --- |
| `/app/room/{code}/join` | `/user/queue/peers`, `/topic/room/{code}`, `/topic/room/{code}/participants` | Enter or rejoin a call, restore `LEFT` -> `ADMITTED`, receive current peer IDs |
| `/app/room/{code}/leave` | `/topic/room/{code}/participants` | Mark caller `LEFT` cleanly and update peer roster |
| `/app/room/{code}/signal` | `/user/{targetId}/queue/signal` | Forward WebRTC offers/answers/ICE candidates and stamp verified `fromId` |
| `/app/room/{code}/chat` | `/topic/room/{code}/chat` or `/user/queue/chat` | Save and deliver room messages or private 1-on-1 DMs |
| `/app/room/{code}/reaction` | `/topic/room/{code}` | Broadcast floating emoji reactions (`CallToolbar` supports continuous multi-click sends) |
| `/app/room/{code}/raise-hand` | `/topic/room/{code}` | Sync raised-hand status |
| `/app/room/{code}/media-state` | `/topic/room/{code}` | Sync mic, camera, and screen-share indicators (blocked if muted by host) |
| `/app/room/{code}/host-action` | `/topic/room/{code}`, `/user/{targetId}/queue/host-action` | Run moderation actions (`MUTE`, `UNMUTE`, `MUTE_ALL`, `LOWER_ALL_HANDS`, `REMOVE`, `LOCK`, `UNLOCK`, `PROMOTE_CO_HOST`, `DEMOTE_CO_HOST`, `ADMIT`, `DENY`, `END`) |
| `/app/room/{code}/breakout` | `/topic/room/{code}`, `/topic/room/{code}-breakout-{n}`, `/user/{id}/queue/host-action` | Open/close breakout sub-rooms and broadcast messages across them |
| Server Events & Errors | `/topic/room/{code}`, `/topic/room/{code}/poll`, `/user/queue/errors` | Deliver recording alerts, poll updates, SFU switch notices, and validation errors |

---

## Frontend Architecture, Routes & UX Details

- **Routes ([App.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/App.jsx)):**
  - Public entry & auth: `/` (`SabhaIntroPage` Google-style dot wave + mosaic reassembly of `/images/sabha-logo-intro.png` with only the S emblem and `sabha` wordmark), `/login` (`LoginPage`), `/register` (`RegisterPage`), `/book/:slug` (`PublicBookingPage` light-themed booking form), `/join` (`WorkplaceJoinRoute` + `Join`).
  - Workplace shell (`AppShell` with `TopBar`, `LeftRail`, mobile bottom nav, and `AiCompanionPanel`): `/home` (`HomePage` compact 4-column mobile quick-action row + clock + schedule + recordings modal), `/meetings` (`MeetingsPage`), `/chat` (`ChatPage`), `/scheduler` (`SchedulerPage`), `/hub` (`HubPage`).
  - Additional routes: `/schedule` (`Schedule`), `/admin` (`AdminRoute` + `AdminDashboard`), `/meeting/:code` (`MeetingPage`), `*` (`NotFound`).
- **Media, Themes & Call Controls:**
  - **Call Frame & Header (`MeetingPage.jsx`, `MeetingHeader.jsx`, `VideoGrid.jsx`, `VideoTile.jsx`, `global.css`, `responsive.css`):** Full-stage solo view uses container queries (`cqw`/`cqh`) so turning the camera off keeps a neat centered tile (`640x360` max) while turning the camera on expands cleanly to match the stream's exact aspect ratio (`--zm-tile-ar`) without black side bars. Both `MeetingHeader` and `PreJoinScreen` use the crisp tight-cropped Sabha emblem (`variant="emblem-tight"`).
  - **Virtual Backgrounds & Filters (`videoEffectsPipeline.js`, `useProcessedVideoStream.js`, `userPreferences.js`):** Real-time MediaPipe Selfie Segmentation supports `Blur` plus `11` real-world studio/office background photos in `public/images/backgrounds/`, alongside color filters and framing options persisted via `/api/users/me/preferences`.
  - **Voice Announcements & E2EE (`voiceAnnouncements.js`, `e2ee.js`):** Plays a gentle chime and female-only Web Speech announcement (`"Recording in progress"`, `"Recording stopped"`), and computes ECDH P-256 + AES-256-GCM verification codes viewable in the `MeetingHeader` Security dialog.
  - **Clean Assets (`public/images/`):** Contains only the `15` actively used image files (`sabha-emblem-tight.png`, `sabha-emblem-transparent.png`, `sabha-logo-intro.png`, `landing/pillar-calling.webp`, and the `11` virtual backgrounds).

---

## Verification Status

For full step-by-step details from Prompt 1 through recent updates, see [IMPLEMENTATION_BY_PROMPT.md](file:///d:/Zoom%20Clone/Zoom-Clone/IMPLEMENTATION_BY_PROMPT.md).

| Check | Status & Scope | Details |
| --- | --- | --- |
| **Full Backend Suite (`mvn -B -o clean test`)** | **115 / 115 Passed (Dec 15, 2026)** | Ran against local MySQL `8.0` across all `31` test `.java` files after CI/CD, Docker, `application-prod.yml`, `SecurityConfig`, `RateLimitFilter`, emoji reaction, and `EmailNotificationsIntegrationTest` updates (`Tests run: 115, Failures: 0, Errors: 0, Skipped: 0`). |
| **Frontend Production Build (`npm run build`)** | **Passed (Dec 15, 2026)** | Ran in `frontend/` after `_headers`, `_redirects`, `vercel.json`, and reaction fixes: `2471` Vite modules transformed cleanly (`dist/_headers` and `dist/_redirects` verified present), exit code `0`. |
| **Frontend Runtime Dependency Audit** | **Passed at Critical (`npm audit --omit=dev --audit-level=critical`)** | `0` critical runtime CVEs (note `react-router-dom` `6.x` carries an upstream `7.x` breaking-major advisory at moderate/high level). |
| **GitHub Actions Pipelines** | **Active on `origin/main`** | Both [backend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/backend-ci-cd.yml) and [frontend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/frontend-ci-cd.yml) verified passing on GitHub Actions. |
