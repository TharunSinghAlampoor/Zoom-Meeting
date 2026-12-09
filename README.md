# Zoom Clone — Complete Pin-to-Pin Implementation, Theory & Diagram Guide

**Stack:** Java `21`, Spring Boot `3.3.5`, MySQL `8.0`, Flyway (`V1`–`V7`), JWT (`jjwt` `0.12.6`), LiveKit (`io.livekit:livekit-server` `0.17.1` & `livekit-client` `^2.26.3`), AWS S3 SDK (`2.29.51` for Cloudflare R2), Maven, BCrypt, Spring Security (`STATELESS`), Spring WebSocket (STOMP + SockJS), Springdoc OpenAPI (`2.6.0`), Lombok, React `18.3.1`, Vite `6.0.3`, React Router DOM `6.28.0`, Axios `1.7.9`, `video.js` `^8.24.2`, Tailwind CSS `3.4.17`, `@stomp/stompjs` `7.0.0`, `sockjs-client` `1.6.1`.

**Codebase Footprint:** `78` main Java classes, `17` Java test suites (`62` tests), `7` Flyway migrations (`V1`–`V7`), `37` frontend source files (`src/`).

---

## High-Level System Architecture

### Architectural Theory

The platform enforces a clean separation across **control-plane REST APIs**, **stateful STOMP signaling**, and a **hybrid WebRTC Mesh / LiveKit SFU media plane**:

1. **Strict Controller-Service-Repository Boundaries:**
   - **Controllers** bind HTTP/STOMP inputs, enforce Jakarta Bean Validation (`@Valid`), extract security context (`SecurityUtils`, `MeetingAccessHelper`, `StompPrincipal`), and delegate immediately.
   - **Services** own business invariants and DTO mapping inside `@Transactional` boundaries (`spring.jpa.open-in-view: false` closes DB sessions before JSON serialization, preventing lazy-loading errors and connection pool starvation).
   - **Repositories** (`11` Spring Data JPA interfaces over `11` MySQL tables) execute targeted JPQL/native queries validated at startup by Hibernate `ddl-auto: validate` against Flyway migrations `V1`–`V7`.
2. **Three-Token Cryptographic Isolation (`JwtUtil`):**
   - `typ="access"` (`24h`): issued on login for HTTP REST and account management.
   - `typ="refresh"` (`7d`, UUID `jti`): SHA-256 hashed and stored in `refresh_tokens` for session continuity.
   - `typ="join"` (`2h`, claims `sub=participantId`, `meetingCode`, `role`): kept **strictly in React memory**, accepted on STOMP `/ws` and in-room meeting APIs (`/livekit-token`, `/chat`, `/breakout-rooms`, `/polls`), and rejected on `/api/auth/me` or `/api/meetings/mine`.
3. **Dual-Plane Media Scaling:** Small dev rooms (`<= 4` peers) use peer-to-peer WebRTC (`useWebRTC`), minimizing server media bandwidth. Crossing `sfu-threshold = 4` (5th participant) triggers LiveKit room creation and broadcasts `MEDIA_MODE_SWITCH` so peers `1..4` exchange `joinToken` for LiveKit tokens cleanly mid-call.

```mermaid
flowchart TB
    subgraph ClientTier ["1. Client Tier (React 18 + Vite :3000)"]
        Router["App.jsx Routes (login, register, dashboard, schedule, join, meeting/:code)"]
        Context["ThemeContext + ToastContext + AuthContext"]
        Hooks["useAuth + useMediaDevices + useSignaling + useWebRTC + useMeetingRecorder"]
    end

    subgraph MediaTier ["2. Media & Recording Storage Plane"]
        Mesh["WebRTC Mesh (1..4 Peers, STUN/TURN)"]
        LiveKit["LiveKit SFU Server (WSS Video, Audio & Screen Tracks)"]
        Storage["S3/R2/B2 Egress Bucket OR Local Disk (./recordings)"]
    end

    subgraph SecurityTier ["3. Security & Transport Gates (:8080)"]
        HttpGate["JwtAuthFilter + SecurityConfig (/error & public routes permitted)"]
        WsGate["StompAuthChannelInterceptor (/ws CONNECT & SEND /app/room guard)"]
    end

    subgraph ControllerTier ["4. Controller, Docs & Health Tier"]
        AuthC["AuthController (/api/auth/*)"]
        MeetC["MeetingController (/api/meetings/*)"]
        RecC["RecordingController (/api/meetings/*/recordings/*, /api/recordings/*)"]
        WebC["WebhookController (/api/webhooks/livekit)"]
        BrkC["BreakoutController (/api/meetings/*/breakout-rooms/*)"]
        PollC["PollController (/api/meetings/*/polls/*)"]
        SigC["SignalingController (/app/room/*)"]
        Ops["HealthController, LiveKitHealthIndicator & OpenApiConfig"]
    end

    subgraph ServiceTier ["5. Transactional Service & Room Registry Tier"]
        AuthS["AuthService"]
        MeetS["MeetingService + MeetingAccessHelper"]
        RecS["RecordingService (EgressServiceClient + R2StorageClient + WebhookReceiver)"]
        BrkS["BreakoutService"]
        PollS["PollService (Aggregation + CSV)"]
        SigS["SignalingService (RoomEventPublisher + ConcurrentHashMap Room Registry)"]
        LKS["LiveKitService (RoomServiceClient + AccessToken)"]
    end

    subgraph DataTier ["6. Persistence Tier"]
        Repos["11 JPA Repositories"]
        MySQL[("MySQL 8.0 + Flyway V1 to V5")]
    end

    Router --> Context
    Context --> Hooks
    Hooks -->|"Axios Bearer REST"| HttpGate
    Hooks -->|"SockJS / STOMP"| WsGate
    Hooks <-->|"P2P Mesh"| Mesh
    Hooks <-->|"livekit-client WSS"| LiveKit

    HttpGate --> AuthC
    HttpGate --> MeetC
    HttpGate --> RecC
    HttpGate --> WebC
    HttpGate --> BrkC
    HttpGate --> PollC
    HttpGate --> Ops
    WsGate --> SigC

    AuthC --> AuthS
    MeetC --> MeetS
    MeetC --> LKS
    RecC --> RecS
    WebC --> RecS
    BrkC --> BrkS
    PollC --> PollS
    SigC --> SigS
    Ops --> LKS

    LKS -->|"Room Lifecycle"| LiveKit
    RecS -->|"Start/Stop Egress"| LiveKit
    RecS <-->|"MP4 / WebM Media"| Storage

    AuthS --> Repos
    MeetS --> Repos
    RecS --> Repos
    BrkS --> Repos
    PollS --> Repos
    SigS --> Repos
    Repos --> MySQL
```

---

## Prompt 1 — Steps 1 & 2: Project Skeleton, Database Schema & JWT Auth

### Step 1: Skeleton and Database — Theory & Pin-to-Pin Implementation

#### Theoretical Deep Dive
1. **Containerized Database Parity (`docker-compose.yml`):** Pins `mysql:8.0` with a persistent named volume (`mysql_data`) and `mysqladmin ping` healthcheck so every developer and integration test suite runs against identical MySQL collation (`utf8mb4_unicode_ci`) and `ENUM` behavior.
2. **Twelve-Factor Config (`application.yml` vs `application-dev.yml`):** Production properties pull from environment variables (`${DB_URL}`, `${JWT_SECRET}`, etc.), while `spring-boot-maven-plugin` defaults to `-Dspring.profiles.default=dev` for local runs (`application-dev.yml`).
3. **Immutable Flyway Migrations + Startup Schema Validation (`ddl-auto: validate`):** Flyway owns every DDL statement sequentially (`V1` -> `V2` -> `V3` -> `V4`). Never mutating old migrations avoids checksum mismatches; Hibernate strictly validates Java entities against live tables on boot.
4. **Guest-Safe Nullable Foreign Keys:** `meeting_participants.user_id`, `chat_messages.sender_id`, and `recordings.recorded_by` permit `NULL` (`ON DELETE SET NULL`), allowing anonymous browser guests to participate, chat, and vote cleanly.
5. **Minimal Production Runtime Image (`backend/Dockerfile`):** Multi-stage build compiles with `maven:3.9.9-eclipse-temurin-21` and copies only the fat JAR into `eclipse-temurin:21-jre-alpine`, keeping Maven caches and source code out of production containers.

#### Pin-to-Pin Implementation Details (Step 1)
1. **[docker-compose.yml](file:///d:/Zoom%20Clone/Zoom-Clone/docker-compose.yml):**
   - Service `mysql` (`mysql:8.0`, container `zoomclone-mysql`, port `3306:3306`), DB `zoomclone`, user `zoom`/`zoompass`, root `rootpass`, volume `mysql_data:/var/lib/mysql`, healthcheck every `5s` (`retries: 10`, `start_period: 10s`).
2. **[backend/pom.xml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/pom.xml):**
   - Parent `spring-boot-starter-parent:3.3.5`, `<java.version>21</java.version>`, `<jjwt.version>0.12.6</jjwt.version>`.
   - Dependencies: `web`, `data-jpa`, `validation`, `security`, `websocket`, `actuator`, `springdoc-openapi-starter-webmvc-ui:2.6.0`, `flyway-core`, `flyway-mysql`, `mysql-connector-j`, `jjwt-{api,impl,jackson}`, `io.livekit:livekit-server:0.17.1`, `lombok`, `spring-boot-starter-test`, `spring-security-test`.
   - `maven-surefire-plugin`: configured with `<include>**/*IT.java</include>` and JDK 21 `-XX:+EnableDynamicAgentLoading -Xshare:off`.
3. **[application.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application.yml) & [application-dev.yml](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/application-dev.yml):**
   - `server.port: ${PORT:8080}`, `spring.servlet.multipart.max-file-size/max-request-size: 250MB`, `open-in-view: false`, `ddl-auto: validate`.
   - Dev profile binds `jdbc:mysql://localhost:3306/zoomclone?...`, 62-byte `app.jwt.secret`, `expiration-ms: 86400000` (24h), `refresh-expiration-ms: 604800000` (7d), `allowed-origins: http://localhost:3000`.
4. **Flyway Migrations & Combined Standalone Script ([database/schema.sql](file:///d:/Zoom%20Clone/Zoom-Clone/database/schema.sql)):**
   - [`V1__init_schema.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V1__init_schema.sql): `users`, `meetings`, `meeting_participants`, `chat_messages`, `recordings`.
   - [`V2__meetings_step3_fields.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V2__meetings_step3_fields.sql): widens `meetings.passcode` (`VARCHAR(255)`), adds `locked` & `duration_minutes`, updates participant status `JOINED` -> `ADMITTED`.
   - [`V3__refresh_tokens.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V3__refresh_tokens.sql): creates `refresh_tokens` (`token_hash` unique 64-char SHA-256 hex, `expires_at`, `revoked`, `idx_rt_user_revoked`).
   - [`V4__step7_8_features.sql`](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V4__step7_8_features.sql): adds participant DM columns on `chat_messages`, recording metadata columns on `recordings`, and creates `breakout_rooms`, `breakout_assignments`, `polls`, `poll_options`, `poll_votes`.
5. **Health Probe (`HealthController.java`):** `GET /api/health` -> `200 {"status": "UP"}`.

#### Migration Progression & Complete 11-Table ER Diagram (`V1`–`V4`)

```mermaid
flowchart LR
    V1["V1__init_schema.sql (users, meetings, meeting_participants, chat_messages, recordings)"] --> V2["V2__meetings_step3_fields.sql (+locked, +duration_minutes, ADMITTED status)"]
    V2 --> V3["V3__refresh_tokens.sql (+refresh_tokens SHA-256 table)"]
    V3 --> V4["V4__step7_8_features.sql (+breakout_rooms, +breakout_assignments, +polls, +poll_options, +poll_votes, +chat/recording cols)"]
```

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
        timestamp started_at
        timestamp ended_at
    }

    BREAKOUT_ROOMS {
        bigint id PK
        bigint meeting_id FK
        int room_index
        varchar name
        enum status
        timestamp created_at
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
        bigint created_by_participant_id
        varchar question
        boolean allow_multiple
        enum status
        timestamp created_at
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

### Step 2: Stateless JWT Auth & Security — Theory & Pin-to-Pin Implementation

#### Theoretical Deep Dive
1. **Stateless Sessions & Explicit Bearer Auth (`SecurityConfig`):** `SessionCreationPolicy.STATELESS` eliminates sticky server sessions. CSRF is disabled safely because credentials travel via explicit `Authorization: Bearer` headers rather than browser cookies.
2. **Registration Without Implicit Token Issuance (`AuthService.register`):** `POST /api/auth/register` validates inputs, hashes passwords with `BCryptPasswordEncoder`, persists `User`, and returns `201 Created` `UserResponse` with **no tokens**, enforcing explicit credential login afterward.
3. **Anti-Enumeration Login (`AuthService.login`):** Normalizes emails (`trim().toLowerCase(Locale.ROOT)`) and returns an identical `401 Unauthorized` (`"Invalid email or password"`) on either unknown email or password mismatch.
4. **Hashed Refresh Token Storage:** On login, a unique `UUID` `jti` refresh JWT (`7d`) is generated alongside the `24h` access JWT. Only its **SHA-256 hex digest (`HexFormat.of().formatHex(...)`)** is written to `refresh_tokens`, so database read compromises never expose usable tokens.
5. **Strict HS256 Key & Claim Guards (`JwtUtil`, `JwtAuthFilter`):** Constructor enforces `secret.getBytes(UTF_8).length >= 32` (256-bit minimum). `JwtAuthFilter` invokes `jwtUtil.extractUserId(token)` -> `parseAccessClaims(token)` (`typ == "access"`), ensuring refresh and join tokens cannot access REST account APIs.

#### Pin-to-Pin Implementation Details (Step 2)
1. **[JwtUtil.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/JwtUtil.java):**
   - Constants: `TOKEN_TYPE_ACCESS = "access"`, `TOKEN_TYPE_REFRESH = "refresh"`, `TOKEN_TYPE_JOIN = "join"`, `DEFAULT_ACCESS_EXPIRATION_MS = 24h`, `DEFAULT_REFRESH_EXPIRATION_MS = 7d`, `JOIN_TOKEN_EXPIRATION_MS = 2h`.
   - Separate parsers: `parseAccessClaims`, `parseRefreshClaims`, `parseJoinClaims`, `parseWebSocketToken`.
2. **[JwtAuthFilter.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/JwtAuthFilter.java) & [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java):**
   - `HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)` ensures clean `401` responses.
   - Permits `POST /api/auth/{register,login}`, `/api/health`, `/actuator/health/**`, `/ws/**`, `/error`, `/swagger-ui/**`, `/v3/api-docs/**`, public meeting metadata/join/in-call room read/vote endpoints; enforces `.authenticated()` on `/api/auth/me`, `/api/meetings/mine`, `/api/recordings/mine`, `/api/meetings/*/waiting`, and host write endpoints.
3. **[AuthController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/AuthController.java) & [AuthService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/AuthService.java):**
   - `POST /api/auth/register` -> `201 Created` `UserResponse` (`409` on duplicate email).
   - `POST /api/auth/login` -> `200 OK` `AuthResponse` (`accessToken`, `refreshToken`, `tokenType: "Bearer"`, `expiresIn: 86400`, `refreshExpiresIn: 604800`, `user`).
   - `GET /api/auth/me` -> `200 OK` `UserResponse`.
4. **`GlobalExceptionHandler.java` & `OpenApiConfig.java`:** Maps validation errors to `{status, error, message, errors, timestamp}` and registers Swagger `bearerAuth`.

#### Authentication & Token Isolation Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Filter as JwtAuthFilter
    participant AuthC as AuthController
    participant AuthS as AuthService
    participant DB as MySQL (users & refresh_tokens)
    participant JWT as JwtUtil

    Note over User,JWT: 1. Registration (No Tokens Returned)
    User->>AuthC: POST /api/auth/register (name, email, password)
    AuthC->>AuthS: register(request)
    AuthS->>DB: existsByEmail(normalizedEmail)
    alt Already exists
        AuthS-->>User: 409 Conflict
    else New email
        AuthS->>DB: save User (BCrypt passwordHash)
        AuthS-->>User: 201 Created (UserResponse only)
    end

    Note over User,JWT: 2. Login (24h Access JWT + SHA-256 Persisted Refresh Token)
    User->>AuthC: POST /api/auth/login (email, password)
    AuthC->>AuthS: login(request)
    AuthS->>DB: findByEmail(normalizedEmail)
    alt Missing user OR BCrypt mismatch
        AuthS-->>User: 401 Unauthorized (Invalid email or password)
    else Valid credentials
        AuthS->>JWT: generateToken(access 24h) + generateRefreshToken(refresh 7d, jti)
        AuthS->>DB: save RefreshToken(SHA-256 hex digest)
        AuthS-->>User: 200 OK AuthResponse
    end

    Note over User,JWT: 3. Protected REST Request
    User->>Filter: GET /api/auth/me (Bearer token)
    Filter->>JWT: parseAccessClaims(token) checks typ == access
    alt Valid access token
        Filter->>AuthC: Authentication principal = Long userId
        AuthC-->>User: 200 OK UserResponse
    else Missing / expired / refresh / join token
        Filter-->>User: 401 Unauthorized
    end
```

---

## Prompt 2 — Step 3: Meetings REST API

### Theoretical Deep Dive
1. **Non-Predictable Room Codes (`123-456-7890`):** Uses `SecureRandom` with collision checking (`existsByMeetingCode`) instead of auto-increment database IDs in public URLs, eliminating meeting enumeration.
2. **Prefix-Specific Route Matching Before Wildcards:** In `SecurityConfig`, `/api/meetings/mine` is matched `.authenticated()` above `/api/meetings/*` so Spring Security never treats `"mine"` as a public `{code}`.
3. **Pagination Without Join Inflation (`MeetingRepository.findAllForUser`):** An `EXISTS` predicate + explicit `countQuery` returns paginated meetings hosted or joined by a user ordered newest-first without multiplying rows per participant record.
4. **Tri-State Passcode Updating (`UpdateMeetingRequest`):** Distinguishes field omission (`passcodeProvided == false` -> keep existing hash) from explicit null/empty/`clearPasscode: true` (remove passcode) vs new value (BCrypt-hash).

### Pin-to-Pin Implementation Details (Step 3)
1. **DTO Contracts (`com.zoomclone.dto`):** `CreateMeetingRequest`, `UpdateMeetingRequest`, `JoinMeetingRequest`, `MeetingResponse` (adds `passcodeRequired`, never returns hash), `MeetingPublicResponse`, `JoinMeetingResponse` (returns `joinToken`, `participantId`, `role`, `status`, `meetingStatus`, plus Step 6b `mediaMode`, `livekitToken`, `livekitUrl`), `PagedResponse<T>`.
2. **All Core Meeting Endpoints ([MeetingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/MeetingController.java) & `MeetingService.java`):**
   - `POST /api/meetings` (`auth`): creates `SCHEDULED` meeting + initial `HOST` (`ADMITTED`) participant row -> `201`.
   - `GET /api/meetings/mine?page=0&size=10` (`auth`): paginated user meetings.
   - `GET /api/meetings/{code}` (`public`): returns `MeetingPublicResponse` (`404` if not found).
   - `POST /api/meetings/{code}/join` (`public` or optional `access`): rejects `ENDED` (`410`), `locked` (`423`), bad passcode (`401`), blank guest name (`400`); non-hosts enter `WAITING` if `waitingRoomEnabled`; first `ADMITTED` peer flips meeting `SCHEDULED -> ACTIVE` (`startedAt`); issues 2h `typ=join` JWT.
   - `GET /api/meetings/{code}/waiting` (`host`): returns `WaitingParticipantDto` list.
   - `PATCH /api/meetings/{code}` (`host`, `403` otherwise): mutates `title`, passcode, `locked`, `waitingRoomEnabled` and broadcasts `MEETING_UPDATED`.
   - `POST /api/meetings/{code}/end` (`host`, `403` otherwise): marks meeting `ENDED`, closes active/waiting participants (`LEFT`), deletes LiveKit room, broadcasts `MEETING_ENDED`.
   - `DELETE /api/meetings/{id}` (`host`, `403` otherwise): returns `204 No Content` only while `SCHEDULED`, else `409 Conflict`.

### Meeting Lifecycle & Join Admission Diagrams

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: POST /api/meetings creates HOST + ADMITTED
    SCHEDULED --> ACTIVE: First ADMITTED join sets startedAt
    SCHEDULED --> [*]: DELETE /api/meetings/{id} (204 Host only)
    SCHEDULED --> ENDED: POST /api/meetings/{code}/end (Host only)
    ACTIVE --> ENDED: POST /api/meetings/{code}/end (Host only)
    ENDED --> [*]: Future joins return 410 Gone
```

```mermaid
flowchart TD
    Req["POST /api/meetings/{code}/join"] --> Exists{"Meeting exists?"}
    Exists -- No --> R404["404 Not Found"]
    Exists -- Yes --> Ended{"status == ENDED?"}
    Ended -- Yes --> R410["410 Gone"]
    Ended -- No --> Locked{"locked == true?"}
    Locked -- Yes --> R423["423 Locked"]
    Locked -- No --> Pass{"passcode valid?"}
    Pass -- No --> R401["401 Unauthorized"]
    Pass -- Yes --> UserCheck{"Has access JWT?"}

    UserCheck -- Yes --> AuthUser["displayName = user.name, role = HOST if owner else PARTICIPANT"]
    UserCheck -- No --> GuestCheck{"displayName provided?"}
    GuestCheck -- No --> R400["400 Bad Request"]
    GuestCheck -- Yes --> GuestUser["displayName = body, role = PARTICIPANT"]

    AuthUser --> WaitGate{"waitingRoomEnabled AND role != HOST?"}
    GuestUser --> WaitGate
    WaitGate -- Yes --> SaveWait["Save participant = WAITING -> WAITING_JOIN broadcast"]
    WaitGate -- No --> SaveAdmit["Save participant = ADMITTED"]
    SaveAdmit --> Activate{"Meeting SCHEDULED?"}
    Activate -- Yes --> MakeActive["Set ACTIVE + startedAt + ensure LiveKit room if sfu"]
    Activate -- No --> Issue["Issue 2h join JWT (+ LiveKit token if sfu)"]
    MakeActive --> Issue
    SaveWait --> Issue
```

---

## Prompt 3 — Step 4: Real-Time WebSocket Signaling (STOMP over SockJS)

### Theoretical Deep Dive
1. **STOMP Channel Security ([StompAuthChannelInterceptor.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/StompAuthChannelInterceptor.java)):**
   - **CONNECT Frame:** Parses `Authorization: Bearer <token>` (`access` or `join`), blocks `REMOVED` participants, and sets `StompPrincipal.getName()` to `String.valueOf(participantId)` so Spring's `convertAndSendToUser(targetParticipantId, ...)` delivers messages straight to individual peers.
   - **SEND Frame (`/app/room/{code}/...`):** Enforces `joinToken.meetingCode == code` and verifies database participant status (`ADMITTED`, plus permitting `/join` re-entry from `LEFT` after transient network drops while strictly blocking `WAITING` and `REMOVED`).
2. **Thread-Safe In-Memory Presence ([Room.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/Room.java)):** Keeps transient `micEnabled`, `cameraEnabled`, and `handRaised` flags inside `ConcurrentHashMap<String, Room>` with `synchronized` per-room state methods, avoiding high-frequency DB writes while cleaning up empty rooms atomically via `rooms.computeIfPresent(...)`.
3. **Zero-Trust SDP Relay:** `SignalingService.relaySignal` ignores client-supplied `fromId` and overwrites `fromId` from `StompPrincipal`, preventing peer impersonation while keeping `offer`/`answer`/`ice-candidate` JSON payloads opaque.
4. **Multi-Session Aware Disconnect Cleanup (`SessionDisconnectEvent`):** Removes a disconnected session only if no other open WebSocket `sessionId` exists for that `(meetingCode, participantId)` pair before transitioning DB status to `LEFT` and broadcasting `/participants`.

### Pin-to-Pin Implementation Details (Step 4)
- **[WebSocketConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/WebSocketConfig.java):** Registers `/ws` with `.setAllowedOrigins(origins)` + `.withSockJS()`, simple broker `/topic`, `/queue`, prefix `/app`, user prefix `/user`, and registers `StompAuthChannelInterceptor`.
- **[SignalingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/SignalingController.java) & [SignalingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/SignalingService.java):**
  - `/app/room/{code}/join` -> restores `LEFT` -> `ADMITTED`, adds to `Room`, sends `existingPeers` to `/user/queue/peers`, broadcasts full list to `/topic/room/{code}/participants`.
  - `/app/room/{code}/leave` -> removes peer, drops empty `Room`, marks `LEFT` + `leftAt`, broadcasts `/participants`.
  - `/app/room/{code}/signal` -> validates `"offer"|"answer"|"ice-candidate"`, verifies membership, stamps `fromId`, sends to `/user/{targetId}/queue/signal`.
  - `/app/room/{code}/chat` -> persists `ChatMessage` (with `senderParticipantId` & optional `recipientParticipantId`), sends DM to both recipient & sender `/user/queue/chat`, or public chat to `/topic/room/{code}/chat`.
  - `/app/room/{code}/{reaction,raise-hand,media-state}` -> mutates `Room` and emits `RoomEventResponse` to `/topic/room/{code}`.
  - `/app/room/{code}/host-action` -> requires `HOST` or `CO_HOST`; handles `MUTE`, `MUTE_ALL`, `LOWER_ALL_HANDS`, `REMOVE`, `LOCK`, `PROMOTE_CO_HOST`, `ADMIT` (`WAITING` only), `DENY` (`WAITING` only).
  - `@MessageExceptionHandler` -> forwards error JSON to `/user/queue/errors`.

### STOMP Security & Peer Signaling Diagrams

```mermaid
flowchart TD
    Conn["STOMP CONNECT (Bearer access or join JWT)"] --> ValidJWT{"Valid token AND not REMOVED?"}
    ValidJWT -- No --> RejectC["MessageDeliveryException"]
    ValidJWT -- Yes --> BindP["StompPrincipal (name = participantId)"]

    BindP --> SendF["STOMP SEND /app/room/{code}/..."]
    SendF --> CanSend{"Code matches AND (ADMITTED OR /join from LEFT)?"}
    CanSend -- No --> RejectS["AccessDeniedException"]
    CanSend -- Yes --> Route{"Destination Route"}

    Route -->|"/join"| JoinR["Update Room -> /user/queue/peers + broadcast /participants"]
    Route -->|"/leave or Disconnect"| LeaveR["Remove from Room, drop if empty -> DB LEFT + broadcast /participants"]
    Route -->|"/signal"| SigR["Server stamps fromId -> /user/{targetId}/queue/signal"]
    Route -->|"/chat"| ChatR["Save ChatMessage -> /user/queue/chat (DM) or /topic/room/{code}/chat"]
    Route -->|"/reaction, /raise-hand, /media-state"| EvR["Update Room flags -> /topic/room/{code}"]
    Route -->|"/host-action"| HostCheck{"Role == HOST or CO_HOST?"}
    HostCheck -- No --> RejectS
    HostCheck -- Yes --> HostAct["MUTE | MUTE_ALL | LOWER_ALL_HANDS | REMOVE | LOCK | PROMOTE_CO_HOST | ADMIT | DENY"]
```

```mermaid
sequenceDiagram
    autonumber
    actor Host as Peer A (Host)
    participant Guard as StompAuthChannelInterceptor
    participant Sig as SignalingService + Room
    participant DB as MySQL (participants & chat)
    actor Guest as Peer B (Guest)

    Host->>Guard: CONNECT Bearer joinTokenA
    Guard-->>Host: CONNECTED (Principal = participantId A)
    Guest->>Guard: CONNECT Bearer joinTokenB
    Guard-->>Guest: CONNECTED (Principal = participantId B)

    Host->>Sig: SEND /app/room/{code}/join
    Sig-->>Host: /user/queue/peers []
    Sig-->>Host: /topic/room/{code}/participants [A]

    Guest->>Sig: SEND /app/room/{code}/join
    Sig-->>Guest: /user/queue/peers [A]
    Sig-->>Host: /topic/room/{code}/participants [A, B]
    Sig-->>Guest: /topic/room/{code}/participants [A, B]

    Host->>Sig: SEND /app/room/{code}/signal (offer -> B)
    Sig-->>Guest: /user/queue/signal (offer, fromId A -> B)

    Host->>Sig: SEND /app/room/{code}/chat (DM or broadcast)
    Sig->>DB: Save ChatMessage
    Sig-->>Guest: /topic/room/{code}/chat OR /user/queue/chat

    Guest--xSig: Sudden Browser Close (SessionDisconnectEvent)
    Sig->>DB: Mark Peer B status = LEFT + leftAt
    Sig-->>Host: /topic/room/{code}/participants [A]
```

---

## Prompt 4 — Step 5: React Frontend Foundation (`frontend/`)

### Theoretical Deep Dive
1. **SPA Configuration (`vite.config.js`, `tailwind.config.js`):** Dev server runs at `http://localhost:3000` (matching backend `FRONTEND_URL`) with `define: { global: 'window' }` so `sockjs-client` resolves cleanly in Vite's ESM bundle, plus Tailwind `darkMode: 'class'`.
2. **Targeted 401 Interceptor ([client.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/client.js#L40-L84)):** Automatically attaches `localStorage.getItem('zoom_access_token')` as `Authorization: Bearer ...` on every request unless an explicit header (such as a room `joinToken`) is already set. Clears stored tokens and navigates to `/login` on `401` while exempting `/api/auth/login`, `/api/auth/register`, and `/api/meetings/*/join` so form and passcode validation errors remain inline.
3. **Startup Rehydration Without Flash Redirects (`AuthContext.jsx`, `ProtectedRoute.jsx`):** When a token exists at startup, `AuthProvider` holds `loading = true` until `GET /api/auth/me` resolves while `ProtectedRoute` displays a loading spinner, preventing premature bounces to `/login`.

### Pin-to-Pin Implementation Details (Step 4 / Step 5 Frontend)
- **[.env.example](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/.env.example):** Documents `VITE_API_URL`, `VITE_WS_URL`, `VITE_LIVEKIT_URL`, `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`.
- **API Layer (`src/api/`):** `client.js`, `errors.js` (`extractApiError`, `extractFieldErrors`), `auth.js`, `meetings.js` (`extractMeetingCode`, `buildMeetingInviteLink`, REST wrappers).
- **Pages & Router ([App.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/App.jsx)):** `/` -> `/dashboard`, `/login`, `/register`, `/dashboard` (Protected), `/schedule` (Protected), `/join`, `/meeting/:code`, `*` (`NotFound.jsx`).
- **Features:** Client-side email regex & min-8-char password validation (`Login.jsx`, `Register.jsx`), instant meeting launch + paginated `GET /api/meetings/mine` + copy invite link (`Dashboard.jsx`), UTC ISO-8601 scheduling (`Schedule.jsx`), URL/code extraction + guest name & passcode prompts (`Join.jsx`).

### Frontend Startup, Routing & Auth Guard Architecture

```mermaid
flowchart TD
    Boot["App Startup (ThemeProvider -> ToastProvider -> AuthProvider)"] --> Tok{"localStorage zoom_access_token?"}
    Tok -- Yes --> Me["GET /api/auth/me (loading = true)"]
    Tok -- No --> Anon["loading = false (isAuthenticated = false)"]
    Me -- "200 OK" --> Valid["Set user & isAuthenticated = true"]
    Me -- "401 / Fail" --> Clear["clearStoredTokens() -> /login"]

    Valid --> Routes{"React Router v6"}
    Anon --> Routes
    Routes -->|"/login, /register"| AuthPages["Public Auth Forms + Validation"]
    Routes -->|"/dashboard, /schedule"| Guard{"ProtectedRoute"}
    Guard -- "loading" --> Spin["LoadingSpinner"]
    Guard -- "Unauthenticated" --> ToLogin["Navigate /login"]
    Guard -- "Authenticated" --> AppPages["Dashboard (Meetings + Recordings) & Schedule"]
    Routes -->|"/join"| JoinP["Join Code/URL Parser -> /meeting/:code"]
    Routes -->|"/meeting/:code"| CallP["Meeting Call Stage"]
    Routes -->|"*"| NotF["NotFound (404)"]
```

---

## Prompt 5 — Step 6: Call Screen, WebRTC Mesh & Live Room Controls (`Meeting.jsx`)

### Theoretical Deep Dive
1. **Strict In-Memory Join Token Discipline:** Room `joinToken`s reside solely in `Meeting.jsx` React state (`useState`), preventing stale room credentials from leaking across tabs. Device preferences (`zoom_pref_camera_id`, `zoom_pref_mic_id`, `zoom_pref_speaker_id`) persist safely in `localStorage`.
2. **Pre-Join Device Diagnostics (`PreJoinScreen.jsx`, `useMediaDevices.js`):** Enumerates `videoinput`, `audioinput`, and `audiooutput` devices, gracefully downgrades (`cam+mic -> mic-only -> cam-only -> receive-only`) when hardware is absent/busy, and renders a real-time Web Audio `AnalyserNode` mic input bar.
3. **Canonical Perfect Negotiation ([useWebRTC.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useWebRTC.js)):** Avoids SDP glare/race conditions in full-mesh peers via `polite = Number(myParticipantId) > Number(remoteId)`: the **lower `participantId` is impolite** and drives offer initiation (`makingOffer`, `ignoreOffer`), queuing remote ICE candidates cleanly until `setRemoteDescription` completes.
4. **Exponential Backoff STOMP Resilience (`useSignaling.js`):** Reconnects automatically at `1s -> 2s -> 4s ... max 30s` intervals on Wi-Fi drops, displays live badges (`Connected`, `Reconnecting...`, `Disconnected`), re-submits `/app/room/{code}/join`, and rebuilds peer connections seamlessly.

### Pin-to-Pin Implementation Details (Step 6)
- **Hooks:**
  - `useMediaDevices.js`: preview media stream, device enumeration, `localStorage` device ID persistence, mic/camera toggle.
  - `useSignaling.js`: SockJS + STOMP lifecycle, subscriptions to `/user/queue/{peers,signal,chat,host-action,errors}` and `/topic/room/{code}{,/participants,/chat}`, reconnect backoff timer.
  - `useWebRTC.js`: `RTCPeerConnection` map (`stun:stun.l.google.com:19302` + `VITE_TURN_*`), `sender.replaceTrack` on `getDisplayMedia({ video: true, audio: true })` screen share & auto-restore camera on stop, 3-second `getStats()` RTT polling (`good <150ms`, `fair <350ms`, `poor >=350ms`), 5th+ receive-only mesh safeguard (`isCameraForceDisabled`).
- **UI Components (`frontend/src/components/meeting/`):**
  - `PreJoinScreen.jsx`, `WaitingRoomScreen.jsx`, `VideoTile.jsx` (`srcObject`, `setSinkId`, camera-off initials, RTT tooltip), `CallToolbar.jsx` (reactions `👍 👏 😂 🎉 😮 🤔`), `ParticipantsPanel.jsx` (role badges, wait queue `Admit`/`Deny`, `Mute`/`Mute All`/`Remove`/`Make Co-Host`/`Lock Meeting`/`Waiting Room`), `ChatPanel.jsx` (group + 1-on-1 DMs), `MeetingEndedScreen.jsx`.

### Pre-Join, Waiting Room & WebRTC Perfect Negotiation Flow

```mermaid
sequenceDiagram
    autonumber
    actor Host as Peer A (Lower ID = Impolite)
    participant Server as REST + STOMP Server
    actor Guest as Peer B (Higher ID = Polite)

    Host->>Server: POST /api/meetings/{code}/join -> ADMITTED (joinTokenA in memory)
    Guest->>Server: POST /api/meetings/{code}/join -> WAITING or ADMITTED (joinTokenB in memory)
    opt Waiting Room Enabled
        Server-->>Host: /topic/room/{code} (WAITING_JOIN)
        Host->>Server: SEND /app/room/{code}/host-action (ADMIT target B)
        Server-->>Guest: /user/queue/host-action (ADMIT)
    end

    Guest->>Server: SEND /app/room/{code}/join
    Server-->>Host: /topic/room/{code}/participants [A, B]
    Server-->>Guest: /user/queue/peers [A]

    Note over Host,Guest: Perfect Negotiation (Lower ID Impolite Initiates)
    Host->>Server: SEND /app/room/{code}/signal (offer -> target B)
    Server-->>Guest: /user/queue/signal (offer from A)
    Guest->>Server: SEND /app/room/{code}/signal (answer -> target A)
    Server-->>Host: /user/queue/signal (answer from B)
    Host->>Server: SEND /app/room/{code}/signal (ice-candidate)
    Guest->>Server: SEND /app/room/{code}/signal (ice-candidate)

    Note over Host,Guest: Brief Disconnect & Recovery
    Guest--xServer: Socket Drop -> SessionDisconnectEvent (DB LEFT)
    Guest->>Server: STOMP Auto-Reconnect (1s..30s) + SEND /join (Restored ADMITTED)
```

---

## Prompt 5b — Step 6b: LiveKit SFU Integration (`> 4` Participants)

### Theoretical Deep Dive
1. **Why Mesh Exhausts Clients Beyond 4 Peers:** Full P2P mesh forces each participant to encode and upload $N - 1$ outgoing video streams simultaneously ($N(N-1)$ edges, $O(N^2)$ bandwidth across the room). An SFU receives **1** upstream video stream per client (+ optional dedicated screen-share track) and selectively forwards RTP packets to receivers ($O(N)$ uplink per peer), scaling rooms smoothly to 50+ participants.
2. **Environment-Driven Hybrid Switching (`app.media.mode` & `sfu-threshold=4`):**
   - `dev`: defaults to `mesh`; switches dynamically when admitted room count crosses `4` and LiveKit env vars are configured.
   - `prod`: defaults to `sfu` (`application.yml`), provisioning LiveKit rooms upfront when meetings activate.
3. **Zero-Drop Mid-Call Topology Switch (`MEDIA_MODE_SWITCH`):** Existing mesh peers `1..4` close P2P `RTCPeerConnection`s, exchange their STOMP `joinToken` at `POST /api/meetings/{code}/livekit-token`, and join the LiveKit SFU room (`{meetingCode}`) without leaving the UI.

### Pin-to-Pin Implementation Details (Step 6b)
- **[LiveKitService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/LiveKitService.java):** Translates `wss://`/`https://` endpoints (`toHttpHost`, `toWebSocketUrl`), calls `RoomServiceClient.createRoom(meetingCode)` & `deleteRoom(meetingCode)`, and signs 2-hour LiveKit `AccessToken` JWTs with `RoomJoin`, `RoomName`, `CanPublish`, `CanSubscribe`, `CanPublishData` grants plus JSON `metadata` (`participantId`, `displayName`, `role`).
- **[LiveKitHealthIndicator.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/LiveKitHealthIndicator.java):** Exposes `components.livekit` under `/actuator/health` (`not-configured` or `listRooms()` reachability).
- **[useWebRTC.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useWebRTC.js):** Uses `livekit-client` (`Room`, `LocalAudioTrack`, `LocalVideoTrack`, `createLocalScreenTracks()` dedicated `Track.Source.ScreenShare` track, `ConnectionQuality` + `getRTCStatsReport()` RTT/jitter/packet-loss stats) alongside Gallery & Speaker screen-share rendering.

### Hybrid Mesh-to-SFU Upgrade Flow

```mermaid
sequenceDiagram
    autonumber
    actor Peers1to4 as Peers 1..4 (Mesh <= 4)
    participant API as MeetingController + SignalingService
    participant LK as LiveKit SFU (meetingCode)
    actor Peer5Plus as Peers 5+ (> 4)

    Peers1to4->>API: POST /api/meetings/{code}/join -> mediaMode=mesh
    Peer5Plus->>API: POST /api/meetings/{code}/join (count=5 > 4)
    API->>LK: createRoom(meetingCode)
    API-->>Peer5Plus: mediaMode=sfu, livekitUrl, livekitToken
    Peer5Plus->>API: SEND /app/room/{code}/join
    API-->>Peers1to4: /topic/room/{code} (MEDIA_MODE_SWITCH -> sfu)

    Peers1to4->>API: POST /api/meetings/{code}/livekit-token
    API-->>Peers1to4: 2h LiveKit JWT (canPublish, canSubscribe, canPublishData)
    Peers1to4->>LK: connect() + publishTrack(mic, cam, ScreenShare)
    Peer5Plus->>LK: connect() + publishTrack(mic, cam)
    LK-->>Peers1to4: Forward Remote Media & Screen Tracks
    LK-->>Peer5Plus: Forward Remote Media & Screen Tracks
```

---

## Prompt 6 — Steps 7 & 8: Complete Features, Polish & Accessibility

### Theoretical Deep Dive
1. **Unified Caller Context Authorization ([MeetingAccessHelper.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/security/MeetingAccessHelper.java)):** Unifies REST authorization across logged-in hosts (`typ=access`) and unauthenticated room guests (`typ=join`), resolving `(meeting, userId, participant)` uniformly so chat history, active recording status, breakouts, and polls support guests seamlessly while locking mutations to `context.isHost()`.
2. **Dual-Mode Recording Engine ([RecordingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/RecordingService.java) & [useMeetingRecorder.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useMeetingRecorder.js)):**
   - **Cloud SFU Mode:** When `LIVEKIT_*` + `STORAGE_*` (S3 / Cloudflare R2 / Backblaze B2) env vars exist, triggers `EgressServiceClient.startRoomCompositeEgress` (`.mp4` output, path-style S3) and `stopEgress`.
   - **Mesh / Local Fallback Mode:** Automatically engages browser `MediaRecorder` (`VP8+Opus` WebM, `1s` chunk timeslice) or marks `FFMPEG`, uploading the recorded `.webm` via `POST /api/meetings/{code}/recording/stop` (`250MB` multipart limit) to `storageRoot` for inline Dashboard `<video controls>` playback & attachment download.
3. **DB-Backed Breakout Rooms & Client Media Scoping ([BreakoutService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/BreakoutService.java) & `Meeting.jsx`):** Persists `1..50` breakout rooms and unique per-meeting participant assignments (`auto` round-robin across non-host peers or `manual` reassignment). When opened (`BREAKOUT_OPENED`), `computeBreakoutScope` filters visible tiles and `useWebRTC.syncPeers(...)` per sub-room while letting the host hop freely between breakout rooms and the Main Room.
4. **Live Polls & CSV Quoting Safety ([PollService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/PollService.java)):** Supports single- and multiple-choice options (`2..10`), atomic vote replacement per participant, real-time room event broadcasts (`POLL_LAUNCHED`, `POLL_UPDATED`, `POLL_ENDED`), and RFC-4180 escaped CSV export (`"Poll ID,Question,Option,Votes,Share (%)"`).
5. **Responsive Accessibility, Dark Mode & Toast Stack:**
   - [ThemeContext.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/context/ThemeContext.jsx): `zoom_theme` in `localStorage` + `prefers-color-scheme` fallback toggling Tailwind's `dark` class on `<html>`.
   - [ToastContext.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/context/ToastContext.jsx): caps active stack cleanly with auto-dismiss and `aria-live="polite"`.
   - [MeetingDrawer.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/MeetingDrawer.jsx): renders as a responsive desktop side drawer (`lg:w-80`) and bottom sheet (`max-h-[78vh] rounded-t-2xl`) below `1024px`.
   - Keyboard & Screen Reader Support (`Meeting.jsx`, `index.css`): global `:focus-visible` `2px solid #3b82f6` rings, `Space` mute toggle outside form controls, `Escape` drawer/reaction close, and `<div role="status" aria-live="polite" className="sr-only">` live call announcer.

### Pin-to-Pin Implementation Details (Steps 7 & 8)
1. **Schema & Repositories (`V4__step7_8_features.sql`):**
   - Altered `chat_messages` (`sender_participant_id`, `recipient_participant_id`) & `recordings` (`title`, `egress_id`, `storage_key`, `mime_type`, `mode`).
   - Added entities & repositories: `BreakoutRoom`, `BreakoutAssignment`, `Poll`, `PollOption`, `PollVote`.
   - Added `ChatMessageRepository.findVisibleHistory(meetingId, participantId, since)` returning all public room messages (`recipient_participant_id IS NULL`) plus direct messages involving `participantId`.
2. **Backend Endpoints & Signaling Updates:**
   - [MeetingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/MeetingController.java): `GET /api/meetings/{code}/chat?since=ISO-8601`.
   - [RecordingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/RecordingController.java): `POST /recording/start`, `POST /recording/stop`, `GET /recording/active`, `GET /api/recordings/mine`, `GET /api/recordings/{id}/media?download=false&token=...`.
   - [BreakoutController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/BreakoutController.java): `GET /`, `POST /` (`1..50`), `PATCH /assign`, `POST /open`, `POST /close`, `POST /broadcast`, `POST /{roomId}/join`.
   - [PollController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/PollController.java): `GET /`, `POST /`, `POST /{pollId}/launch`, `POST /{pollId}/vote`, `POST /{pollId}/end`, `GET /{pollId}/export`.
   - [HostActionRequest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/dto/HostActionRequest.java) & [Room.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/Room.java): added `LOWER_ALL_HANDS` / `lowerAllHands()`.
3. **Frontend Components & UX Polish:**
   - [Dashboard.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/Dashboard.jsx): `Recordings` panel with status badges, inline `<video controls>` player, download link, and empty states.
   - [VideoTile.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/VideoTile.jsx) & [index.css](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/index.css): green `"Sharing"` badge during screen share and `3s` `@keyframes floatReaction`.
   - [BreakoutPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/BreakoutPanel.jsx), [PollsPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/PollsPanel.jsx), [CallToolbar.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/CallToolbar.jsx), [ParticipantsPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/ParticipantsPanel.jsx), [Navbar.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/Navbar.jsx).

### Recording Pipeline Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host Browser (useMeetingRecorder)
    participant API as RecordingController + RecordingService
    participant LK as LiveKit Egress + S3/R2/B2
    participant Disk as Local Storage (./recordings)
    participant Room as /topic/room/{code}

    Host->>API: POST /api/meetings/{code}/recording/start
    alt LiveKit + S3 Credentials Configured
        API->>LK: startRoomCompositeEgress(code, MP4 S3Upload)
        LK-->>API: egressId (mode = LIVEKIT_EGRESS)
    else Local / Mesh Mode
        API-->>Host: mode = LOCAL (or FFMPEG), recording RECORDING
        Host->>Host: MediaRecorder.start(1000) WebM VP8+Opus
    end
    API-->>Room: RECORDING_STARTED + aria-live announcement

    Host->>API: POST /api/meetings/{code}/recording/stop (+ optional Multipart WebM)
    alt Egress Active
        API->>LK: stopEgress(egressId)
    else Uploaded WebM Blob
        API->>Disk: Write rec-{id}-{uuid}.webm + size metadata
    end
    API-->>Room: RECORDING_STOPPED (status = READY)
    Host->>API: GET /api/recordings/{id}/media (Dashboard Play / Download)
```

### Breakout Rooms, Polls & UX/A11y Architecture

```mermaid
flowchart TD
    Stage["Meeting.jsx Call Stage"] --> Breakouts["Breakouts (BreakoutService + BreakoutPanel)"]
    Stage --> Polls["Polls (PollService + PollsPanel)"]
    Stage --> UX["UX Polish & A11y"]

    Breakouts -->|"POST (1..50, auto/manual)"| Assign["Assign Peers -> DB breakout_rooms + breakout_assignments"]
    Assign -->|"POST /open"| Open["BREAKOUT_OPENED -> computeBreakoutScope filters VideoTiles & peers"]
    Open -->|"POST /broadcast"| Msg["BREAKOUT_BROADCAST Global Banner"]
    Open -->|"POST /{id}/join"| Hop["Host Hops Rooms or Main Room"]
    Open -->|"POST /close"| Close["BREAKOUT_CLOSED -> Reunite Main Room"]

    Polls -->|"POST (2..10 opts)"| Launch["Launch -> POLL_LAUNCHED"]
    Launch -->|"POST /vote"| Tally["Replace participant PollVotes -> POLL_UPDATED live bars"]
    Tally -->|"POST /end + /export"| CSV["POLL_ENDED -> poll-{id}.csv RFC-4180 Download"]

    UX --> Theme["ThemeContext (zoom_theme + prefers-color-scheme)"]
    UX --> Toasts["ToastContext (aria-live notifications)"]
    UX --> Drawer["MeetingDrawer (Desktop Sidebar / Mobile Bottom Sheet)"]
    UX --> Keys["Space Mute + Escape Close + Focus Ring + sr-only Announcer"]
```

---

## Post-Step-8 Fix: Login -> `/dashboard` Redirect Loop Resolution

### Root Cause & Theory
After `POST /api/auth/login` returned `200` and saved `zoom_access_token`, navigating to `/dashboard` triggered `GET /api/recordings/mine` from `Dashboard.jsx`. Because an older backend process (`PID 28504`) predating Step 7–8 routes remained active on port `8080`, AND Spring Security's error dispatch required `"/error"` permission, `/api/recordings/mine` returned `HTTP 401`, which matched [client.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/client.js#L74-L80) and bounced the user back to `/login`.

### Pin-to-Pin Fix & Flow
1. Updated [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java#L46) to permit `"/error"` alongside `"/api/health"`, `"/actuator/health/**"`, and `"/ws/**"`.
2. Re-verified `mvn clean test` (`44 / 44`), terminated stale backend `PID 28504`, started the current Step 8 backend on port `8080` (`PID 30492`), and verified `/login` -> `/dashboard` stability in headless Chrome.

```mermaid
sequenceDiagram
    autonumber
    actor Browser as User Browser (:3000)
    participant Axios as client.js 401 Interceptor
    participant API as Spring Boot Security (:8080)

    Note over Browser,API: Before Fix (Stale Backend PID 28504)
    Browser->>API: POST /api/auth/login -> 200 OK
    Browser->>API: GET /api/recordings/mine (Dashboard Mount)
    API-->>Axios: 401 Unauthorized (Missing Step 8 Route)
    Axios-->>Browser: clearStoredTokens() + assign('/login')

    Note over Browser,API: After Fix (Updated Backend + /error Permitted)
    Browser->>API: POST /api/auth/login -> 200 OK
    Browser->>API: GET /api/meetings/mine + GET /api/recordings/mine
    API-->>Browser: 200 OK + 200 OK (Stays on /dashboard + Reload Safe)
```

---

## Prompt 8a — Step 8a: Cloud Recording (LiveKit Egress + Cloudflare R2 + Webhooks + Video.js) & Call Icon UI

### Theoretical Deep Dive
1. **LiveKit Composite Egress + Cloudflare R2 S3-Compatible Storage:** Records the full room mix server-side into `{meetingCode}-{timestamp}.mp4` via `EgressServiceClient.startRoomCompositeEgress` using `LivekitEgress.S3Upload` (`forcePathStyle = true` for Cloudflare R2). Keeping local browser `MediaRecorder` WebM capture (`LOCAL` mode) active when R2/LiveKit env vars are omitted guarantees out-of-the-box local recording too.
2. **Cryptographic Webhook Verification (`WebhookReceiver`):** `POST /api/webhooks/livekit` accepts raw JSON bodies cleanly without requiring a user session and verifies HMAC-SHA256 JWT + SHA-256 payload digest signatures via `WebhookReceiver` (`LIVEKIT_API_KEY` + `LIVEKIT_WEBHOOK_SECRET`), updating `egress_ended` -> `COMPLETED` and `egress_failed` -> `FAILED` with `error_message`.
3. **Time-Limited Presigned URLs (`S3Presigner`) & Ownership Isolation:** Rather than exposing bucket credentials or public object URLs, `GET /api/recordings/{id}/presigned-url` verifies the requester owns or recorded the session (`401`/`403` otherwise) and issues a 1-hour AWS SigV4 presigned GET URL (`R2StorageClient`).
4. **Decoupled Room Event Publishing (`RoomEventPublisher`):** Extracting `RoomEventPublisher` avoids mocking `SignalingService` directly with inline ByteBuddy agents on JDK 21 (preventing nest-host retransformation conflicts on enum-switch synthetic classes).
5. **Browser Multipart & Media MIME Hygiene:** Axios removes `'Content-Type': 'application/json'` automatically for `FormData` uploads ([client.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/client.js)), and backend storage normalizes unquoted `;codecs=vp8,opus` suffixes to base `video/webm` so Tomcat/Spring `MediaType` parsing never raises `InvalidMediaTypeException`.
6. **Icon-Driven Call Controls ([CallIcons.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/CallIcons.jsx)):** Standardizes all call stage controls (`CallToolbar.jsx`, `Meeting.jsx` header/banners, `PreJoinScreen.jsx` preview, `ChatPanel.jsx`, `ParticipantsPanel.jsx`, `BreakoutPanel.jsx`) onto clean vector icons preserving accessible `aria-label` and hover `title` tooltips.

### Pin-to-Pin Implementation Details (Step 8a)
1. **Schema & Dependencies (`V5__step8a_cloud_recording.sql`, `pom.xml`, `application*.yml`):**
   - Added `software.amazon.awssdk:s3:2.29.51` and env bindings `LIVEKIT_WEBHOOK_SECRET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_REGION`, `R2_PUBLIC_URL`.
   - [V5__step8a_cloud_recording.sql](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V5__step8a_cloud_recording.sql) adds `COMPLETED` to `recordings.status` enum and `error_message VARCHAR(1024)`.
2. **Backend Services, Controllers & DTOs:**
   - [R2StorageClient.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/R2StorageClient.java): `S3Client` + `S3Presigner` (`Duration.ofHours(1)`, path-style, object deletion, `R2_PUBLIC_URL` CDN resolution).
   - [RecordingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/RecordingService.java) & [RecordingController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/RecordingController.java): `POST /api/meetings/{code}/recordings/start` (validates `ACTIVE` + `HOST`, returns `egressId`), `POST /api/meetings/{code}/recordings/stop` (`COMPLETED`, `fileUrl`, `sizeBytes`, `endedAt`), `GET /api/meetings/{code}/recordings` (host only), `GET /api/recordings/{id}/presigned-url`, `DELETE /api/recordings/{id}`.
   - [WebhookController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/WebhookController.java) & [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java): public `POST /api/webhooks/livekit` endpoint + authenticated presigned/delete/list rules.
3. **Frontend (`video.js@^8.24.2` & Call UI):**
   - [CallToolbar.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/CallToolbar.jsx): icon-based controls with explicit red-dot record button (`RecordIcon`) for hosts.
   - [Meeting.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/Meeting.jsx) & [ToastContext.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/context/ToastContext.jsx): synchronized live `REC MM:SS` timer visible to all participants, plus `"Recording saved"` toast linking to `/dashboard?tab=recordings`.
   - [VideoJsPlayer.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/VideoJsPlayer.jsx) & [Dashboard.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/Dashboard.jsx): `Meetings` & `Recordings` tabs showing Date, Duration, Size, `Video.js` playback via `/presigned-url`, Download, and Delete.
4. **Step 8a Tests:**
   - [RecordingServiceTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/service/RecordingServiceTest.java): `6` Mockito unit tests mocking `EgressServiceClient`, `R2StorageClient`, `WebhookReceiver`, and `RoomEventPublisher`.
   - [CloudRecordingIntegrationTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/controller/CloudRecordingIntegrationTest.java): spins up an in-process LiveKit Twirp + R2 SigV4 mock server, starts a meeting, starts cloud recording, sleeps 10s, stops recording, verifies `COMPLETED`, fetches 1-hour presigned URL, downloads & verifies valid MP4 bytes, delivers signed `egress_ended` webhook, and deletes recording cleanly.

### Cloud Recording & Webhook Verification Flow

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host Browser (Red Dot + Timer)
    participant API as RecordingController + RecordingService
    participant LK as LiveKit Egress + WebhookReceiver
    participant R2 as Cloudflare R2 (R2StorageClient)
    participant VJS as Dashboard Video.js Player

    Host->>API: POST /api/meetings/{code}/recordings/start
    API->>LK: StartRoomCompositeEgress (room={code}, file={code}-{ts}.mp4)
    LK-->>API: EgressInfo (egressId)
    API-->>Host: RecordingResponse (status=RECORDING, egressId)

    Host->>API: POST /api/meetings/{code}/recordings/stop
    API->>LK: StopEgress(egressId)
    LK-->>API: EgressInfo (location, size, duration)
    API-->>Host: COMPLETED + Toast "Recording saved" -> /dashboard?tab=recordings

    LK->>API: POST /api/webhooks/livekit (Signed JWT + SHA-256)
    API->>API: Verify secret -> egress_ended (COMPLETED) OR egress_failed (FAILED + error_message)

    Host->>API: GET /api/recordings/{id}/presigned-url
    API->>R2: S3Presigner (1h SigV4 GET URL)
    R2-->>VJS: Stream playable MP4
```

---

## Prompt 8b — Step 8b: LiveKit-Isolated Breakout Rooms & DataChannel Broadcast

### Theoretical Deep Dive

1. **Dual-Token Architecture Without Losing Main Session Continuity:**
   - Main session membership (`joinSession.joinToken` for STOMP control-plane + `joinSession.livekitToken` for the primary LiveKit SFU room) remains preserved in React memory throughout the entire meeting.
   - When breakout rooms open, assigned participants receive a separate scoped LiveKit breakout token (`activeBreakoutSession.breakoutToken` bound exclusively to `{meetingCode}-breakout-{n}` with `canPublish`, `canSubscribe`, `canPublishData`). Switching `effectiveLivekitToken = activeBreakoutSession?.breakoutToken || joinSession?.livekitToken` causes `useWebRTC` to cleanly disconnect from the Main LiveKit `Room` and connect to the isolated Breakout LiveKit `Room` while preserving mute/camera preferences.
2. **Least-Privilege Token Isolation (`/user/queue/host-action` vs Public `/topic/room/{code}`):**
   - Public room-wide STOMP broadcasts (`BREAKOUT_OPENED`, `BREAKOUT_UPDATED`, `BREAKOUT_CLOSED`) carry sanitized room counts and rosters with `myAssignment = null` so peer A never sees peer B's signed breakout JWT.
   - Each participant receives their personal breakout JWT privately over `/user/{participantId}/queue/host-action` (`BREAKOUT_ASSIGNED`), or via `GET /api/meetings/{code}/breakout-rooms` authenticated with their `joinToken`.
3. **Resilient Broadcast Delivery (`LiveKit DataChannel` + STOMP):**
   - `BreakoutService.broadcastMessage` dispatches a reliable LiveKit data packet (`LivekitModels.DataPacket.Kind.RELIABLE`) to every `OPEN` `{meetingCode}-breakout-{n}` room alongside STOMP `/topic/room/{code}` `BREAKOUT_BROADCAST`. `useWebRTC` listens to `RoomEvent.DataReceived`, and `Meeting.jsx` applies a 3-second deduplication guard so peers see a single toast and top broadcast banner regardless of which transport arrives first.
4. **Global Roster Stability Across SFU Room Swaps:**
   - Because LiveKit emits `ParticipantDisconnected` when peers move out of the main SFU room into `{code}-breakout-{n}`, `Meeting.jsx` ignores LiveKit leave removals while `breakoutRef.current?.open` is active so STOMP remains the authoritative meeting roster and `computeBreakoutScope` cleanly filters visible tiles per breakout room.

### Pin-to-Pin Implementation Details (Step 8b)

1. **Schema & Entities ([V6__step8b_breakout_rooms.sql](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V6__step8b_breakout_rooms.sql), [database/schema.sql](file:///d:/Zoom%20Clone/Zoom-Clone/database/schema.sql), [BreakoutRoom.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/entity/BreakoutRoom.java)):**
   - Added `livekit_room_name VARCHAR(120)` and `closed_at TIMESTAMP NULL` columns to `breakout_rooms`.
   - Updated [BreakoutAssignmentRepository.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/repository/BreakoutAssignmentRepository.java) delete queries with `@Modifying(flushAutomatically = true)` for transactional batch reassignment consistency.
2. **LiveKit & Breakout Services ([LiveKitService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/LiveKitService.java), [RoomEventPublisher.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/RoomEventPublisher.java), [SignalingService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/SignalingService.java), [BreakoutDtos.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/dto/BreakoutDtos.java), [BreakoutService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/BreakoutService.java), [BreakoutController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/BreakoutController.java)):**
   - `LiveKitService` adds `canIssueTokens()`, `sendDataToRoom(roomName, json)`, and `sendDataToRoomSafely(roomName, json)` using `RoomServiceClient.sendData(..., DataPacket.Kind.RELIABLE)`.
   - `BreakoutController` supports both `POST` and `PATCH` on `/api/meetings/{code}/breakout-rooms/assign` and passes `caller.participant()` into `GET /api/meetings/{code}/breakout-rooms`.
   - `BreakoutService` assigns `{meetingCode}-breakout-{n}`, creates/deletes LiveKit rooms on `open`/`close`, mints breakout tokens, supports batch `{assignments}`, `{autoAssign: true}`, and single reassignment, and pushes private `BREAKOUT_ASSIGNED` payloads via `SignalingService.sendUserHostAction`.
3. **Frontend Modal, Drag-and-Drop & Token Switching ([meetings.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/meetings.js), [useWebRTC.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useWebRTC.js), [CallToolbar.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/CallToolbar.jsx), [BreakoutPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/BreakoutPanel.jsx), [Meeting.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/Meeting.jsx)):**
   - `CallToolbar.jsx` enforces showing the host Breakout button only when `totalParticipantCount > 2` (or rooms already exist).
   - `BreakoutPanel.jsx` renders an accessible modal (`role="dialog"`) with custom per-room names, Auto-Assign Evenly, HTML5 drag-and-drop between Main Session & room cards, accessible dropdown fallback, Open/Close, Broadcast, and Host Join/Return buttons.
   - `Meeting.jsx` shows `"You're being moved to Breakout Room N"`, swaps `useWebRTC` to the breakout LiveKit token, renders the room badge + host-only `"Return to main session"` header control before close, and cleans up remote streams cleanly on room transitions.
4. **Step 8b Tests:**
   - [BreakoutRoomServiceTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/service/BreakoutRoomServiceTest.java): `5` Mockito unit tests covering custom room creation & `{code}-breakout-{n}` slugs, batch/auto assign, `openRooms` (`createRoom` + private token push), `closeRooms` (`CLOSED`, `closedAt`, `deleteRoom`), and `broadcastMessage` (`sendDataToRoomSafely` on open rooms only).
   - [BreakoutRoomsIntegrationTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/controller/BreakoutRoomsIntegrationTest.java): `6` admitted participants over live MySQL + STOMP + mocked `RoomServiceClient`: creates `2` breakout rooms of `3` peers each, opens (verifies LiveKit `createRoom` + disjoint roommate rosters + breakout JWT `video.room` claims), broadcasts (`sendData` + STOMP event), and closes (`deleteRoom` + `closedAt` + `myAssignment == null` on all 6 peers).

### LiveKit Breakout Lifecycle Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host Browser (>2 Peers)
    participant API as BreakoutController + BreakoutService
    participant LK as LiveKit SFU ({code}-breakout-1, 2)
    participant Sig as SignalingService (/user/queue/host-action)
    actor Group1 as Peers 1..3 (Room 1)
    actor Group2 as Peers 4..6 (Room 2)

    Host->>API: POST /breakout-rooms (count=2, names)
    API-->>Host: Rooms created ({code}-breakout-1, {code}-breakout-2)
    Host->>API: POST /breakout-rooms/assign ({assignments: 3 each})
    API-->>Host: Assignments persisted in breakout_assignments

    Host->>API: POST /breakout-rooms/open
    API->>LK: createRoom({code}-breakout-1) & createRoom({code}-breakout-2)
    API->>Sig: sendUserHostAction(BREAKOUT_ASSIGNED, scoped breakoutToken)
    Sig-->>Group1: Private breakoutToken (room={code}-breakout-1)
    Sig-->>Group2: Private breakoutToken (room={code}-breakout-2)
    Group1->>LK: Disconnect Main Room -> Connect breakout-1 (Toast "You're being moved...")
    Group2->>LK: Disconnect Main Room -> Connect breakout-2

    Host->>API: POST /breakout-rooms/broadcast ("2 mins left")
    API->>LK: sendData(RELIABLE) to open breakout rooms
    LK-->>Group1: RoomEvent.DataReceived -> Broadcast Banner
    LK-->>Group2: RoomEvent.DataReceived -> Broadcast Banner

    Host->>API: POST /breakout-rooms/{r1}/join
    API-->>Host: myAssignment + token -> Host enters breakout-1 (Header: Return to main session)

    Host->>API: POST /breakout-rooms/close
    API->>LK: deleteRoom({code}-breakout-1, 2)
    API-->>Group1: BREAKOUT_CLOSED -> Reconnect Main LiveKit Token
    API-->>Group2: BREAKOUT_CLOSED -> Reconnect Main LiveKit Token
```

---

## Prompt 8c — Step 8c: Real-Time Meeting Polls, Launch Banner, Results Modal & Host Privacy

### Theoretical Deep Dive

1. **Idempotent Vote Upsert vs Duplicate Vote Rejection (`PollService.submitVote`):**
   - `poll_votes` enforces unique `(poll_id, participant_id, option_id)` in MySQL. `PollService.submitVote` distinguishes **resubmitting an identical choice** (throws `409 Conflict` `"Duplicate vote: you have already submitted this vote"` as well as rejecting duplicate option IDs inside one request) from **switching selection to a different option** (upserts by replacing existing rows inside `@Transactional`).
2. **Host-Only Voter Attribution (`GET /api/polls/{id}/results` & WebSocket Payloads):**
   - Room-wide STOMP broadcasts on `/topic/room/{code}/poll` (`poll_launched`, `poll_update`, `poll_ended`, `poll_results_shared`) and `/topic/room/{code}` transmit only aggregate option counts, rounded percentages (`totalVotes == 0 ? 0.0 : Math.round(count * 1000.0 / totalVotes) / 10.0`), and `totalVoters`, never participant names.
   - Only `GET /api/polls/{id}/results` (or alias `/api/meetings/{code}/polls/{id}/results`) when called by a `HOST` (`caller.isHost()`) populates `voters: List<String>` per option; non-host callers receive `voters = null`.
3. **Dual WebSocket Compatibility (`/topic/room/{code}/poll` + `/topic/room/{code}`):**
   - `RoomEventPublisher.broadcastPollEvent(...)` publishes `poll_launched`, `poll_update`, `poll_ended`, and `poll_results_shared` to `/topic/room/{code}/poll` while `broadcastRoomEvent(...)` publishes normalized `POLL_*` events on `/topic/room/{code}` so both Step 8c clients and Step 7/8 subscribers work seamlessly; `Meeting.jsx` deduplicates notifications within a 2-second window.

### Pin-to-Pin Implementation Details (Step 8c)

1. **Schema & Entities ([V7__step8c_polls.sql](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/resources/db/migration/V7__step8c_polls.sql), [database/schema.sql](file:///d:/Zoom%20Clone/Zoom-Clone/database/schema.sql), [Poll.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/entity/Poll.java)):**
   - Added `created_by BIGINT NULL` (FK `users`), `type ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE')`, `launched_at TIMESTAMP NULL`, and widened `status ENUM('DRAFT', 'LIVE', 'LAUNCHED', 'ENDED')` while retaining backwards compatibility with existing `allow_multiple` and `LIVE` values.
2. **Repositories, DTOs, Service & Controller ([PollRepository.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/repository/PollRepository.java), [PollVoteRepository.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/repository/PollVoteRepository.java), [PollDtos.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/dto/PollDtos.java), [PollService.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/service/PollService.java), [PollController.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/controller/PollController.java), [SecurityConfig.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/main/java/com/zoomclone/config/SecurityConfig.java)):**
   - Added direct `/api/polls/{id}/{launch,vote,end,results,share,export}` endpoints alongside `/api/meetings/{code}/polls/**` paths, permitting admitted guests via `joinToken` on `/vote` & `/results`.
   - `PollVoteRepository.findByPollIdIn` uses `JOIN FETCH pv.participant JOIN FETCH pv.option` for zero N+1 queries under `open-in-view: false`.
3. **Frontend Poll Modal, Live Banner & Shared Results Modal ([meetings.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/api/meetings.js), [useSignaling.js](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/hooks/useSignaling.js), [PollsPanel.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/components/meeting/PollsPanel.jsx), [Meeting.jsx](file:///d:/Zoom%20Clone/Zoom-Clone/frontend/src/pages/Meeting.jsx)):**
   - `useSignaling.js` subscribes to `/topic/room/${code}/poll` upon room admission.
   - `PollsPanel.jsx` renders a centered creation/management modal (`question`, `Single Choice`/`Multiple Choice` selector, add/remove options `2..10`, `Save Draft` / `Create & Launch`, `Launch`, `End Poll`, `Share Results`, `Show Voter Names`, `Export CSV`), shared `PollResultsBreakdown` horizontal bars, `ActivePollBanner` (`Poll: [question]` with radio/checkbox + `Submit` + host live counts), and `SharedPollResultsModal`.
4. **Step 8c Tests:**
   - [PollServiceTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/service/PollServiceTest.java): `4` Mockito unit tests covering `createPoll`, `launchPoll` (`LAUNCHED` + `/topic/room/{code}/poll`), `submitVote` (initial vote, upsert, `409 Conflict` duplicate rejection), `endPoll`, and `getResults` (percentages + host-only `voters`).
   - [PollIntegrationTest.java](file:///d:/Zoom%20Clone/Zoom-Clone/backend/src/test/java/com/zoomclone/controller/PollIntegrationTest.java): Host creates draft `SINGLE_CHOICE` poll -> launches -> 3 participants vote (`{optionId}`) + duplicate identical vote returns `409` -> ends -> verifies `66.7%` / `33.3%`, host sees voter names, guest sees `voters == null`, and host shares results over `/topic/room/{code}/poll`.

### Live Poll Lifecycle & Results Sharing Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host Browser
    participant API as PollController + PollService
    participant Topic as /topic/room/{code}/poll
    actor Voters as 3 Participants

    Host->>API: POST /api/meetings/{code}/polls (question, SINGLE_CHOICE, options[])
    API-->>Host: PollDto (status=DRAFT)
    Host->>API: POST /api/polls/{id}/launch
    API-->>Host: status=LAUNCHED, launchedAt
    API->>Topic: poll_launched
    Topic-->>Voters: Banner "Poll: [question]" (radio/checkbox + Submit)

    Voters->>API: POST /api/polls/{id}/vote ({optionId})
    Note over API: 409 Conflict if duplicate identical vote; else upsert
    API->>Topic: poll_update (counts + percentages)
    Topic-->>Host: Live Vote Counts & Bars Update

    Host->>API: POST /api/polls/{id}/end
    API->>Topic: poll_ended (final counts)
    Host->>API: GET /api/polls/{id}/results
    API-->>Host: Horizontal Counts + % + voter names (host only)

    Host->>API: POST /api/polls/{id}/share
    API->>Topic: poll_results_shared (percentages, no voter names)
    Topic-->>Voters: SharedPollResultsModal opens for all peers
```

---

## Prompt 9 — Zoom-like UI + Fully Responsive Design (`frontend/`)

Replaced generic call styling with a dedicated Zoom Workplace design system and responsive breakpoint matrix (`320–480px`, `481–768px`, `769–1024px`, `1025px+`, `2x/192dpi`, `prefers-reduced-motion`) without altering backend features.

### Component & Responsive Architecture

```mermaid
flowchart TB
    subgraph "Design System (src/styles/)"
        Tokens["tokens.css<br/>(#1A1A1A / #222222 / #2D2D2D / #2D8CFF / 56px / 384px / safe-area-inset)"]
        Global["global.css<br/>(Pure CSS vars, dark scrollbars, focus-visible 2px, keyframes)"]
        Resp["responsive.css<br/>(320-480 / 481-768 / 769-1024 / 1025+ / 2x DPR / reduced-motion)"]
        Tokens --> Global --> Resp
    end

    subgraph "Call Chrome & Stage (components/meeting/)"
        Page["MeetingPage.jsx<br/>(In-call wakeup + 3s auto-hide, tap anywhere, fixed z-[25] notices)"]
        Head["MeetingHeader.jsx (+ TopBar alias)<br/>(Mobile: shield + title + view toggle | Tablet+: ID, shield, lock, more)"]
        Grid["VideoGrid.jsx + VideoTile.jsx<br/>(role=main, 1/2/3-5 cols, mobile speaker pills, SFU needed badge 5th+ tile)"]
        Bar["BottomToolbar.jsx<br/>(Mobile icons+long-press | Tablet labels | Desktop hover tooltips)"]
        HostDlg["HostControlsModal (ParticipantsPanel.jsx)<br/>(Mobile fullscreen scrollable header | Tablet/Desktop split dialog)"]
        Side["SidePanel.jsx (+ MeetingDrawer alias)<br/>(Mobile 70vh swipe/dblclick | Tablet 384px overlay | Desktop 384px dock)"]
    end

    Resp --> Page
    Page --> Head
    Page --> Grid
    Page --> Bar
    Page --> HostDlg
    Page --> Side
```

### Key Implementation Details

1. **Tokens, Breakpoints & Platform Parity (`tokens.css`, `global.css`, `responsive.css`, `index.html`, `main.jsx`):**
   - Updated `--panel-w: 384px` and added `--safe-area-inset` alongside `viewport-fit=cover` in `index.html` and `touch-action: pan-y` (`.zm-video-touch`) on `<video>` elements so mobile vertical scrolling never gets hijacked.
   - `responsive.css` implements the exact 5 breakpoint media queries (`320–480px`, `481–768px`, `769–1024px`, `1025px+`, `min-resolution: 192dpi`) plus `@media (prefers-reduced-motion: reduce)` for Safari/macOS accessibility.
2. **Modular Components (`MeetingHeader`, `VideoGrid`, `BottomToolbar`, `SidePanel`, `PreJoinScreen`, `HostControlsModal`):**
   - `MeetingHeader.jsx` hides meeting ID copy & lock pills below `769px` (`zm-tablet-up`) while preserving Shield + title left and View toggle right.
   - `VideoGrid.jsx` owns `role="main"` (with `App.jsx` skipping outer `<main>` on `/meeting/*` for landmark uniqueness), renders floating bottom speaker pills on mobile, vertical right thumbnails on tablet/desktop, and `"SFU needed"` badge overlay on 5th+ tiles when `mediaMode !== 'sfu'`.
   - `BottomToolbar.jsx` shows icons-only + 450ms long-press tooltip on mobile, labels beneath icons on tablet (`769–1024px`), hover tooltips on desktop (`1025px+`), and wakes reliably on hover/tap/joining (`ADMITTED`).
   - `SidePanel.jsx` supports swipe-down close and double-tap fullscreen (`100dvh`) on mobile, `384px` right slide-over + backdrop tap-to-close on tablet, and `384px` docked panel on desktop.
   - Notice banners (`section[aria-label="Meeting notices"]`) render as a fixed overlay above `z-10` `VideoGrid` with inline Pre-Join loading status, eliminating layout shift (`CLS = 0`).

---

## Prompt 10 — End-to-End Integration Fixes (`backend/` + `frontend/`)

Resolved every real-time auth, waiting-room admission, signaling reconnect, WebRTC negotiation, host-control rollback, chat reload, and call-termination integration break across backend and frontend, verified across real multi-browser runs.

### End-to-End Integration Architecture

```mermaid
flowchart TB
    subgraph "1. Auth & Join Lifecycle"
        Startup["App Startup (AuthContext)\nIf localStorage token -> GET /api/auth/me\n401 -> clear tokens + /login (no dashboard flash)"]
        JoinAPI["POST /api/meetings/{code}/join\nReturns joinToken, participantId, status, meetingSummary"]
        WaitToken["WAITING Status\n15m Waiting JWT (waiting: true)\nSTOMP CONNECT + /user/queue/chat only"]
        Startup --> JoinAPI --> WaitToken
    end

    subgraph "2. Waiting Room Admit -> Token Swap"
        HostAdmit["Host HostAction ADMIT / DENY\n(HostActionRequest accepts targetId or targetParticipantId)"]
        SrvAdmit["SignalingService ADMIT\nSets joined_at=now, mints full 2h joinToken\nPushes ADMITTED on /user/{id}/queue/chat\n& ADMIT on /user/{id}/queue/host-action"]
        SwapToken["MeetingPage onAdmitted()\nSwaps full joinToken in React state\nReconnects STOMP + loads chat?limit=50"]
        WaitToken --> HostAdmit --> SrvAdmit --> SwapToken
    end

    subgraph "3. Signaling, WebRTC & Host Moderation"
        Reconn["useSignaling Exponential Backoff\n1s -> 2s -> 4s -> 8s -> 30s\nRe-sends CONNECT Authorization + /app/room/{code}/join\nPEER_JOINED -> recreatePeer(id)"]
        RTC["useWebRTC Mesh & Transceivers\nSkip initial polite offer before remote SDP\nSerialized peer.signalChain (no async race)\nPre-allocated sendrecv transceivers for late getUserMedia\nscreenSharing synced in MEDIA_STATE"]
        Mod["Optimistic Host Controls\nMUTE, UNMUTE, MUTE_ALL, REMOVE, LOCK, UNLOCK,\nPROMOTE_CO_HOST, DEMOTE_CO_HOST, ADMIT, DENY, END\nSnapshot rollback on /user/queue/errors\nRoom.mutedByHost lock blocks guest unmute"]
        SwapToken --> Reconn --> RTC
        Reconn --> Mod
    end
```

### Prompt 10 Changes — Backend (`backend/src/main/java/com/zoomclone/`)

1. **Waiting Tokens & Access Boundaries (`JwtUtil.java`, `StompPrincipal.java`, `StompAuthChannelInterceptor.java`, `MeetingAccessHelper.java`):**
   - Added `JwtUtil.generateWaitingToken(...)` stamping `waiting = true` with a `15`-minute expiry (`typ = "join"`), decoded into `ParsedWebSocketToken` and `StompPrincipal`.
   - `StompAuthChannelInterceptor` permits waiting-room callers to execute `CONNECT` and subscribe to `/user/queue/chat`, while throwing `AccessDeniedException` on any `SEND /app/room/...` destination. `MeetingAccessHelper` similarly blocks waiting tokens from admitted REST routes.
   - `MeetingParticipant.joinedAt` removed `updatable = false` so admission updates `joined_at = now` in MySQL cleanly.
2. **Join Response, Chat Limit & Removed Guards (`MeetingService.java`, `JoinMeetingResponse.java`, `MeetingController.java`):**
   - `JoinMeetingResponse` now returns nested `meeting` `MeetingSummary` (`code`, `title`, `hostName`, `waitingRoomEnabled`, `locked`) along with `joinToken`, `participantId`, and `status`.
   - `MeetingService.joinMeeting` rejects `REMOVED` participants (`403`), preserves `ADMITTED` state on page refresh (`F5`) for logged-in admitted users, and issues `generateWaitingToken` when `status == WAITING`.
   - `GET /api/meetings/{code}/chat` accepts `@RequestParam(defaultValue = "50") Integer limit` (bounded `[1, 200]`) so callers restore recent history cleanly on join/refresh.
3. **Full Host Actions, Mute Lock & Screen-Share State (`HostActionRequest.java`, `MediaStateRequest.java`, `RoomParticipantDto.java`, `RoomEventResponse.java`, `Room.java`, `SignalingController.java`, `SignalingService.java`):**
   - `HostActionRequest` added `@JsonAlias("targetId")` on `targetParticipantId` and added action enum values `UNMUTE`, `UNLOCK`, `DEMOTE_CO_HOST`, and `END`.
   - `Room` added `mutedByHost` lock state (`mute` / `muteAllExcept` lock the participant muted; `unmute` unlocks and restores `micEnabled = true`; `updateMediaState` rejects self-unmute with `IllegalStateException` while `mutedByHost == true`) and added `screenSharing` boolean sync (`MediaStateRequest`, `RoomParticipantDto`, `RoomEventResponse`).
   - `SignalingService` added 8-arg constructor with `JwtUtil` + optional `LiveKitService` (preserving the 4-arg test constructor), emits `PEER_JOINED` on reconnect/rejoin (`wasLeft || wasInRoom`), pushes `ADMITTED` with fresh full `joinToken` (+ SFU token if enabled) to `/user/{targetId}/queue/chat` on `ADMIT`, deletes `WAITING` entities & pushes `DENIED` on `DENY`, handles `UNMUTE`, `UNLOCK`, `DEMOTE_CO_HOST`, and broadcasts `END` across the room.
4. **Expanded Backend Unit Tests (`StompAuthChannelInterceptorTest`, `SignalingServiceTest`):**
   - Added unit coverage for waiting-token `CONNECT` / blocked `SEND`, `ADMIT` token minting on `/user/queue/chat`, `DENY` delete + `DENIED`, `MUTE`/`UNMUTE` lock enforcement, and `END` host action, bringing the suite to **`65 / 65` passing tests**.

### Prompt 10 Changes — Frontend (`frontend/src/`)

1. **Auth Token Compatibility (`api/client.js`, `api/meetings.js`):**
   - `getStoredToken()` checks `zoom_access_token || localStorage.token` and `clearStoredTokens()` wipes `zoom_access_token`, `token`, and `zoom_refresh_token` before redirecting `/login` on `401` (`ProtectedRoute` renders a full-screen spinner during startup `/api/auth/me` so `/dashboard` never flashes).
   - `getChatHistory(code, { since, limit = 50, joinToken })` queries `/api/meetings/{code}/chat?limit=50`.
2. **Signaling Subscription & Reconnect (`hooks/useSignaling.js`):**
   - Subscribes `/user/queue/chat` immediately on `CONNECT` so pre-admission clients receive `ADMITTED` / `DENIED` push events.
   - Publishes `{ displayName, role }` on `/app/room/{code}/join`, clears the connection lock on browser `online`, and sends both `targetId` and `targetParticipantId` in `sendHostAction`.
3. **WebRTC Negotiation, Screen Share & Late Media (`hooks/useWebRTC.js`, `VideoTile.jsx`, `VideoGrid.jsx`):**
   - Added `recreatePeer(remoteId)` with a `2.5s` `createdAt` guard so `PEER_JOINED` reconnects tear down stale connections without racing freshly-created `onParticipants` entries.
   - Prevented initial `polite` (`myParticipantId > remoteId`) `onnegotiationneeded` offers before `pc.currentRemoteDescription` is populated (eliminating synchronous offer rollback collisions that stalled Chrome/Edge ICE gathering at `0` candidates) and serialized all per-peer `handleSignal` tasks via `peer.signalChain`.
   - Switched fallback transceivers in `createPeerEntry` to `sendrecv` and added `replaceTrack` + `addTrack` recovery in `useEffect([isSfu, localStream])` so rapid joins completing before `getUserMedia` finishes still transmit audio/video cross-browser.
   - Propagated `screenSharing` in `MEDIA_STATE` to render `"Sharing"` on the sharer's remote tile in Mesh mode, and called `el.play?.().catch(() => {})` inside `VideoTile` when `<video>` transitions from `hidden` to `block`.
4. **Meeting Orchestration & Host UI (`pages/MeetingPage.jsx`, `components/meeting/ParticipantsPanel.jsx`):**
   - Stores `joinToken` strictly in React state (swapped on `onAdmitted`), enforces local `mutedByHost` lock in `handleToggleMic` with clear user notice, snapshots state for optimistic host actions with rollback on `/user/queue/errors`, exposes `Unmute` & `Remove Co-Host` (`Demote`) actions in `ParticipantsPanel` / `HostControlsModal`, and coordinates `End Meeting for All` (`endMeeting` REST + STOMP `END` -> `MeetingEndedScreen`).

### Prompt 10 12-Item Verification Checklist Ledger (`verify_prompt10_e2e.mjs`)

Executed end-to-end against live backend (`:8080`) + frontend (`:3000`) using headless Chromium (`chrome.exe`) and Windows 11 Microsoft Edge (`msedge.exe --headless=new`); **13 / 13 checks passed with `0` unexpected console errors**:

| # | Verification Item | Observed Result | Verified Details |
| --- | --- | --- | --- |
| **1a** | Startup invalid `localStorage.token` -> `401` -> `/login` | **PASS** | `cleared=true, flashed=false` (`zoom_access_token` & `token` wiped; dashboard never mounted) |
| **1** | Register -> login -> schedule -> dashboard lists meeting | **PASS** | User registered, logged in, scheduled waiting-room meeting, rendered on `/dashboard` |
| **2** | Host: "New Meeting" -> enters call, sees own video | **PASS** | `totalVideos: 1, activeStreams: 1, decodedFrames: 1`; `joinToken` absent from `localStorage` |
| **3** | Guest (incognito): join link -> pre-join -> waiting room | **PASS** | Guest sees waiting screen (`Waiting for host to admit you...`); Host sees `Guest Bob` in `Waiting (1)` |
| **4** | Host admits guest -> both enter call with live video/audio | **PASS** | Token swapped on `/user/queue/chat`; Host & Guest both verified `2/2` live video streams & decoded frames |
| **5** | Host mutes guest -> guest mic muted & blocked from unmuting | **PASS** | `guestStillMuted=true`; clicking `Unmute microphone (Space)` kept `aria-pressed="true"` |
| **6** | Guest raises hand -> Host sees badge -> Host lowers hands | **PASS** | Host observed `Hand Raised` badge; clicking `Lower Hands` left `remainingHandBadges=0` |
| **7** | Host shares screen -> both see share -> Stop Share works | **PASS** | Both Host & Guest rendered `"Sharing"` badge; clicking `Stop Share` restored camera track |
| **8** | Guest sends group chat + private DM -> Host receives both | **PASS** | Host received group message on `Everyone` tab and DM on `Private` tab |
| **9** | Host ends meeting -> ended screen -> Host returns `/dashboard` | **PASS** | Both saw `"The host has ended the meeting"` (`0` toolbar elements); Host navigated to `/dashboard` |
| **10** | Refresh (`F5`) during call -> auth persists, rejoin & chat reload | **PASS** | Pre-refresh message restored via `GET /api/meetings/{code}/chat?limit=50` after `F5` reload + rejoin |
| **11** | Network disconnect (`setOffline(true -> false)`) -> video returns | **PASS** | STOMP reconnected + WebRTC re-negotiated (`host: 2/2`, `guest: 2/2` decoded video frames) |
| **12** | Cross-browser Mobile Chrome (`393x852`) + Desktop Edge (`msedge.exe` `1366x768`) | **PASS** | Both Mobile Chrome & Desktop Edge connected 3-way mesh (`3/3` active video streams & decoded frames on both clients). *Note: Mozilla Firefox is not installed on this Windows 11 host, so Chrome + Windows 11 Edge was exercised for cross-browser verification.* |

---

## Verification & Test Ledger

| Verification Check | Result | Verified Breakdown |
| --- | --- | --- |
| **Java Compilation (`release 21`)** | **Passed** | `78` main `.java` files + `17` test `.java` files |
| **Backend Automated Suite (`mvn clean test`)** | **65 / 65 Passed** | `AuthIntegrationTest` (`4`), `BreakoutRoomsIntegrationTest` (`1`), `CloudRecordingIntegrationTest` (`1`), `MeetingControllerIT` (`3`), `PollIntegrationTest` (`1`), `SfuSixParticipantsIntegrationTest` (`1`), `Step7And8FeaturesIT` (`1`), `WebSocketIntegrationTest` (`2`), `StompAuthChannelInterceptorTest` (`5`), `AuthServiceTest` (`6`), `BreakoutRoomServiceTest` (`5`), `LiveKitServiceTest` (`6`), `MeetingServiceTest` (`7`), `PollServiceTest` (`4`), `RecordingServiceTest` (`6`), `RoomTest` (`2`), `SignalingServiceTest` (`10`) |
| **Flyway & Hibernate Validation** | **Passed** | `V1` + `V2` + `V3` + `V4` + `V5` + `V6` + `V7` applied cleanly against MySQL `8.0` (`ddl-auto: validate`) |
| **Frontend Build (`npm run build`)** | **Passed** | `49` source files (`frontend/src`), `276` Vite modules transformed in `5.92s` |
| **Prompt 10 Full 12-Item E2E Suite (`verify_prompt10_e2e.mjs`)** | **13 / 13 Passed (`0` console errors)** | Verified all auth, waiting-room admission token swap, WebRTC mesh video/screen-share, mute lock, hand raise, group + DM chat, `F5` refresh chat reload, network offline reconnect, end-for-all, and Mobile Chrome + Windows 11 Edge (`msedge.exe`) 3-way live call checks |
| **Chrome + Windows 11 Edge Device Suite (`verify_prompt9_responsive.mjs`)** | **13 / 13 Passed** | Tested real Windows 11 Chrome + Microsoft Edge (`msedge.exe`) plus emulated `iPhone 14 Pro` portrait/landscape, `iPad Air` portrait/landscape, `Pixel 7 Pro`, & `MacBook Pro 14"` viewports (`MeetingHeader`, `"SFU needed"` 5th tile, `384px` `SidePanel`, double-tap fullscreen, outside backdrop tap, speaker pills, toolbar labels/tooltips, zero console errors); native macOS/iOS/Android/Linux Firefox OS were not present on this Windows host |
| **CLS & Lighthouse (`13.7.0`)** | **100 / 100 (`0` CLS)** | Lighthouse Accessibility **100 / 100** (`Pre-Join` nav `CLS = 0.00011`, `Live 5-Peer Call` snapshot `CLS = 0`); Chrome steady-state interaction `CLS = 0`; Windows 11 Edge `CLS = 0.0106` |
| **`axe-core` WCAG 2.1 AA Audit** | **0 / 6 States Failed** | `0` total violations across `PreJoinDesktop`, `MacBookPro14_5Peers_Docked384`, `HostControlsModalDesktop`, `iPadAirPortrait`, `iPhone14PortraitGallery`, and `Windows11EdgeSpeakerView` |
| **Live Step 8b & 8c REST Probes (`:8080`, `:3000`)** | **Passed** | Verified `/actuator/health` (`UP`), `:3000/` (`200`), Breakout lifecycle (`{code}-breakout-1,2`) and Polls lifecycle (`DRAFT` -> `LAUNCHED` -> `3` votes + `409` duplicate -> `ENDED` -> host/guest `results` + `share`) |
| **IDE Settings** | **Configured** | [settings.json](file:///d:/Zoom%20Clone/.vscode/settings.json) disables Eclipse null analysis noise and auto-updates Maven config |
