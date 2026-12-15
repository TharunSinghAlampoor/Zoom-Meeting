# Sabha Meetings — Visual Architecture & Mermaid Diagrams

Plain-English visual guide to how **Sabha Meetings** works end to end across the React frontend, Spring Boot backend, WebRTC/LiveKit media servers, MySQL (`V1`–`V16`), and GitHub Actions CI/CD deployment.

---

## 1. Full System Overview

How browser screens, REST APIs, WebSockets, video servers, storage, and MySQL connect together.

```mermaid
flowchart TB
    subgraph ClientApp ["Frontend App (React 18 + Vite :3000)"]
        Screens["Pages: Intro, Login, Home, Meetings, Chat, Scheduler, PublicBook, Hub, Join, Call, Admin"]
        Hooks["Hooks & Tools: useAuth, useMediaDevices, useProcessedVideoStream, useSignaling, useWebRTC, e2ee, voiceAnnouncements"]
    end

    subgraph SecurityLayer ["Backend Security Gates (:8080)"]
        HttpGate["JwtAuthFilter + Bounded RateLimitFilter + HSTS/CORS"]
        WsGate["StompAuthChannelInterceptor (/ws WebSocket auth)"]
    end

    subgraph BackendAPI ["Controllers & Services (Spring Boot 3.3.5)"]
        AuthSys["AuthService & UserService"]
        MeetSys["MeetingService, SignalingService, LiveKitService & RecordingService"]
        CollabSys["BreakoutService, PollService, EmailService & ReminderScheduler"]
        WorkSys["CalendarService, ChatChannelService, HubService, SchedulerService, SearchService & AdminService"]
    end

    subgraph MediaStorage ["Video Media & Storage"]
        Mesh["WebRTC Browser-to-Browser (1 to 4 peers)"]
        SFU["LiveKit Media Server (5+ peers & breakout rooms)"]
        Storage["Cloudflare R2 / S3 OR Local Folder (./recordings)"]
    end

    DB[("MySQL 8.0 Database (Flyway V1 to V16 — 20 Tables)")]

    Screens --> Hooks
    Hooks -->|"REST API calls"| HttpGate
    Hooks -->|"Real-time STOMP WebSocket"| WsGate
    Hooks <-->|"Direct video"| Mesh
    Hooks <-->|"SFU video & screen share"| SFU

    HttpGate --> AuthSys
    HttpGate --> MeetSys
    HttpGate --> WorkSys
    WsGate --> MeetSys

    MeetSys --> CollabSys
    MeetSys -->|"Room & egress API"| SFU
    MeetSys <-->|"MP4 / WebM files"| Storage

    AuthSys --> DB
    MeetSys --> DB
    CollabSys --> DB
    WorkSys --> DB
```

---

## 2. Sign Up, Login & Token Isolation

Account login keeps long-lived credentials safe while meeting calls use temporary in-memory room tokens.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant API as AuthController + AuthService
    participant DB as MySQL (users, refresh_tokens)
    participant Filter as JwtAuthFilter

    User->>API: POST /api/auth/register (name, email, password)
    API->>DB: Save user with BCrypt password hash
    API-->>User: 201 Created (user info only, no auto login)

    User->>API: POST /api/auth/login (email, password)
    API->>DB: Verify user & save SHA-256 hash of 7-day refresh token
    API-->>User: 200 OK (24h accessToken + 7d refreshToken)

    User->>Filter: GET /api/auth/me (Bearer accessToken)
    Filter-->>User: 200 OK User profile & preferences (rejects join/refresh tokens)
```

---

## 3. Joining a Meeting & Waiting Room Admission

Every meeting follows clear room states (`SCHEDULED`, `ACTIVE`, `ENDED`) and waiting-room checks before letting callers into the live room.

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: Host creates meeting
    SCHEDULED --> ACTIVE: First admitted caller joins
    SCHEDULED --> [*]: Host cancels scheduled meeting
    SCHEDULED --> ENDED: Host ends meeting
    ACTIVE --> ENDED: Host ends meeting for all
    ENDED --> [*]: Future joins blocked (410 Gone)
```

```mermaid
flowchart TD
    JoinReq["POST /api/meetings/{code}/join"] --> CheckRoom{"Room active & unlocked & valid passcode?"}
    CheckRoom -- "No" --> Reject["Return 401, 404, 410, or 423 error"]
    CheckRoom -- "Yes" --> WaitCheck{"Waiting room ON & caller is not Host?"}
    WaitCheck -- "Yes" --> Waiting["Save WAITING status & issue 15m waiting token"]
    Waiting --> HostAdmit["Host clicks Admit -> swap full 2h join token in memory"]
    WaitCheck -- "No" --> Admitted["Save ADMITTED status & enter live call stage"]
    HostAdmit --> Admitted
```

---

## 4. Automatic Mesh-to-LiveKit Upgrade (5+ Peers)

Small groups connect browser-to-browser (`<= 4` peers), and larger meetings automatically switch everyone onto LiveKit SFU without dropping the call.

```mermaid
sequenceDiagram
    autonumber
    actor SmallGroup as Peers 1 to 4 (Mesh Mode)
    participant Server as Spring Boot + STOMP
    participant LiveKit as LiveKit SFU Server
    actor FifthPeer as Peer 5+

    SmallGroup->>Server: POST /join -> WebRTC direct browser connections
    FifthPeer->>Server: POST /join (admitted peers > 4)
    Server->>LiveKit: Create SFU room for meetingCode
    Server-->>FifthPeer: Return mediaMode = sfu + LiveKit token
    Server-->>SmallGroup: Broadcast MEDIA_MODE_SWITCH -> sfu
    SmallGroup->>Server: POST /livekit-token (exchange joinToken)
    SmallGroup->>LiveKit: Connect & publish mic, camera, screen share
    FifthPeer->>LiveKit: Connect & publish media
```

---

## 5. Call Recording, Breakouts & Polls

```mermaid
flowchart TB
    Call["Host in Live Meeting"] --> Rec["Recording"]
    Call --> Brk["Breakout Rooms (1 to 50)"]
    Call --> Polls["Live Polls"]

    Rec -->|"LiveKit + R2 keys set"| CloudRec["Server records MP4 to R2 -> Webhook -> 1h Play URL"]
    Rec -->|"Local dev / no R2"| LocalRec["Browser MediaRecorder uploads WebM to ./recordings"]

    Brk --> CreateBrk["Create rooms & assign participants (auto or manual)"]
    CreateBrk --> OpenBrk["Move peers into isolated {code}-breakout-{n} sub-rooms"]
    OpenBrk --> HostBrk["Broadcast banner messages, hop rooms, or Close All Rooms"]

    Polls --> LaunchPoll["Host creates & launches poll -> slide-down voting banner"]
    LaunchPoll --> VotePoll["Peers vote or switch vote (duplicate returns 409)"]
    VotePoll --> SharePoll["Host sees voter names; shared modal shows percentages only + CSV export"]
```

---

## 6. Sabha Workplace Features & Database ER Diagram

```mermaid
flowchart TB
    Shell["Sabha Workplace Shell (Home, Meetings, Chat, Scheduler, Hub)"] --> Home["HomePage: clock, 4-icon mobile row, daily schedule, recordings"]
    Shell --> Calendar["MeetingsPage: calendar view, Google Cal links & .ics import/export"]
    Shell --> Chat["ChatPage: persistent team spaces & channels"]
    Shell --> Sched["SchedulerPage (/scheduler) & PublicBookingPage (/book/:slug)"]
    Shell --> Hub["HubPage: docs, spreadsheets, tables, whiteboards, notes, clips"]
    Shell --> Prefs["WorkplaceSettingsModal: Light/Dark theme, 11 backgrounds, avatar sync"]
```

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ OAUTH_ACCOUNTS : links
    USERS ||--o{ MEETINGS : hosts
    USERS ||--o{ MEETING_PARTICIPANTS : joins
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ RECORDINGS : records
    USERS ||--o{ CALENDAR_EVENTS : schedules
    USERS ||--o{ HUB_ASSETS : creates
    USERS ||--o{ SCHEDULER_BOOKING_PAGES : owns
    USERS ||--o{ CHAT_CHANNELS : starts

    SCHEDULER_BOOKING_PAGES ||--o{ SCHEDULER_BOOKINGS : receives
    CHAT_CHANNELS ||--o{ CHAT_CHANNEL_MEMBERS : includes
    CHAT_CHANNELS ||--o{ CHAT_CHANNEL_MESSAGES : holds

    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ CHAT_MESSAGES : logs
    MEETINGS ||--o{ RECORDINGS : saves
    MEETINGS ||--o{ BREAKOUT_ROOMS : splits_into
    MEETINGS ||--o{ POLLS : runs
    MEETINGS ||--o{ MEETING_INVITES : sends

    BREAKOUT_ROOMS ||--o{ BREAKOUT_ASSIGNMENTS : assigns
    MEETING_PARTICIPANTS ||--o{ BREAKOUT_ASSIGNMENTS : joins

    POLLS ||--o{ POLL_OPTIONS : defines
    POLLS ||--o{ POLL_VOTES : gathers
    POLL_OPTIONS ||--o{ POLL_VOTES : receives
    MEETING_PARTICIPANTS ||--o{ POLL_VOTES : submits
```

---

## 7. GitHub Actions CI/CD & Hardened Deployment Flow

```mermaid
flowchart TB
    DevPush["Push or PR to main / master"] --> Paths{"Changed Paths"}

    Paths -->|"backend/** or backend-ci-cd.yml"| BWorkflow["Backend CI/CD (permissions: contents read)"]
    Paths -->|"frontend/** or frontend-ci-cd.yml"| FWorkflow["Frontend CI/CD (permissions: contents read)"]

    BWorkflow --> BChecks["No Tracked .env Guard -> MySQL 8.0 Service -> JDK 21 mvn clean test"]
    BChecks --> BDocker["Docker Build -> Assert Non-Root User appuser:appgroup"]
    BDocker -->|"main branch + RENDER_DEPLOY_HOOK_URL"| RenderDeploy["Render Blueprint (application-prod.yml, /api/health, TiDB Cloud TLS)"]

    FWorkflow --> FChecks["Node 20 npm ci -> npm audit --audit-level=critical -> Vite npm run build"]
    FChecks --> EdgeHost["Vercel (vercel.json) or Cloudflare Pages (_redirects + _headers)"]
```
