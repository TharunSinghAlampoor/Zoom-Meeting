# Sabha Meetings (Zoom Clone) — Complete Plain-English & Diagram Guide

**Stack:** Java `21`, Spring Boot `3.3.5`, MySQL `8.0` / TiDB Cloud Serverless, Flyway (`V1`–`V16`), JWT (`jjwt` `0.12.6`), Bucket4j (`bucket4j-spring-boot-starter:0.12.8`), LiveKit (`io.livekit:livekit-server:0.17.1` & `livekit-client:^2.26.3`), Cloudinary (`cloudinary-http45:1.39.0`), AWS S3 SDK (`2.29.51` for Cloudflare R2), Spring Mail + Brevo SMTP (`smtp-relay.brevo.com:587`), Maven, BCrypt, Spring Security (`STATELESS` + HSTS + `application-prod.yml`), WebSocket (STOMP + SockJS), Springdoc OpenAPI (`2.6.0`, disabled in `prod`), React `18.3.1`, Vite `6.0.3`, React Router DOM `6.28.0`, Axios `1.7.9`, `@mediapipe/tasks-vision` `^1.3.0`, `three` `^0.187.0`, `video.js` `^8.24.2`, Tailwind CSS `3.4.17`, GitHub Actions CI/CD, Render, Vercel & Cloudflare Pages.

**Codebase Footprint:** `135` main Java files (`17` controllers), `31` backend test Java files (`115` tests), `16` Flyway migrations (`V1`–`V16`, `20` MySQL tables), `109` frontend files under `frontend/src/`, and `15` active images under `frontend/public/images/`.

---

## High-Level System Architecture

### How the App Works (Plain English)

The app keeps everyday user actions separate from live video and audio streams so both stay fast and reliable:

1. **Clean 3-Layer Java Backend:**
   - **Controllers** receive web and WebSocket requests, check input rules, verify the caller (`SecurityUtils`, `MeetingAccessHelper`, `StompPrincipal`), and call the right service.
   - **Services** enforce all business rules inside database transactions (`@Transactional`) while keeping database sessions closed during JSON formatting (`open-in-view: false`).
   - **Repositories** (`20` JPA interfaces over `20` MySQL tables) run SQL queries validated against Flyway migrations `V1`–`V16` on startup (`ddl-auto: validate`).
2. **Three Separate Token Types (`JwtUtil`):**
   - **Access token (`24h`):** Used for dashboard, calendar, chat channels, recordings, scheduler, hub, settings, and admin routes.
   - **Refresh token (`7d`):** Saved only as a one-way SHA-256 hash inside `refresh_tokens`.
   - **Join token (`2h`, or `15m` while waiting):** Kept only in browser tab memory for one open call so guests and hosts can join a room without unlocking account settings.
3. **Unified Single Configuration File:**
   - All API credentials (MySQL, Brevo SMTP, Cloudinary, LiveKit, and Google/Facebook/X/Microsoft OAuth) live in one gitignored root [`.env`](file:///d:/Zoom%20Clone/Zoom-Clone/.env) file, loaded through placeholders inside [`application.yml`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml).
4. **Automatic Video Scaling (`useMediaEngine`):**
   - Small rooms (`1 to 4` people in `mesh` mode) connect browser-to-browser with `useWebRTC` to save server bandwidth.
   - When a 5th caller joins (or when LiveKit SFU mode is configured), calls run on `useLiveKit` (`wss://` LiveKit SFU) so each browser sends only one stream.
5. **Social Login, Animated Auth & Recording Pipeline:**
   - Includes a boy-at-system thread-pull login and registration animation, logo-only **Google, Facebook, X, and Microsoft** OAuth 2.0 + PKCE login buttons, email OTP verification, 3-step Forgot Password recovery, Cloudinary video recording uploads, byte-range video playback, MediaPipe virtual backgrounds, and responsive mobile-to-desktop layouts.

```mermaid
flowchart TB
    subgraph ClientTier ["1. Frontend React App (Vite :3000)"]
        Router["App.jsx Routes (Intro, Auth, Home, Meetings, Chat, Scheduler, Hub, Join, Meeting, OAuthCallback)"]
        Context["ThemeContext, ToastContext, AuthContext"]
        Hooks["useMediaEngine, useLiveKit, useWebRTC, useSignaling, useMeetingRecorder, useProcessedVideoStream"]
    end

    subgraph MediaTier ["2. Live Media & Cloud Storage"]
        Mesh["WebRTC Mesh (1 to 4 Peers)"]
        LiveKit["LiveKit SFU (0.17.1 and 2.26.3)"]
        Storage["Cloudinary Video Storage OR Local Recordings Folder"]
        Mail["Brevo SMTP Email Relay"]
        Social["OAuth Providers (Google, Facebook, X, Microsoft)"]
    end

    subgraph SecurityTier ["3. Security Filters (:8080)"]
        HttpGate["JwtAuthFilter, RateLimitFilter, SecurityConfig"]
        WsGate["StompAuthChannelInterceptor (/ws WebSocket Guard)"]
    end

    subgraph ApiTier ["4. REST & WebSocket Controllers"]
        AuthC["AuthController, OAuthController, UserController"]
        MeetC["MeetingController, RecordingController, WebhookController"]
        RoomC["BreakoutController, PollController, SignalingController"]
        WorkC["CalendarController, ChatChannelController, HubController, SchedulerController, IntegrationStatusController"]
    end

    subgraph DataTier ["5. Service Layer & MySQL"]
        Services["Spring Boot Transactional Services"]
        MySQL[("MySQL 8.0 with 20 Tables (Flyway V1 to V16)")]
    end

    Router --> Context --> Hooks
    Hooks -->|"REST API via Axios"| HttpGate
    Hooks -->|"WebSocket via SockJS STOMP"| WsGate
    Hooks <-->|"Small Call Media"| Mesh
    Hooks <-->|"Scalable SFU Tracks"| LiveKit
    Router <-->|"Browser Redirect"| Social

    HttpGate --> AuthC
    HttpGate --> MeetC
    HttpGate --> RoomC
    HttpGate --> WorkC
    WsGate --> RoomC

    AuthC --> Services
    MeetC --> Services
    RoomC --> Services
    WorkC --> Services

    Services -->|"Room Management"| LiveKit
    Services <-->|"Upload and Stream"| Storage
    Services -->|"OTP and Invites"| Mail
    Services <-->|"Token Exchange"| Social
    Services --> MySQL
```

---

## Prompt 1 — Steps 1 & 2: Project Skeleton, Database Migrations & JWT Auth

### How Steps 1 & 2 Work (Plain English)
1. **Consistent Local Database ([docker-compose.yml](file:///d:/Zoom%20Clone/Zoom-Clone/docker-compose.yml)):** Runs MySQL `8.0` on port `3306` with persistent storage and health checks so local machines and tests behave the same way.
2. **Versioned Database Changes (Flyway `V1`–`V15`):** Every schema update lives in its own ordered SQL migration file instead of letting Hibernate modify live tables directly.
3. **Guests Can Join Calls Smoothly:** Columns like `meeting_participants.user_id`, `chat_messages.sender_id`, and `recordings.recorded_by` allow `NULL` so guest attendees can join, chat, raise hands, and vote without creating an account first.
4. **Stateless Token Security (`JwtUtil`, `JwtAuthFilter`):** Every API request carries a signed `Bearer` JWT (`access` for account routes, `refresh` saved as SHA-256 hash in `refresh_tokens`, or `join` for active call tabs).
5. **Safe Login Errors:** Both wrong passwords and unknown emails return the same generic `401 Invalid email or password` message so attackers cannot guess which emails are registered.

### Database Evolution (`V1` to `V16`)

```mermaid
flowchart LR
    V1["V1: users, meetings, participants, chat, recordings"] --> V2["V2: meeting lock, duration, ADMITTED status"]
    V2 --> V3["V3: refresh_tokens SHA-256 table"]
    V3 --> V4["V4: breakout rooms, polls, private DMs"]
    V4 --> V5["V5: cloud recording COMPLETED & error_message"]
    V5 --> V6["V6: breakout livekit_room_name & closed_at"]
    V6 --> V7["V7: poll types & launched_at"]
    V7 --> V8["V8: breakout closes_at timer"]
    V8 --> V9["V9: meeting_invites & reminder columns"]
    V9 --> V10["V10: admin and ban flags"]
    V10 --> V11["V11: calendar, hub, scheduler, team chat"]
    V11 --> V12["V12: host_passcode column"]
    V12 --> V13["V13: MEDIUMTEXT avatar & preferences_json"]
    V13 --> V14["V14: Cloudinary public_id & user OTP columns"]
    V14 --> V15["V15: oauth_accounts table & nullable password_hash"]
    V15 --> V16["V16: recording subtitle_vtt column"]
```

### Core Schema Relationships

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ OAUTH_ACCOUNTS : links
    USERS ||--o{ MEETINGS : hosts
    USERS ||--o{ MEETING_PARTICIPANTS : joins
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ RECORDINGS : records

    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ CHAT_MESSAGES : logs
    MEETINGS ||--o{ RECORDINGS : stores
    MEETINGS ||--o{ BREAKOUT_ROOMS : splits_into
    MEETINGS ||--o{ POLLS : runs
    MEETINGS ||--o{ MEETING_INVITES : invites

    BREAKOUT_ROOMS ||--o{ BREAKOUT_ASSIGNMENTS : contains
    MEETING_PARTICIPANTS ||--o{ BREAKOUT_ASSIGNMENTS : assigned_to

    POLLS ||--o{ POLL_OPTIONS : defines
    POLLS ||--o{ POLL_VOTES : collects
    POLL_OPTIONS ||--o{ POLL_VOTES : receives
    MEETING_PARTICIPANTS ||--o{ POLL_VOTES : casts
```

### Key Files
- Config & Build: [`pom.xml`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/pom.xml), [`application.yml`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml), [`schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/database/schema.sql)
- Migrations: [`V1__init_schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V1__init_schema.sql) through [`V15__oauth_social_accounts.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V15__oauth_social_accounts.sql)
- Auth & Security: [`SecurityConfig.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java), [`JwtUtil.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/JwtUtil.java), [`JwtAuthFilter.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/JwtAuthFilter.java), [`AuthController.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/AuthController.java), [`AuthService.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/AuthService.java)

---

## Prompt 2 — Step 3: Meetings REST API & Admission Rules

### How Meeting Access Works (Plain English)
1. **Unpredictable 10-Digit Codes:** Meetings receive random `123-456-7890` style codes checked against MySQL for uniqueness.
2. **Route Priority (`SecurityConfig`):** Protected routes such as `/api/meetings/mine` match before wildcard meeting routes so `"mine"` is never read as a room code.
3. **Passcode Edits:** Updating meeting settings preserves the existing passcode if blank, removes it when `clearPasscode` is checked, or hashes and replaces it when changed.
4. **Waiting Room & Host Admission:** Joining an `ENDED` meeting returns `410 Gone`, joining a `locked` room returns `423 Locked`, and wrong passcodes return `401`. Non-hosts enter `WAITING` if the waiting room is enabled; when a room transitions from `SCHEDULED` to `ACTIVE`, `startedAt` is saved automatically.

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: Create Meeting (Host ADMITTED)
    SCHEDULED --> ACTIVE: First Admitted Caller Joins
    SCHEDULED --> [*]: Host Deletes Scheduled Meeting
    SCHEDULED --> ENDED: Host Ends Meeting
    ACTIVE --> ENDED: Host Ends Meeting
    ENDED --> [*]: Future Joins Blocked (410 Gone)
```

```mermaid
flowchart TD
    Req["POST /api/meetings/{code}/join"] --> Exists{"Meeting exists?"}
    Exists -- No --> R404["404 Not Found"]
    Exists -- Yes --> Ended{"Status is ENDED?"}
    Ended -- Yes --> R410["410 Gone"]
    Ended -- No --> Locked{"Room is locked?"}
    Locked -- Yes --> R423["423 Locked"]
    Locked -- No --> Pass{"Passcode valid?"}
    Pass -- No --> R401["401 Unauthorized"]
    Pass -- Yes --> WaitGate{"Waiting room on and caller not Host?"}
    WaitGate -- Yes --> WaitState["Save WAITING + 15m Wait Token"]
    WaitGate -- No --> AdmitState["Save ADMITTED + 2h Join Token"]
```

---

## Prompt 3 — Step 4: Real-Time WebSocket Signaling (STOMP over SockJS)

### How Live Messaging & Moderation Work (Plain English)
1. **WebSocket Security Guard ([StompAuthChannelInterceptor.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/StompAuthChannelInterceptor.java)):** Checks the `Bearer` token on `CONNECT`, rejects anyone removed by the host, and blocks `WAITING` users from sending room actions until admitted.
2. **Fast In-Memory Room Roster ([Room.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/Room.java)):** Live mic, camera, screen-share, and hand-raised states update quickly in server memory without unnecessary database writes.
3. **Anti-Spoofing Signal Relay (`SignalingService`):** Always stamps the real authenticated sender ID (`fromId`) before forwarding WebRTC offers, answers, or ICE candidates.
4. **Clean Multi-Tab & Breakout Disconnect Handling:** Verifies whether another active WebSocket for that user is open before marking them `LEFT`.

```mermaid
sequenceDiagram
    autonumber
    actor Host as Peer A (Host)
    participant Guard as StompAuthChannelInterceptor
    participant Sig as SignalingService + Room
    participant DB as MySQL
    actor Guest as Peer B (Guest)

    Host->>Guard: CONNECT with Bearer joinTokenA
    Guard-->>Host: CONNECTED
    Guest->>Guard: CONNECT with Bearer joinTokenB
    Guard-->>Guest: CONNECTED

    Host->>Sig: SEND /app/room/{code}/join
    Sig-->>Host: /topic/room/{code}/participants [A]

    Guest->>Sig: SEND /app/room/{code}/join
    Sig-->>Guest: /user/queue/peers [A]
    Sig-->>Host: /topic/room/{code}/participants [A, B]

    Host->>Sig: SEND /app/room/{code}/signal (offer to B)
    Sig-->>Guest: /user/queue/signal (offer from A)

    Host->>Sig: SEND /app/room/{code}/chat
    Sig->>DB: Save ChatMessage
    Sig-->>Guest: /topic/room/{code}/chat or DM queue
```

---

## Prompt 4 & 5 — Steps 5, 6 & 6b: React Frontend, WebRTC Mesh & LiveKit SFU

### How Video Calling Works (Plain English)
1. **Session & Room Token Separation ([client.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/client.js), [AuthContext.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/context/AuthContext.jsx)):** Login access tokens persist cleanly, while in-call `joinToken` credentials remain only in active React tab state so closing a tab leaves no stale meeting tokens behind.
2. **Pre-Join Hardware Check ([PreJoinScreen.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/PreJoinScreen.jsx)):** Tests camera, mic, and speaker selection before entering and falls back gracefully when devices are blocked or missing.
3. **Hybrid Mesh-to-SFU Switching ([useMediaEngine.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useMediaEngine.js), [useWebRTC.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useWebRTC.js), [useLiveKit.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useLiveKit.js)):**
   - Small `mesh` rooms (`1 to 4` callers) negotiate directly browser-to-browser (`RTCPeerConnection` perfect negotiation).
   - Once LiveKit is configured (`APP_MEDIA_MODE=auto` or `sfu`) or when a 5th caller joins, [`LiveKitService.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/LiveKitService.java) creates the LiveKit room and issues 2-hour participant tokens while keeping STOMP active for chat, reactions, polls, breakouts, and host moderation.
   - `useLiveKit.js` publishes pre-processed canvas video tracks (`userProvidedTrack: true`), syncs mic mute/unmute after background replacement (`replaceTrack`), preserves `ScreenShareAudio`, and immediately hydrates existing remote participant publications on join.

```mermaid
sequenceDiagram
    autonumber
    actor Peers1to4 as Callers 1 to 4
    participant API as MeetingController + SignalingService
    participant LK as LiveKit SFU Server
    actor Peer5Plus as Caller 5 Plus

    Peers1to4->>API: POST /api/meetings/{code}/join (Mesh if <= 4)
    Peer5Plus->>API: POST /api/meetings/{code}/join (Count > threshold or mode=sfu)
    API->>LK: Create Room ({code}) and Issue LiveKit JWTs
    API-->>Peer5Plus: mediaMode=sfu, livekitUrl, livekitToken
    API-->>Peers1to4: STOMP MEDIA_MODE_SWITCH to sfu
    Peers1to4->>API: POST /api/meetings/{code}/livekit-token
    Peers1to4->>LK: Connect and Publish Video, Audio, ScreenShare
    Peer5Plus->>LK: Connect and Publish Tracks
    LK-->>Peers1to4: Forward Remote Video and Audio Streams
```

---

## Prompt 6–8, 11–14 — Recording, Breakout Rooms, Live Polls & Email Notifications

### How Core Collaboration Features Work (Plain English)
1. **Cloud & Browser Recording ([RecordingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/RecordingService.java), [RecordingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/RecordingController.java), [CloudinaryService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/CloudinaryService.java), [useMeetingRecorder.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useMeetingRecorder.js)):**
   - Supports server-side LiveKit Composite Egress (`.mp4` to Cloudflare R2 + webhook completion) **and** browser `MediaRecorder` WebM upload directly to **Cloudinary** (`zoom-recordings/{meetingCode}`) or local `./recordings/` fallback.
   - If camera and microphone are turned off during a call, `useMeetingRecorder` creates a lightweight animated canvas recording stream so stopping still saves a valid playable video, and enforces a `2500ms` stop timeout plus `180s` upload timeout so Stop Recording never hangs.
   - [`RecordingController.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/RecordingController.java) supports HTTP `206 Partial Content` byte-range streaming (`MAX_STREAM_CHUNK_BYTES = 1MB`) so Video.js seeks cleanly on local/cloud playback, and the HomePage **Meeting Recordings** modal shows an **In Progress** badge with a one-click **Stop Recording** action if a recording was left open.
2. **Isolated Breakout Rooms ([BreakoutService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/BreakoutService.java), [BreakoutPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/BreakoutPanel.jsx)):**
   - Creates `2..50` isolated sub-rooms (`{code}-breakout-{n}`) with separate LiveKit tokens, countdown timer (`closesAt`), drag-and-drop assignment, host broadcasts, and automatic reunion when closed.
3. **Real-Time Polls with Host Privacy ([PollService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/PollService.java), [PollsPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/PollsPanel.jsx)):**
   - Guests can cast or switch votes cleanly while receiving `409 Conflict` on duplicate identical votes; only the host receives voter name breakdowns while shared room results show counts and percentages.
4. **Brevo SMTP Invites & Reminders ([EmailService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/EmailService.java), [ReminderScheduler.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/ReminderScheduler.java)):**
   - Uses Spring `JavaMailSender` via Brevo SMTP (`smtp-relay.brevo.com:587`) to send meeting invites with `.ics` attachments, registration OTPs, password reset OTPs, cancellation notices, and recording-ready links, safely degrading to console OTP logs if SMTP keys are left blank.

```mermaid
flowchart TD
    HostRec["Host Clicks Record / REC Badge"] --> StartApi["POST /api/meetings/{code}/recordings/start"]
    StartApi --> ModeCheck{"Cloud Egress Ready?"}
    ModeCheck -- Yes --> Egress["Start LiveKit Composite Egress"]
    ModeCheck -- No --> MediaRec["useMeetingRecorder (Camera/Screen/Audio or Canvas Fallback)"]

    Egress --> StopClick["Host Clicks Stop Rec / REC / End"]
    MediaRec --> StopClick
    StopClick --> FinishBlob["finishCapture (2.5s safety guard)"]
    FinishBlob --> StopApi["POST /api/meetings/{code}/recordings/stop (180s timeout)"]

    StopApi --> Dest{"Cloudinary Configured?"}
    Dest -- Yes --> Cloud["Upload to Cloudinary secure_url"]
    Dest -- No --> Disk["Save to ./recordings/ + 206 Byte-Range /media Stream"]
    Cloud --> Play["Dashboard VideoJsPlayer Playback & Download"]
    Disk --> Play
```

---

## Prompt 15–16 — Rate Limiting, Admin Console & Sabha Workplace Suite

### How Moderation & Workplace Features Work (Plain English)
1. **Abuse Protection (`RateLimitFilter`):** Bucket4j limits `/api/auth/*` to `10 req/min` per IP (excluding read-only `/api/auth/oauth/providers`) and `/api/meetings/*/join` to `20 req/min`, returning `429 Too Many Requests` cleanly.
2. **Admin Console ([AdminDashboard.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/AdminDashboard.jsx), [AdminService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/AdminService.java)):** Lets admins view counts, search/ban/unban users (blocking future logins and revoking refresh tokens immediately), and delete meetings cleanly.
3. **Sabha Workplace Pages ([AppShell.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/layout/AppShell.jsx)):**
   - **Home ([HomePage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/HomePage.jsx)):** Live clock, compact 4-column quick actions (`New meeting`, `Join`, `Schedule`, `My Notes`), daily schedule view, and Recordings modal.
   - **Meetings ([MeetingsPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/MeetingsPage.jsx)):** Monthly calendar, `.ics` import/export, Google Calendar links, and meeting management.
   - **Chat ([ChatPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/ChatPage.jsx)), Scheduler ([SchedulerPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/SchedulerPage.jsx), [PublicBookingPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/PublicBookingPage.jsx)) & Hub ([HubPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/HubPage.jsx)):** Persistent team channels, shareable public booking links, and collaborative workspace notes/docs/whiteboards.
   - **Call Polish:** ECDH P-256 E2EE chat verification code in [`MeetingHeader.jsx`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/MeetingHeader.jsx), `11` MediaPipe virtual backgrounds, female voice recording notices, and adaptive camera framing in [`VideoGrid.jsx`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/VideoGrid.jsx) & [`VideoTile.jsx`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/VideoTile.jsx).

```mermaid
flowchart TB
    Shell["AppShell (TopBar + LeftRail + Mobile Nav + Workspace Summary)"] --> Home["HomePage (Clock, Quick Actions, Schedule & Recordings)"]
    Shell --> Meetings["MeetingsPage (Calendar & .ics Sync)"]
    Shell --> Chat["ChatPage (Persistent Team Channels)"]
    Shell --> Sched["SchedulerPage & PublicBookingPage (/book/:slug)"]
    Shell --> Hub["HubPage (Docs, Whiteboards & Notes)"]
    Shell --> Prefs["WorkplaceSettingsModal (/api/users/me/preferences)"]
```

---

## Prompt 17–19 — OTP Registration, 3-Step Forgot Password & Integration Diagnostics

### How Email Verification & Recovery Work (Plain English)
1. **Signup Verification (`POST /api/auth/register` -> `/verify-otp`):** Registers the account, stores a 6-digit OTP (`otp_expires_at = +10m`), and dispatches it over Brevo SMTP (or logs to console if SMTP keys are empty).
2. **3-Step Forgot Password ([LoginPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/LoginPage.jsx)):**
   - **Step 1:** Verifies the registered email exists (`POST /api/auth/forgot-password`) and mails a 6-digit reset OTP.
   - **Step 2:** Confirms the 6-digit code matches before showing password fields (`POST /api/auth/verify-reset-otp`).
   - **Step 3:** Validates matching new password + confirm password twice (`POST /api/auth/reset-password`) and updates BCrypt credentials.
3. **Readiness Endpoint ([IntegrationStatusController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/IntegrationStatusController.java)):** `GET /api/integrations/status` returns safe boolean flags for Brevo SMTP, Cloudinary, LiveKit (`mediaMode`), and OAuth providers without exposing any secret keys.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant LoginUI as LoginPage (3-Step UI)
    participant AuthC as AuthController + AuthService
    participant Mail as EmailService (Brevo SMTP)
    participant DB as MySQL (users OTP columns)

    User->>LoginUI: Click Forgot password and enter email
    LoginUI->>AuthC: POST /api/auth/forgot-password
    AuthC->>DB: Verify email and save 6-digit OTP (10m expiry)
    AuthC->>Mail: Send OTP email via Brevo SMTP
    AuthC-->>LoginUI: 200 OK Move to Step 2

    User->>LoginUI: Enter 6-digit OTP
    LoginUI->>AuthC: POST /api/auth/verify-reset-otp
    AuthC-->>LoginUI: 200 OK Move to Step 3

    User->>LoginUI: Enter newPassword and confirmPassword
    LoginUI->>AuthC: POST /api/auth/reset-password
    AuthC->>DB: Hash password, clear OTP, mark emailVerified
    AuthC-->>LoginUI: 200 OK Return to Sign in with success banner
```

---

## Prompt 20–21 — Boy-at-System Thread-Pull Auth, Social OAuth (`Google, Facebook, X, Microsoft`) & Responsive UI

### How the Auth Stage & Social OAuth Work (Plain English)
1. **Top Header Account Buttons ([AuthLayout.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/auth/AuthLayout.jsx)):** Removed the header **Join a meeting** link and placed **Sign in** and **Create account** separately in the top-right bar alongside the Sabha brand logo. Clicking either option triggers/replays the thread-pull animation immediately.
2. **Boy-at-System Thread-Pull Choreography ([BoyAtSystemScene.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/auth/BoyAtSystemScene.jsx), [animated-auth.css](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/styles/animated-auth.css)):**
   - Displays a vector boy seated in a swivel chair in front of his desktop monitor (displaying [sabha-emblem-tight.png](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/public/images/sabha-emblem-tight.png)), keyboard, and mouse.
   - Using 2-bone inverse kinematics (`solveArmIK`), his arm reaches up to the hanging cord ring (`0 to 260ms`), pulls the thread downward (`420ms` trigger -> glowing pulse travels along the overhead wire -> `zaFormPullReveal` drops the transparent `GlassCard` form into view), and settles smoothly back to his desk (`1040ms`). Clicking the pull ring replays the tug anytime.
3. **Icon-Only Brand Logos (`Google`, `Facebook`, `X`, `Microsoft`) ([SocialAuthButtons.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/auth/SocialAuthButtons.jsx)):**
   - Renders four custom crisp SVG logos (`GoogleLogo`, `FacebookLogo`, `XLogo`, `MicrosoftLogo`) inside wrap-friendly glass tiles without repeating full company names in the buttons.
   - Clicking any logo calls `GET /api/auth/oauth/authorize/{provider}?format=json`. When OAuth keys exist in [`.env`](file:///d:/Zoom%20Clone/Zoom-Clone/.env), the user redirects to the real Google/Facebook/X/Microsoft consent page (`PKCE S256` on Google, X, and Microsoft; `state` CSRF guard on all 4), returns to [`OAuthController.java`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/OAuthController.java), links or creates `User` + `OAuthAccount` (`V15`), and swaps a single-use short-lived `code` inside [`OAuthCallbackPage.jsx`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/OAuthCallbackPage.jsx) for a full 24-hour Sabha JWT + refresh token.
   - If provider keys are still blank in `.env`, the backend returns HTTP `503` with the exact `.env` variable names and callback URL (`http://localhost:8080/api/auth/oauth/callback/{provider}`) so the UI displays a clear copyable setup guide instead of crashing.
4. **All-Device Responsiveness:** Adjusted Auth stage heights (including `@media (max-height: 760px)`), tablet grid columns, flex-wrapped small-phone header/social rows, mobile `MeetingHeader` badge sizing (`REC` always visible on `360px+`), and compact `BottomToolbar` buttons across phones, tablets, and desktops.

### Thread-Pull Entrance & Social OAuth Diagrams

```mermaid
flowchart LR
    Click["Open Auth Page or Click Sign in / Create account"] --> Reach["Boy Reaches from Keyboard to Hanging Cord (0 to 260ms)"]
    Reach --> Tug["Pulls Thread Downward 52px (solveArmIK + Wire Pulse)"]
    Tug --> Drop["Transparent GlassCard Glides Down (zaFormPullReveal)"]
    Drop --> Ready["Cord Springs Back & Boy Settles at System (1040ms)"]
```

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as SocialAuthButtons / OAuthCallbackPage
    participant Ctrl as OAuthController + OAuthService
    participant Ext as Google / Facebook / X / Microsoft
    participant DB as MySQL (users + oauth_accounts)

    User->>UI: Click Logo Button (Google, Facebook, X, or Microsoft)
    UI->>Ctrl: GET /api/auth/oauth/authorize/{provider}?format=json
    alt Provider Keys Missing in .env
        Ctrl-->>UI: 503 Setup Card with Env Variable Names and Callback URL
    else Provider Keys Configured
        Ctrl-->>UI: 200 Authorize URL with CSRF state and PKCE challenge
        UI->>Ext: Redirect Browser to Official Provider Consent Screen
        Ext-->>Ctrl: GET /api/auth/oauth/callback/{provider} (code + state)
        Ctrl->>Ext: Exchange Code and Fetch Profile / Email
        Ctrl->>DB: Link Existing Account or Create User + OAuthAccount
        Ctrl-->>UI: 302 /oauth/callback with Single-Use Exchange Code
        UI->>Ctrl: POST /api/auth/oauth/exchange
        Ctrl-->>UI: 200 AuthResponse (Access JWT + Refresh Token) to /home
    end
```

---

## Prompt 22 & Security Hardening — SideRays Intro, Auth Refresh, Recording Playback, Emoji Reactions & Production CI/CD

### What Was Added & Fixed (Plain English)
1. **`SideRays` Intro & Login UI Redesign ([SideRays.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/backgrounds/SideRays.jsx), [SabhaIntroPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/SabhaIntroPage.jsx), [LoginPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/LoginPage.jsx)):**
   - Added a WebGL2 `SideRays` top-right beam background shader that reaches center screen, splashes animated bubbles, and forms the Sabha logo without an artificial center glow circle.
   - Refreshed the Login / Auth palette, input focus/error states, tactile button feedback, and `prefers-reduced-motion` support across [GlassCard.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/ui/GlassCard.jsx) and [animated-auth.css](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/styles/animated-auth.css).
2. **Secure Recording Playback & Subtitles (`V16`, [RecordingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/RecordingController.java), [VideoPlayer.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/VideoPlayer.jsx)):**
   - Added `subtitle_vtt` persistence (`V16`), scoped `media` JWT tokens (`JwtUtil.TOKEN_TYPE_MEDIA`, 1h TTL) for streaming/downloading recordings securely, and improved player error handling and byte-range playback.
3. **In-Meeting Emoji Reactions Fix ([MeetingPage.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/MeetingPage.jsx), [BottomToolbar.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/BottomToolbar.jsx), [VideoTile.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/VideoTile.jsx), [SignalingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/SignalingService.java)):**
   - Fixed invisible reactions under `prefers-reduced-motion: reduce`, added explicit `z-20` overlay stacking and compact-tile clamping (`bottom-6 h-14`), wired reactions to screen-share stage tiles and mobile speaker pills ([VideoGrid.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/VideoGrid.jsx)), closed `MeetingSettingsModal` upon selecting a quick reaction, added immediate optimistic local bubbles with STOMP echo correlation, and added admitted-participant DB fallback in `SignalingService.sendReaction` (covered in `SignalingServiceTest` & `WebSocketIntegrationTest`).
4. **Java 21 Production CI/CD & Multi-Layer Security ([backend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/backend-ci-cd.yml), [frontend-ci-cd.yml](file:///d:/Zoom%20Clone/Zoom-Clone/.github/workflows/frontend-ci-cd.yml), [render.yaml](file:///d:/Zoom%20Clone/Zoom-Clone/render.yaml)):**
   - **Workflows:** Least-privilege `permissions: contents: read`, `concurrency` cancellation on non-`main` refs, `persist-credentials: false`, tracked `.env` leak checks, Java 21 + MySQL `8.0` (`127.0.0.1:3306`) `mvn -B clean test`, non-root Docker verification (`appuser:appgroup` in [Dockerfile](file:///d:/Zoom%20Clone/Zoom-Clone/backend/Dockerfile) + [`.dockerignore`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/.dockerignore)), `npm audit --omit=dev --audit-level=critical`, Vite production build, and `main`-only `RENDER_DEPLOY_HOOK_URL` trigger.
   - **Production App & Edge Security:** Created [application-prod.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application-prod.yml) (requires `JWT_SECRET` with no fallback, disables Swagger UI, Actuator health details, and error stack traces in `prod`), enforced HSTS & explicit CORS headers in [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java), hardened [RateLimitFilter.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/RateLimitFilter.java) against spoofed `X-Forwarded-For` headers and unbounded map growth, and configured SPA rewrites + security headers for Vercel ([vercel.json](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/vercel.json)) and Cloudflare Pages ([`_redirects`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/public/_redirects), [`_headers`](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/public/_headers)).

---

## Verification & Test Ledger

| Verification Check | Observed Status & Scope | Details |
| --- | --- | --- |
| **Backend Maven Suite (`mvn -B -o clean test`)** | **115 / 115 Passed (Dec 15, 2026)** | Ran cleanly across all `31` test `.java` files (`Tests run: 115, Failures: 0, Errors: 0, Skipped: 0`), including `SignalingServiceTest`, `WebSocketIntegrationTest` (with UTF-8 emoji reactions), `AdminAndRateLimitUnitTest` (with `X-Forwarded-For` spoof guard), and stabilized `EmailNotificationsIntegrationTest`. |
| **Frontend Production Build (`npm run build`)** | **Passed (Dec 15, 2026)** | Transformed `2471` Vite modules cleanly (`dist/_headers` and `dist/_redirects` verified in `dist/`), exit code `0`; `npm audit --omit=dev --audit-level=critical` exited cleanly (`0`). |
| **GitHub Actions CI/CD** | **Passing on `main`** | Backend CI/CD (Java 21 + MySQL 8 + Docker) and Frontend CI/CD (Node 20 + Vite) run automatically on path pushes/PRs. |
| **Codebase Inventory** | **Observed on Disk** | `135` main `.java` files (`17` controllers), `31` test `.java` files, `16` Flyway migrations (`V1`–`V16`), `20` JPA repositories/tables, `109` files under `frontend/src/`, and `15` active images under `frontend/public/images/`. |
| **IDE Settings** | **Configured** | [`settings.json`](file:///d:/Zoom%20Clone/.vscode/settings.json) keeps Eclipse/Java language server settings tuned for Maven + Lombok. |
