# Zoom Clone — Full-Stack Video Conferencing Platform

Real-time video conferencing web application built with **Java 21 + Spring Boot 3.3.5 + MySQL 8 + Flyway** on the backend, **React 18 + Vite 6 + Tailwind CSS 3** on the frontend, and dual-plane signaling & media transport powered by **STOMP over SockJS + WebRTC Mesh + LiveKit SFU** (`<= 4` peers P2P mesh, `> 4` peers automatic SFU upgrade).

---

## Technology Stack

| Layer | Technologies & Exact Versions |
| --- | --- |
| **Backend Core** | Java 21, Spring Boot `3.3.5` (Web, Validation, Security, Data JPA, WebSocket, Actuator), Lombok |
| **Database & Migrations** | MySQL `8.0`, Flyway Core & Flyway MySQL (`V1`–`V7`), Hibernate `ddl-auto: validate`, `open-in-view: false` |
| **Authentication & Security** | Spring Security (`STATELESS`), BCrypt, `jjwt` `0.12.6` (HS256 `access` 24h, `refresh` 7d, `join` 2h) |
| **Media Plane & Recording** | Peer-to-Peer WebRTC Mesh (`<= 4` peers), LiveKit SFU (`io.livekit:livekit-server` `0.17.1`, `livekit-client` `^2.26.3`), LiveKit Egress + Webhook Verification (`MP4` to Cloudflare R2 via AWS S3 SDK `2.29.51`), optional `ffmpeg`, browser `MediaRecorder` WebM upload |
| **API Docs** | `springdoc-openapi-starter-webmvc-ui` `2.6.0` (`/swagger-ui.html`, `/v3/api-docs`) |
| **Frontend Core** | React `18.3.1`, React Router DOM `6.28.0`, Axios `1.7.9`, `@stomp/stompjs` `7.0.0`, `sockjs-client` `1.6.1`, `video.js` `^8.24.2`, Vite `6.0.3`, Tailwind CSS `3.4.17` (`darkMode: 'class'`) |
| **Containerization** | Docker Compose (`mysql:8.0` healthchecked), Multi-stage Backend `Dockerfile` (`maven:3.9.9-eclipse-temurin-21` -> `eclipse-temurin:21-jre-alpine`) |

---

## High-Level System Architecture

### Theoretical Overview

1. **Control-Plane / Media-Plane Separation:**
   - **Control Plane (HTTP REST + STOMP over SockJS):** Owns user registration/login, meeting CRUD, waiting room admission queues, peer discovery, chat persistence (group & 1-on-1 DMs), live reactions, raised hands, breakout rooms, live polls, recording metadata, and host moderation.
   - **Media Plane (Hybrid Mesh + LiveKit SFU):** Keeps small dev rooms (`<= 4` admitted participants in `mesh` mode) peer-to-peer over WebRTC (`RTCPeerConnection` + Perfect Negotiation) and transparently upgrades rooms to **LiveKit SFU** once the 5th participant joins (or starts directly in `sfu` mode in production).
2. **Three-Token Strict Security Isolation (`JwtUtil`, `JwtAuthFilter`, `StompAuthChannelInterceptor`):**
   - `typ="access"` (`24h`): authenticates REST APIs (`/api/auth/me`, `/api/meetings/mine`, `/api/recordings/mine`, host endpoints).
   - `typ="refresh"` (`7d` with UUID `jti`): SHA-256 hashed (`token_hash`) and persisted in `refresh_tokens` on login.
   - `typ="join"` (`2h`, bound to `participantId`, `meetingCode`, `role`): stored **strictly in React memory** on the client and accepted for STOMP `/ws` frames, `/api/meetings/{code}/livekit-token`, chat history, breakout views, and poll voting, while **rejected** by HTTP account endpoints.
3. **Layered Clean Architecture:** Controllers validate DTOs and resolve caller context via `SecurityUtils` or `MeetingAccessHelper`; Services execute business rules inside `@Transactional` boundaries; Repositories abstract persistence over Flyway-managed MySQL tables.

```mermaid
flowchart TB
    subgraph ClientTier ["1. Client Tier (React 18 + Vite SPA :3000)"]
        SPA["UI Pages (Login, Register, Dashboard, Schedule, Join, Meeting)"]
        Hooks["Hooks (useAuth, useMediaDevices, useSignaling, useWebRTC, useMeetingRecorder)"]
        Ctx["Contexts (AuthContext, ThemeContext, ToastContext)"]
    end

    subgraph MediaTier ["2. Media & Storage Plane"]
        P2PMesh["WebRTC P2P Mesh (1 to 4 Peers, STUN / TURN)"]
        LiveKitSFU["LiveKit SFU Server (WSS Media + Dual Screen Track, 50+ Peers)"]
        S3Storage["S3 / R2 / B2 Egress OR Local Disk (./recordings)"]
    end

    subgraph SecurityTier ["3. Security & Protocol Gates (:8080)"]
        HttpFilter["JwtAuthFilter (Bearer access JWT + SecurityConfig /error permitAll)"]
        WsFilter["StompAuthChannelInterceptor (CONNECT JWT + SEND ADMITTED guard)"]
    end

    subgraph ControllerTier ["4. REST, STOMP, Health & Docs Tier"]
        AuthC["AuthController (/api/auth/*)"]
        MeetC["MeetingController (/api/meetings/*)"]
        RecC["RecordingController (/api/meetings/*/recordings/*, /api/recordings/*)"]
        WebC["WebhookController (/api/webhooks/livekit)"]
        BrkC["BreakoutController (/api/meetings/*/breakout-rooms/*)"]
        PollC["PollController (/api/meetings/*/polls, /api/polls/*)"]
        SigC["SignalingController (/app/room/*)"]
        ObsC["HealthController, LiveKitHealthIndicator & OpenApiConfig"]
    end

    subgraph ServiceTier ["5. Transactional Service & Room State Tier"]
        AuthS["AuthService"]
        MeetS["MeetingService + MeetingAccessHelper"]
        RecS["RecordingService (EgressServiceClient + R2StorageClient + WebhookReceiver)"]
        BrkS["BreakoutService (LiveKit Room Create/Delete/Data + Private Assignment)"]
        PollS["PollService (Duplicate Guard + Host Results + /topic/room/poll + CSV)"]
        SigS["SignalingService (RoomEventPublisher + ConcurrentHashMap Room Registry)"]
        LKS["LiveKitService (RoomServiceClient + AccessToken + sendData)"]
    end

    subgraph DataTier ["6. Persistence Tier"]
        Repos["11 Spring Data JPA Repositories"]
        MySQL[("MySQL 8.0 + Flyway V1 to V7")]
    end

    SPA --> Hooks
    Hooks --> Ctx
    Hooks -->|"HTTPS / Axios REST"| HttpFilter
    Hooks -->|"SockJS / STOMP WebSocket"| WsFilter
    Hooks <-->|"Mesh RTCPeerConnection"| P2PMesh
    Hooks <-->|"livekit-client WSS"| LiveKitSFU

    HttpFilter --> AuthC
    HttpFilter --> MeetC
    HttpFilter --> RecC
    HttpFilter --> WebC
    HttpFilter --> BrkC
    HttpFilter --> PollC
    HttpFilter --> ObsC
    WsFilter --> SigC

    AuthC --> AuthS
    MeetC --> MeetS
    MeetC --> LKS
    RecC --> RecS
    WebC --> RecS
    BrkC --> BrkS
    PollC --> PollS
    SigC --> SigS
    ObsC --> LKS

    LKS -->|"Room Create / Delete"| LiveKitSFU
    RecS -->|"Start / Stop Egress"| LiveKitSFU
    RecS <-->|"MP4 / WebM Media"| S3Storage

    AuthS --> Repos
    MeetS --> Repos
    RecS --> Repos
    BrkS --> Repos
    PollS --> Repos
    SigS --> Repos
    Repos --> MySQL
```

---

## Complete Database Schema (Flyway `V1`–`V7`)

### Schema Design Principles

- **Schema-First Governance:** Flyway runs [`V1__init_schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V1__init_schema.sql), [`V2__meetings_step3_fields.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V2__meetings_step3_fields.sql), [`V3__refresh_tokens.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V3__refresh_tokens.sql), [`V4__step7_8_features.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V4__step7_8_features.sql), [`V5__step8a_cloud_recording.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V5__step8a_cloud_recording.sql), [`V6__step8b_breakout_rooms.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V6__step8b_breakout_rooms.sql), and [`V7__step8c_polls.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V7__step8c_polls.sql) (mirrored in [`database/schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/database/schema.sql) for standalone MySQL execution).
- **Guest Support Without Foreign-Key Violation:** `meeting_participants.user_id`, `chat_messages.sender_id`, and `recordings.recorded_by` are nullable (`ON DELETE SET NULL`), while `sender_participant_id` and `recipient_participant_id` track participant-level direct messages even for unauthenticated guests.
- **Database Integrity Constraints:** Unique keys prevent duplicate emails (`uk_users_email`), meeting codes (`uk_meetings_code`), refresh token hashes (`uk_refresh_tokens_hash`), duplicate breakout assignments (`uk_ba_participant`), and duplicate poll option votes (`uk_pv_vote`).

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ MEETINGS : hosts
    USERS ||--o{ MEETING_PARTICIPANTS : joins
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ RECORDINGS : records

    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ CHAT_MESSAGES : logs
    MEETINGS ||--o{ RECORDINGS : stores
    MEETINGS ||--o{ BREAKOUT_ROOMS : splits_into
    MEETINGS ||--o{ POLLS : hosts

    BREAKOUT_ROOMS ||--o{ BREAKOUT_ASSIGNMENTS : contains
    MEETING_PARTICIPANTS ||--o{ BREAKOUT_ASSIGNMENTS : assigned_to

    POLLS ||--o{ POLL_OPTIONS : defines
    POLLS ||--o{ POLL_VOTES : collects
    POLL_OPTIONS ||--o{ POLL_VOTES : receives
    MEETING_PARTICIPANTS ||--o{ POLL_VOTES : casts

    USERS {
        bigint id PK
        varchar name
        varchar email UK
        varchar password_hash
        varchar avatar_url
        timestamp created_at
        timestamp updated_at
    }

    REFRESH_TOKENS {
        bigint id PK
        bigint user_id FK
        varchar token_hash UK
        timestamp expires_at
        boolean revoked
        timestamp created_at
    }

    MEETINGS {
        bigint id PK
        varchar meeting_code UK
        varchar title
        bigint host_id FK
        enum status
        varchar passcode
        boolean waiting_room_enabled
        boolean locked
        timestamp scheduled_at
        int duration_minutes
        timestamp started_at
        timestamp ended_at
        timestamp created_at
        timestamp updated_at
    }

    MEETING_PARTICIPANTS {
        bigint id PK
        bigint meeting_id FK
        bigint user_id FK
        varchar display_name
        enum role
        enum status
        timestamp joined_at
        timestamp left_at
    }

    CHAT_MESSAGES {
        bigint id PK
        bigint meeting_id FK
        bigint sender_id FK
        bigint sender_participant_id
        bigint recipient_participant_id
        varchar sender_name
        text content
        timestamp sent_at
    }

    RECORDINGS {
        bigint id PK
        bigint meeting_id FK
        bigint recorded_by FK
        varchar title
        varchar file_url
        varchar egress_id
        varchar storage_key
        int duration_seconds
        bigint file_size_bytes
        varchar mime_type
        enum status
        varchar mode
        varchar error_message
        timestamp started_at
        timestamp ended_at
    }

    BREAKOUT_ROOMS {
        bigint id PK
        bigint meeting_id FK
        int room_index
        varchar name
        varchar livekit_room_name
        enum status
        timestamp created_at
        timestamp closed_at
    }

    BREAKOUT_ASSIGNMENTS {
        bigint id PK
        bigint breakout_room_id FK
        bigint participant_id FK
        timestamp assigned_at
    }

    POLLS {
        bigint id PK
        bigint meeting_id FK
        bigint created_by FK
        bigint created_by_participant_id
        varchar question
        enum type
        boolean allow_multiple
        enum status
        timestamp created_at
        timestamp launched_at
        timestamp ended_at
    }

    POLL_OPTIONS {
        bigint id PK
        bigint poll_id FK
        int option_index
        varchar option_text
    }

    POLL_VOTES {
        bigint id PK
        bigint poll_id FK
        bigint option_id FK
        bigint participant_id FK
        timestamp voted_at
    }
```

---

## Core Lifecycle & Protocol Diagrams

### 1. Hybrid Mesh-to-SFU Upgrade (`<= 4` Peers Mesh -> `5th+` LiveKit SFU)

```mermaid
sequenceDiagram
    autonumber
    actor Peers1to4 as Peers 1..4 (Mesh Mode <= 4)
    participant API as Spring Boot + STOMP Signaling
    participant LK as LiveKit SFU Room (meetingCode)
    actor Peer5Plus as Peers 5+ (> sfu-threshold)

    Peers1to4->>API: POST /api/meetings/{code}/join
    API-->>Peers1to4: mediaMode=mesh, joinToken (P2P WebRTC via useWebRTC)

    Peer5Plus->>API: POST /api/meetings/{code}/join (admittedCount = 5 > 4)
    API->>LK: RoomServiceClient.createRoom(code)
    API-->>Peer5Plus: mediaMode=sfu, livekitUrl, livekitToken
    Peer5Plus->>API: SEND /app/room/{code}/join
    API-->>Peers1to4: /topic/room/{code} (MEDIA_MODE_SWITCH mediaMode=sfu)

    Peers1to4->>API: POST /api/meetings/{code}/livekit-token (Bearer joinToken)
    API-->>Peers1to4: LiveKitTokenResponse (2h JWT)
    Peers1to4->>LK: Room.connect() + publishTrack(mic, cam, ScreenShare)
    Peer5Plus->>LK: Room.connect() + publishTrack(mic, cam)
    LK-->>Peers1to4: Subscribe & render remote + screen tracks
    LK-->>Peer5Plus: Subscribe & render remote + screen tracks
```

### 2. Recording, Breakout Rooms & Live Polls Flow

```mermaid
flowchart TB
    Host["Host in Active Call"] --> RecFlow["Recording Pipeline"]
    Host --> BrkFlow["Breakout Rooms (1..50)"]
    Host --> PollFlow["Live Polls Pipeline"]

    RecFlow -->|"LIVEKIT + R2 configured"| Egress["LiveKit StartRoomCompositeEgress -> {code}-{ts}.mp4 on R2"]
    RecFlow -->|"Local / Mesh fallback"| BrowserRec["useMeetingRecorder (MediaRecorder WebM upload on stop)"]
    Egress --> RecDB[("recordings + RECORDING_STARTED / RECORDING_STOPPED / RECORDING_FAILED")]
    BrowserRec --> RecDB
    RecDB --> Presign["GET /presigned-url (1h R2 SigV4 URL or Local Stream) -> Video.js Play / Download / Delete"]

    BrkFlow --> CreateBrk["POST /breakout-rooms (1..50 custom names + {code}-breakout-{n})"]
    CreateBrk --> AssignBrk["POST /assign (drag-drop batch / auto evenly)"]
    AssignBrk --> OpenBrk["POST /open -> LiveKit createRoom + BREAKOUT_ASSIGNED token switch"]
    OpenBrk --> BroadcastBrk["POST /broadcast -> LiveKit RELIABLE DataPacket + STOMP Banner"]
    OpenBrk --> JoinHostBrk["POST /{roomId}/join -> Host switches breakout/Main tokens"]
    OpenBrk --> CloseBrk["POST /close -> Delete LiveKit rooms + restore Main Session token"]

    PollFlow --> CreatePoll["POST /meetings/{code}/polls (SINGLE_CHOICE / MULTIPLE_CHOICE, 2..10 opts)"]
    CreatePoll --> LaunchPoll["POST /polls/{id}/launch -> LAUNCHED -> poll_launched + Poll Banner"]
    LaunchPoll --> VotePoll["POST /polls/{id}/vote ({optionId}, 409 duplicate guard) -> poll_update"]
    VotePoll --> EndPoll["POST /polls/{id}/end -> poll_ended -> GET /polls/{id}/results + POST /share + Export CSV"]
```

---

## Repository Structure

```text
Zoom-Clone/
├── docker-compose.yml              # MySQL 8.0 service (port 3306, healthcheck, mysql_data volume)
├── database/schema.sql             # Standalone combined DDL for all 11 tables (V1..V7)
├── IMPLEMENTATION_BY_PROMPT.md     # Pin-to-pin theoretical, code & Mermaid log across Prompt 1..8c
├── README.md                       # System architecture, setup, API reference & protocol guide
├── backend/                        # Spring Boot 3.3.5 / Java 21 API & STOMP Signaling (78 main, 17 test suites)
│   ├── Dockerfile
│   ├── pom.xml
│   └── src/
│       ├── main/java/com/zoomclone/{config,controller,dto,entity,exception,repository,security,service}
│       └── main/resources/{application.yml,application-dev.yml,db/migration/V1..V7}
└── frontend/                       # React 18 + Vite 6 + Tailwind 3 SPA (37 source files under src/)
    ├── .env.example
    ├── package.json
    ├── vite.config.js
    ├── tailwind.config.js
    └── src/{api,components,context,hooks,pages}
```

---

## Environment Variables

### Backend ([application.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml) & [application-dev.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application-dev.yml))

| Variable | Dev Default (`dev` profile) | Production Default (`application.yml`) | Purpose |
| --- | --- | --- | --- |
| `PORT` | `8080` | `8080` | HTTP + SockJS/STOMP server port |
| `DB_URL` | `jdbc:mysql://localhost:3306/zoomclone?...` | Required | JDBC connection string |
| `DB_USERNAME` / `DB_PASSWORD` | `zoom` / `zoompass` | Required | MySQL credentials |
| `JWT_SECRET` | 62-char dev key (`>= 32` bytes) | Required (`>= 32` bytes) | HS256 signing secret |
| `JWT_EXPIRATION_MS` | `86400000` (24h) | `86400000` | `typ=access` TTL in ms |
| `JWT_REFRESH_EXPIRATION_MS` | `604800000` (7d) | `604800000` | `typ=refresh` TTL in ms |
| `FRONTEND_URL` | `http://localhost:3000` | `http://localhost:3000` | Comma-separated CORS & SockJS allowed origins |
| `MEDIA_MODE` | `mesh` | `sfu` | Default room topology (`mesh` or `sfu`) |
| `MEDIA_SFU_THRESHOLD` | `4` | `4` | Admitted peer threshold triggering dynamic `mesh` -> `sfu` upgrade |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` / `LIVEKIT_WEBHOOK_SECRET` | `""` | `""` | LiveKit SFU WebSocket/HTTP host, API keys & webhook signature secret |
| `RECORDING_STORAGE_DIR` | `./recordings` | `./recordings` | Local disk directory for uploaded WebM recordings |
| `RECORDING_PUBLIC_BASE_URL` | `http://localhost:8080` | `""` | Public base URL prefix for recordings |
| `RECORDING_FFMPEG_ENABLED` | `false` | `false` | Enables `FFMPEG` recording mode tag when Egress is absent |
| `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` / `R2_REGION` / `R2_PUBLIC_URL` | `""` (`region: auto`) | `""` (`region: auto`) | Cloudflare R2 S3-compatible bucket & optional CDN base URL (fallback `STORAGE_*`) |

### Frontend ([frontend/.env.example](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/.env.example))

| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8080` | Axios REST API base URL |
| `VITE_WS_URL` | `http://localhost:8080/ws` | SockJS + STOMP signaling endpoint |
| `VITE_LIVEKIT_URL` | `""` | Optional client override if not returned by join response |
| `VITE_TURN_URL` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL` | `""` | Optional WebRTC mesh TURN server credentials |

---

## Quick Start (Local Development)

1. **Start MySQL 8.0** (using Docker Compose from `Zoom-Clone/`):
   ```powershell
   docker compose up -d
   ```
   Wait until `zoomclone-mysql` reports `healthy` (`localhost:3306`, DB `zoomclone`, user `zoom` / `zoompass`).

2. **Run the Spring Boot Backend** (from `Zoom-Clone/backend`, activates `dev` profile automatically):
   ```powershell
   mvn spring-boot:run
   ```
   Verify health at `http://localhost:8080/api/health` (`{"status":"UP"}`), detailed health at `http://localhost:8080/actuator/health`, and Swagger UI at `http://localhost:8080/swagger-ui.html`.

3. **Run the React Frontend** (from `Zoom-Clone/frontend`):
   ```powershell
   Copy-Item .env.example .env
   npm install
   npm run dev
   ```
   Open `http://localhost:3000/`.

4. **Run All Automated Checks:**
   - **Backend (`62` unit + integration tests across `17` test suites against MySQL 8):**
     ```powershell
     mvn clean test
     ```
   - **Frontend Production Build:**
     ```powershell
     npm run build
     ```

---

## Complete REST API & STOMP Reference

### REST Endpoints

| Domain | Method & Path | Auth Rule | Purpose |
| --- | --- | --- | --- |
| **Auth** | `POST /api/auth/register` | Public | Register user (returns `201` `UserResponse` without tokens) |
| **Auth** | `POST /api/auth/login` | Public | Authenticate user, persist SHA-256 `RefreshToken`, issue 24h `accessToken` + 7d `refreshToken` |
| **Auth** | `GET /api/auth/me` | `access` JWT | Fetch authenticated `UserResponse` |
| **Meetings** | `POST /api/meetings` | `access` JWT | Create `SCHEDULED` meeting + initial `HOST` participant (`201`) |
| **Meetings** | `GET /api/meetings/mine?page=0&size=10` | `access` JWT | Paginated user-hosted or joined meetings (`EXISTS` query) |
| **Meetings** | `GET /api/meetings/{code}` | Public | Inspect meeting metadata (`passcodeRequired`, `waitingRoomEnabled`, `locked`) |
| **Meetings** | `POST /api/meetings/{code}/join` | Public / Optional `access` | Join room -> validates `REMOVED` (`403`), `ENDED` (`410`), `locked` (`423`), `passcode` (`401`); returns `{ joinToken, participantId, status, meeting: { code, title, hostName, waitingRoomEnabled, locked } }` (`15m` waiting token if `WAITING`, `2h` join token if `ADMITTED`) |
| **Meetings** | `POST /api/meetings/{code}/livekit-token` | Admitted (`join` or `access`) | Mint 2h LiveKit token on `mesh -> sfu` room upgrade |
| **Meetings** | `GET /api/meetings/{code}/chat?since=...&limit=50` | Admitted (`join` or `access`) | Load group + caller's private DM history (`limit` default `50`, capped `[1, 200]`) |
| **Meetings** | `GET /api/meetings/{code}/waiting` | Host `access` JWT | List `WAITING` participants |
| **Meetings** | `PATCH /api/meetings/{code}` | Host `access` JWT | Update `title`, tri-state `passcode` / `clearPasscode`, `locked`, `waitingRoomEnabled` |
| **Meetings** | `POST /api/meetings/{code}/end` | Host `access` JWT | Mark meeting `ENDED`, mark participants `LEFT`, broadcast `MEETING_ENDED`, delete LiveKit room |
| **Meetings** | `DELETE /api/meetings/{id}` | Host `access` JWT | Delete `SCHEDULED` meeting (`204`; `409` if `ACTIVE`/`ENDED`) |
| **Recordings** | `POST /api/meetings/{code}/recordings/start` (alias `/recording/start`) | Host (`access`) | Validate `ACTIVE` + `HOST`, start LiveKit Composite Egress (`{code}-{ts}.mp4` -> R2) or local fallback, return `egressId` |
| **Recordings** | `POST /api/meetings/{code}/recordings/stop` (alias `/recording/stop`) | Host (`access`) | Stop LiveKit Egress / accept WebM upload, set `COMPLETED`, `fileUrl`, `sizeBytes`, `endedAt` |
| **Recordings** | `GET /api/meetings/{code}/recordings` | Host (`access` or `join`) | List recordings for a specific meeting |
| **Recordings** | `GET /api/meetings/{code}/recordings/active` (alias `/recording/active`) | Admitted (`join` or `access`) | Poll active recording (`200` or `204`) |
| **Recordings** | `GET /api/recordings/mine` | `access` JWT | List user's recordings for Dashboard Recordings tab |
| **Recordings** | `GET /api/recordings/{id}/presigned-url` | Owner (`access` JWT) | Generate 1-hour presigned R2 GET URL (or local stream fallback) |
| **Recordings** | `GET /api/recordings/{id}/media?download=false&token=...` | Host/Recorder (`access` header or `?token=`) | Stream inline video (`206` range-capable) or download local recording |
| **Recordings** | `DELETE /api/recordings/{id}` | Owner (`access` JWT) | Delete R2/local file + database row (`204`) |
| **Webhooks** | `POST /api/webhooks/livekit` | Public (LiveKit JWT Signature) | Verified via `LIVEKIT_WEBHOOK_SECRET`; handles `egress_ended` -> `COMPLETED` and `egress_failed` -> `FAILED` |
| **Breakouts** | `GET /api/meetings/{code}/breakout-rooms` | Admitted (`join` or `access`) | Get breakout room state, counts & caller-scoped `myAssignment` + `breakoutToken` |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms` | Host (`access` or `join`) | Create `1..50` rooms with custom names, `{code}-breakout-{n}` slug & `auto`/`manual` assignment |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms/assign` (alias `PATCH`) | Host (`access` or `join`) | Batch `{assignments: [{participantId, roomId}]}`, `{autoAssign: true}`, or single reassign (`null` = Main Session) |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms/open` | Host (`access` or `join`) | Create LiveKit `{code}-breakout-{n}` rooms, push `/user/queue/host-action` `BREAKOUT_ASSIGNED` tokens & `BREAKOUT_OPENED` |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms/close` | Host (`access` or `join`) | Set `CLOSED` + `closedAt`, delete LiveKit breakout rooms & restore everyone to Main Session (`BREAKOUT_CLOSED`) |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms/broadcast` | Host (`access` or `join`) | Send LiveKit `DataPacket.Kind.RELIABLE` + STOMP `BREAKOUT_BROADCAST` banner across all open rooms |
| **Breakouts** | `POST /api/meetings/{code}/breakout-rooms/{roomId}/join` | Host (`access` or `join`) | Move host into any breakout room or back to Main Session (`0`), returning updated `myAssignment` token |
| **Polls** | `GET /api/meetings/{code}/polls` | Admitted (`join` or `access`) | List meeting polls with counts, percentages & caller's selected options |
| **Polls** | `POST /api/meetings/{code}/polls` | Host (`access`) | Create poll (`question`, `type` `SINGLE_CHOICE`/`MULTIPLE_CHOICE`, 2–10 `options`, optional immediate launch) |
| **Polls** | `POST /api/polls/{id}/launch` (alias `/meetings/{code}/polls/{id}/launch`) | Host (`access`) | Launch poll (`status=LAUNCHED`, `launched_at=now`) -> broadcast `poll_launched` on `/topic/room/{code}/poll` |
| **Polls** | `POST /api/polls/{id}/vote` (alias `/meetings/{code}/polls/{id}/vote`) | Admitted (`join` or `access`) | Body `{optionId}` or `{optionIds}`; rejects duplicate identical vote (`409`), upserts new choice, broadcasts `poll_update` |
| **Polls** | `POST /api/polls/{id}/end` (alias `/meetings/{code}/polls/{id}/end`) | Host (`access`) | End poll (`status=ENDED`, `ended_at=now`) -> broadcast `poll_ended` with final counts |
| **Polls** | `GET /api/polls/{id}/results` (alias `/meetings/{code}/polls/{id}/results`) | Admitted (`join` or `access`) | Detailed option counts & percentages (`voters` names list returned **only** when caller is host) |
| **Polls** | `POST /api/polls/{id}/share` (alias `/meetings/{code}/polls/{id}/share`) | Host (`access`) | Broadcast `poll_results_shared` (percentages/counts only) so a shared results modal opens on all screens |
| **Polls** | `GET /api/polls/{id}/export` (alias `/meetings/{code}/polls/{id}/export`) | Host (`access`) | Export RFC-4180 CSV (`poll-{pollId}.csv`) |
| **Health/Docs** | `GET /api/health`, `/actuator/health`, `/swagger-ui.html` | Public | App health (`{"status":"UP"}`), LiveKit connectivity, OpenAPI UI |

### STOMP WebSocket Destinations (`/ws` with SockJS)

| Client `SEND` (`/app/...`) | Server Output Destination | Payload / Purpose |
| --- | --- | --- |
| `/app/room/{code}/join` | `/user/queue/peers`, `/topic/room/{code}`, `/topic/room/{code}/participants` | Enter/rejoin room with `{ displayName, role }` (`LEFT` re-entry restores `ADMITTED`), emit `PEER_JOINED` on rejoin/reconnect, receive existing peer IDs |
| `/app/room/{code}/leave` | `/topic/room/{code}/participants` | Leave room & persist DB `LEFT` (`SessionDisconnectEvent` handles unexpected closes) |
| `/app/room/{code}/signal` | `/user/{targetId}/queue/signal` | Opaque SDP `offer`/`answer`/`ice-candidate` relay with server-stamped `fromId` |
| `/app/room/{code}/chat` | `/topic/room/{code}/chat` or `/user/queue/chat` | Persist `ChatMessage`; public broadcast, dual-copy DM (`recipientId` != null), or `ADMITTED`/`DENIED` waiting-room transitions |
| `/app/room/{code}/reaction` | `/topic/room/{code}` | `REACTION` event (renders 3s floating emoji above sender tile) |
| `/app/room/{code}/raise-hand` | `/topic/room/{code}` | `RAISE_HAND` state sync |
| `/app/room/{code}/media-state` | `/topic/room/{code}` | `MEDIA_STATE` (`micEnabled`, `cameraEnabled`, `screenSharing`) sync (`403`/rejection when `mutedByHost` is true) |
| `/app/room/{code}/host-action` | `/topic/room/{code}`, `/user/{targetId}/queue/host-action` | `HOST`/`CO_HOST` moderation (`MUTE`, `UNMUTE`, `MUTE_ALL`, `REMOVE`, `LOCK`, `UNLOCK`, `PROMOTE_CO_HOST`, `DEMOTE_CO_HOST`, `ADMIT`, `DENY`, `END`) + server-pushed `BREAKOUT_ASSIGNED` tokens |
| Server System Events | `/topic/room/{code}`, `/topic/room/{code}/poll` (+ LiveKit `DataChannel`) | Room topic (`WAITING_JOIN`, `MEETING_UPDATED`, `MEETING_ENDED`, `MEDIA_MODE_SWITCH`, `RECORDING_*`, `BREAKOUT_*`, `POLL_*`); Poll topic (`/topic/room/{code}/poll`: `poll_launched`, `poll_update`, `poll_ended`, `poll_results_shared`) |
| Errors (`@MessageExceptionHandler`) | `/user/queue/errors` | Structured JSON error timestamp + message |

---

## Frontend Architecture, Routes & Accessibility

- **Routes (`App.jsx`):** `/` -> `/dashboard`, `/login`, `/register`, `/dashboard` (`ProtectedRoute`), `/schedule` (`ProtectedRoute`), `/join`, `/meeting/:code`, `*` (`NotFound`). Global `Navbar` hides automatically on `/meeting/*` so the call canvas owns 100% of `100dvh`.
- **Zoom Design System (`src/styles/tokens.css`, `global.css`, & `responsive.css`):**
  - Dark-first token palette (`--bg-primary: #1A1A1A`, `--bg-secondary: #222222`, `--bg-tertiary: #2D2D2D`, `--accent: #2D8CFF`, `--accent-hover: #1A73E8`, `--danger: #EB3941`, `--danger-hover: #D02E35`, `--success: #28A745`, `--warning: #FFB400`, `--border: #333333`, `--toolbar-h: 56px`, `--panel-w: 384px`, `--safe-area-inset`).
  - Explicit breakpoints (`320–480px` mobile portrait, `481–768px` mobile landscape, `769–1024px` tablet, `1025px+` desktop, `2x/192dpi` high-DPI, `@media (prefers-reduced-motion: reduce)`), plus `viewport-fit=cover` (`index.html`) and `touch-action: pan-y` on video elements.
- **Modular Meeting Components (`src/components/meeting/`):**
  - `MeetingHeader.jsx` (+ forwarding `TopBar.jsx`): Mobile shows shield + title on left and view toggle on right (`no ID copy`); Tablet+ restores green status dot, copyable ID, lock/encryption icon, fullscreen, and more menu. `sr-only` `<h1>` satisfies document heading order.
  - `VideoGrid.jsx` & `VideoTile.jsx`: `role="main"` call stage (`aria-live="polite"` speaker announcements), responsive grid (`1` col mobile + floating speaker pills, `2` col tablet + right sidebar, `3–5` col desktop + right vertical strip), 16:9 tiles, speaker ring, initials fallback, 3-dot RTT quality, 2s floating reactions, and `"SFU needed"` badge overlay on 5th+ tiles in non-SFU mesh mode.
  - `BottomToolbar.jsx`: Mobile icons-only 56px bar with 450ms long-press tooltip; Tablet labels beneath icons; Desktop hover tooltips + centered bar; auto-hides after 3s idle in-call and wakes on hover or tap anywhere.
  - `SidePanel.jsx` (+ forwarding `MeetingDrawer.jsx`), `ParticipantsPanel.jsx` (`HostControlsModal`), & `ChatPanel.jsx`: Mobile `70vh` bottom sheet with drag handle, swipe-down close, and double-tap fullscreen (`100dvh`); Tablet `384px` right slide-over with tap-outside backdrop; Desktop `384px` docked panel. `HostControlsModal` adapts between full-screen scrollable-header modal (mobile) and split roster + controls dialog (tablet/desktop).
  - `PreJoinScreen.jsx`, `FloatingShareBar.jsx`, & `EndMeetingDialog.jsx`: Mobile full-screen card (`24px` margins) with floating mirror toggle; Tablet/Desktop centered `max-w-[500px]` card (larger desktop inputs); draggable share bar; `useFocusTrap`-guarded dialogs.
- **Prompt 10 End-to-End Integration Hardening (`MeetingPage`, `useSignaling`, `useWebRTC`, `SignalingService`):**
  - **Waiting Token -> Full Join Token Swap:** Waiting participants receive a short-lived `15`-minute waiting token (`waiting: true`) limited to STOMP `CONNECT` and `/user/queue/chat`; upon host `ADMIT`, `SignalingService` updates `joined_at`, generates a full non-waiting `joinToken`, and pushes `{ type: 'ADMITTED', joinToken }` on `/user/{targetId}/queue/chat`, swapping state cleanly in memory without `localStorage`.
  - **Signaling & WebRTC Serialization:** `useSignaling` sends `{ Authorization: 'Bearer ' + joinToken }` on connect, reconnects with exponential backoff (`1s..30s`), and re-sends `/app/room/{code}/join` (`{ displayName, role }`). `useWebRTC` prevents initial `polite` offer collisions, serializes per-peer signals (`signalChain`), guards `recreatePeer` against `onParticipants` vs `PEER_JOINED` races, uses `sendrecv` transceivers + `replaceTrack` for late `getUserMedia` readiness and screen sharing, and syncs remote `screenSharing` indicators via `MEDIA_STATE`.
  - **Optimistic Host Controls & Mute Lock:** All host actions (`MUTE`, `UNMUTE`, `MUTE_ALL`, `REMOVE`, `LOCK`, `UNLOCK`, `PROMOTE_CO_HOST`, `DEMOTE_CO_HOST`, `ADMIT`, `DENY`, `END`) update React state optimistically with automatic rollback on `/user/queue/errors`; `Room.mutedByHost` enforces host-mute lock on both server and client until host sends `UNMUTE`.
- **Keyboard Navigation & Focus Management (`hooks/useFocusTrap.js`):**
  - `Space` toggles microphone mute/unmute (outside inputs), `Escape` closes active panels/dialogs, `useFocusTrap` traps `Tab`/`Shift+Tab` inside modals (`HostControlsModal`, `EndMeetingDialog`, `BreakoutPanel`, `PollsPanel`), and an `aria-live="polite"` announcer narrates joins, recordings, breakouts, and polls.

```mermaid
sequenceDiagram
    autonumber
    participant G as "Guest Browser (React State Only)"
    participant API as "MeetingService REST"
    participant STOMP as "SignalingService (STOMP)"
    participant H as "Host Browser"

    G->>API: POST /api/meetings/{code}/join (displayName, passcode)
    API-->>G: 200 OK {status: "WAITING", joinToken: waitingJwt(15m), meeting}
    Note over G: WaitingRoomScreen shown\njoinToken kept strictly in React state
    G->>STOMP: CONNECT {Authorization: Bearer waitingJwt} + sub /user/queue/chat
    H->>STOMP: SEND /app/room/{code}/host-action {type: "ADMIT", targetId: guestId}
    STOMP->>STOMP: Update DB joined_at=now, mint full joinToken(2h)
    STOMP-->>G: /user/queue/chat {type: "ADMITTED", joinToken: fullJwt}
    STOMP-->>H: /topic/room/{code}/participants (Guest ADMITTED)
    G->>STOMP: Reconnect with fullJwt + SEND /app/room/{code}/join {displayName, role}
    G->>API: GET /api/meetings/{code}/chat?limit=50
    H->>G: WebRTC Mesh (impolite lower ID offers -> serialized signalChain -> ICE/DTLS connected)
```

---

## Verification Status

For a step-by-step chronological ledger mapped directly to every prompt, see [IMPLEMENTATION_BY_PROMPT.md](file:///d:/Zoom%20Clone/Zoom-Clone/IMPLEMENTATION_BY_PROMPT.md).

| Check | Latest Result | Scope |
| --- | --- | --- |
| **Backend Build & Test Suite (`mvn clean test`)** | **65 / 65 Passed** | `17` test suites (`78` main Java classes) including `StompAuthChannelInterceptorTest` (`5`), `SignalingServiceTest` (`10`), `PollServiceTest` (`4`), `PollIntegrationTest` (`1`), `BreakoutRoomServiceTest` (`5`), `BreakoutRoomsIntegrationTest` (`1`), `RecordingServiceTest` (`6`), and `CloudRecordingIntegrationTest` (`1`) |
| **Flyway & Hibernate Validation** | **Passed** | Migrations `V1`–`V7` validated cleanly against MySQL `8.0` (`ddl-auto: validate`) |
| **Frontend Build (`npm run build`)** | **Passed** | `49` source files (`frontend/src`), `276` modules bundled by Vite in `5.92s` |
| **Prompt 10 Full 12-Item E2E Integration Suite (`verify_prompt10_e2e.mjs`)** | **13 / 13 Passed (`0` console errors)** | Verified live against `:8080` + `:3000`: `#1a` 401 token clear w/o dashboard flash, `#1` register/login/schedule/dashboard, `#2` host self-video (no `joinToken` in `localStorage`), `#3` incognito guest waiting room, `#4` `ADMIT` token swap & mutual WebRTC video, `#5` host mute lock + unmute block, `#6` raise hand + lower all hands, `#7` screen share + remote `"Sharing"` badge + stop share, `#8` group + private DM chat, `#9` host End Meeting for All -> `/dashboard`, `#10` mid-call `F5` refresh rejoin + `?limit=50` history reload, `#11` offline disconnect -> STOMP reconnect & WebRTC video recovery, `#12` 3-way Mobile Chrome (`393x852`) + Desktop Edge (`msedge.exe` `1366x768`) + Host live video (`3/3` decoded frames on all clients; Desktop Firefox not installed on host) |
| **Chrome + Windows 11 Edge Responsive Suite** | **13 / 13 Passed** | Verified real Chrome & Windows 11 `msedge.exe` plus emulated `iPhone 14 Pro`, `iPad Air`, `Pixel 7 Pro`, & `MacBook Pro 14"` viewports (Prompt 9 responsive & screenshot audit) |
| **Accessibility & Zero-CLS (`Lighthouse 13.7.0` + `axe-core`)** | **100 / 100 (`0` CLS)** | Lighthouse Accessibility **100 / 100** (`Pre-Join` nav `CLS=0.00011`, `Live 5-Peer Call` snapshot `CLS=0`); `axe-core` **0 violations across all 6 tested states** |
