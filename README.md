# Zoom Clone — Complete Pin-to-Pin Implementation, Theory & Diagram Guide

**Stack:** Java `21`, Spring Boot `3.3.5`, MySQL `8.0`, Flyway (`V1`–`V4`), JWT (`jjwt` `0.12.6`), LiveKit (`io.livekit:livekit-server` `0.17.1` & `livekit-client` `^2.26.3`), Maven, BCrypt, Spring Security (`STATELESS`), Spring WebSocket (STOMP + SockJS), Springdoc OpenAPI (`2.6.0`), Lombok, React `18.3.1`, Vite `6.0.3`, React Router DOM `6.28.0`, Axios `1.7.9`, Tailwind CSS `3.4.17`, `@stomp/stompjs` `7.0.0`, `sockjs-client` `1.6.1`.

**Codebase Footprint:** `74` main Java classes, `11` Java test suites (`44` tests), `4` Flyway migrations, `35` frontend source files (`src/`).

---

## High-Level System Architecture

### Architectural Theory

The platform enforces a clean separation across **control-plane REST APIs**, **stateful STOMP signaling**, and a **hybrid WebRTC Mesh / LiveKit SFU media plane**:

1. **Strict Controller-Service-Repository Boundaries:**
   - **Controllers** bind HTTP/STOMP inputs, enforce Jakarta Bean Validation (`@Valid`), extract security context (`SecurityUtils`, `MeetingAccessHelper`, `StompPrincipal`), and delegate immediately.
   - **Services** own business invariants and DTO mapping inside `@Transactional` boundaries (`spring.jpa.open-in-view: false` closes DB sessions before JSON serialization, preventing lazy-loading errors and connection pool starvation).
   - **Repositories** (`11` Spring Data JPA interfaces over `11` MySQL tables) execute targeted JPQL/native queries validated at startup by Hibernate `ddl-auto: validate` against Flyway migrations `V1`–`V4`.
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
        RecC["RecordingController (/api/meetings/*/recording/*, /api/recordings/*)"]
        BrkC["BreakoutController (/api/meetings/*/breakout-rooms/*)"]
        PollC["PollController (/api/meetings/*/polls/*)"]
        SigC["SignalingController (/app/room/*)"]
        Ops["HealthController, LiveKitHealthIndicator & OpenApiConfig"]
    end

    subgraph ServiceTier ["5. Transactional Service & Room Registry Tier"]
        AuthS["AuthService"]
        MeetS["MeetingService + MeetingAccessHelper"]
        RecS["RecordingService (EgressServiceClient + Local Stream/Upload)"]
        BrkS["BreakoutService"]
        PollS["PollService (Aggregation + CSV)"]
        SigS["SignalingService + ConcurrentHashMap Room Registry"]
        LKS["LiveKitService (RoomServiceClient + AccessToken)"]
    end

    subgraph DataTier ["6. Persistence Tier"]
        Repos["11 JPA Repositories"]
        MySQL[("MySQL 8.0 + Flyway V1, V2, V3 & V4")]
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
    HttpGate --> BrkC
    HttpGate --> PollC
    HttpGate --> Ops
    WsGate --> SigC

    AuthC --> AuthS
    MeetC --> MeetS
    MeetC --> LKS
    RecC --> RecS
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

## Verification & Test Ledger

| Verification Check | Result | Verified Breakdown |
| --- | --- | --- |
| **Java Compilation (`release 21`)** | **Passed** | `74` main `.java` files + `11` test `.java` files |
| **Backend Automated Suite (`mvn clean test`)** | **44 / 44 Passed** | `AuthIntegrationTest` (`4`), `MeetingControllerIT` (`3`), `SfuSixParticipantsIntegrationTest` (`1`), `Step7And8FeaturesIT` (`1`), `WebSocketIntegrationTest` (`2`), `StompAuthChannelInterceptorTest` (`4`), `AuthServiceTest` (`6`), `LiveKitServiceTest` (`6`), `MeetingServiceTest` (`7`), `RoomTest` (`2`), `SignalingServiceTest` (`8`) |
| **Flyway & Hibernate Validation** | **Passed** | `V1` + `V2` + `V3` + `V4` applied against MySQL `8.0` (`ddl-auto: validate`) |
| **Frontend Build (`npm run build`)** | **Passed** | `35` source files (`frontend/src`), `208` Vite modules transformed in `5.15s` |
| **3-Browser E2E & `axe-core` Audit** | **17 / 17 Passed, 0 Axe Violations** | Multi-browser WebRTC, chat, reactions, dark mode, mobile bottom sheet, host controls, polls, recording + Dashboard Play/Download, breakouts, WCAG audit |
| **Live `/login -> /dashboard` Verification** | **Passed (`200 OK`)** | Verified live against `:3000` + `:8080` (`URL_AFTER_LOGIN` & `URL_AFTER_RELOAD` `/dashboard`, `Your Meetings` + `Recordings` visible, `0` page errors) |
| **IDE Settings** | **Configured** | [settings.json](file:///d:/Zoom%20Clone/.vscode/settings.json) disables Eclipse null analysis noise and auto-updates Maven config |
