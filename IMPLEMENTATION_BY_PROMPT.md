# Zoom Clone Backend — Complete Point-by-Point, Theoretical & Mermaid Guide

**Stack:** Java 21, Spring Boot 3.3.5, MySQL 8, Flyway, JWT (`jjwt` 0.12.6), Maven, BCrypt, Spring Security, Spring WebSocket (STOMP + SockJS), Springdoc OpenAPI (Swagger UI 2.6.0), Lombok.

---

## High-Level System Architecture

The backend splits responsibilities into **stateless REST APIs** (authentication and meeting lifecycle management) and **stateful STOMP WebSocket messaging** (live room presence, WebRTC signaling, chat, and host moderation).

- **Controller layer** maps HTTP/STOMP payloads and delegates immediately.
- **Service layer** owns all business rules inside `@Transactional` boundaries and converts JPA entities into DTOs before returning.
- **Security gates** (`JwtAuthFilter` for HTTP, `StompAuthChannelInterceptor` for WebSocket) strictly isolate `access` tokens from `join` tokens.
- **Data layer** combines Flyway schema migrations (`V1`, `V2`), Spring Data JPA repositories, and Hibernate `ddl-auto: validate`.

```mermaid
flowchart TB
    subgraph ClientTier ["1. Client Tier"]
        Browser["Browser / WebRTC Client"]
    end

    subgraph SecurityTier ["2. Security & Transport Gates"]
        HttpFilter["JwtAuthFilter (HTTP Bearer, accepts typ=access only)"]
        WsFilter["StompAuthChannelInterceptor (/ws CONNECT & SEND guard)"]
    end

    subgraph ControllerTier ["3. Controller & Docs Tier"]
        Health["HealthController (/api/health)"]
        Swagger["OpenApiConfig (/swagger-ui.html)"]
        AuthC["AuthController (/api/auth/*)"]
        MeetC["MeetingController (/api/meetings/*)"]
        SigC["SignalingController (/app/room/*)"]
    end

    subgraph ServiceTier ["4. Service & In-Memory Domain Tier"]
        AuthS["AuthService"]
        MeetS["MeetingService"]
        SigS["SignalingService"]
        Rooms["ConcurrentHashMap Room Registry"]
    end

    subgraph DataTier ["5. Persistence Tier"]
        Repos["User, Meeting, Participant, Chat Repositories"]
        MySQL[("MySQL 8 + Flyway V1 & V2")]
    end

    Browser -->|"HTTP REST"| HttpFilter
    Browser -->|"SockJS / STOMP"| WsFilter
    HttpFilter --> Health
    HttpFilter --> Swagger
    HttpFilter --> AuthC
    HttpFilter --> MeetC
    WsFilter --> SigC
    AuthC --> AuthS
    MeetC --> MeetS
    SigC --> SigS
    SigS --> Rooms
    AuthS --> Repos
    MeetS --> Repos
    SigS --> Repos
    Repos --> MySQL
```

---

## Prompt 1 — Steps 1 & 2: Project Skeleton, Database Schema & JWT Auth

### Step 1: Skeleton and Database — Theory & Every Point Implemented

#### Theoretical Deep Dive
1. **Containerized Infrastructure (`docker-compose.yml`)**: Pins MySQL 8 in Docker with persistent volume storage (`mysql_data`) and a healthcheck (`mysqladmin ping`) so local and CI environments share identical database behavior.
2. **Twelve-Factor Config (`application.yml` vs `application-dev.yml`)**: Production secrets are never hardcoded; `application.yml` reads environment variables, while `application-dev.yml` activates local dev defaults only when the `dev` profile is active.
3. **Schema-First Database Safety (Flyway + `ddl-auto: validate` + `open-in-view: false`)**: Flyway owns all DDL (`V1`, `V2`). Hibernate validates entities against MySQL at boot and closes DB sessions immediately after `@Transactional` service calls finish, preventing lazy-loading leaks during HTTP JSON serialization.
4. **Relational Modeling & Indexing**: Uses DB `ENUM`s for strict state values, nullable user foreign keys (`user_id`, `sender_id`) so guests can join and chat without user accounts, `ON DELETE CASCADE` / `ON DELETE SET NULL` referential integrity, and targeted B-Tree indexes for lookup hotspots.
5. **Multi-Stage Docker Build**: Compiles inside `maven:3.9.9-eclipse-temurin-21` and copies only `app.jar` into `eclipse-temurin:21-jre-alpine`, keeping build tools and source out of the production runtime image.

#### Point-by-Point Implementation Details (Step 1)
1. **`Zoom-Clone/docker-compose.yml`**:
   - Service `mysql` using image `mysql:8.0`, container `zoomclone-mysql`, port `3306:3306`.
   - Environment: `MYSQL_DATABASE=zoomclone`, `MYSQL_USER=zoom`, `MYSQL_PASSWORD=zoompass`, `MYSQL_ROOT_PASSWORD=rootpass`.
   - Named volume `mysql_data:/var/lib/mysql` and healthcheck `mysqladmin ping -h localhost -u zoom -pzoompass` (`interval: 5s`, `timeout: 5s`, `retries: 10`, `start_period: 10s`).
2. **`Zoom-Clone/backend/pom.xml`**:
   - Parent: `org.springframework.boot:spring-boot-starter-parent:3.3.5`.
   - Properties: `<java.version>21</java.version>`, `<jjwt.version>0.12.6</jjwt.version>`.
   - Starters/Libraries: `spring-boot-starter-web`, `spring-boot-starter-data-jpa`, `spring-boot-starter-validation`, `spring-boot-starter-security`, `spring-boot-starter-websocket`, `spring-boot-starter-actuator`, `springdoc-openapi-starter-webmvc-ui` (`2.6.0`), `flyway-core`, `flyway-mysql`, `mysql-connector-j` (runtime), `jjwt-api`/`jjwt-impl`/`jjwt-jackson` (`0.12.6`), `lombok` (optional), `spring-boot-starter-test` (test), `spring-security-test` (test).
   - Plugins: `maven-compiler-plugin` (Lombok `annotationProcessorPaths`), `maven-surefire-plugin` (includes `*IT.java` + JDK 21 agent flags), `spring-boot-maven-plugin` (`-Dspring.profiles.default=dev` for `mvn spring-boot:run`, excludes Lombok).
   - **`Zoom-Clone/database/schema.sql`**: Standalone MySQL schema script creating the `Zoom` database and all 5 tables (`V1` + `V2` combined) for direct execution in MySQL Workbench / CLI.
3. **`application.yml`**:
   - `server.port: ${PORT:8080}`.
   - `spring.datasource`: `${DB_URL}`, `${DB_USERNAME}`, `${DB_PASSWORD}`, `com.mysql.cj.jdbc.Driver`.
   - `spring.jpa`: `hibernate.ddl-auto: validate`, `open-in-view: false`, `dialect: org.hibernate.dialect.MySQLDialect`.
   - `spring.flyway`: `enabled: true`, `locations: classpath:db/migration`.
   - `management.endpoints.web.exposure.include: health,info`, `show-details: when_authorized`.
   - `app.jwt.secret: ${JWT_SECRET}`, `app.jwt.expiration-ms: ${JWT_EXPIRATION_MS:86400000}`, `app.cors.allowed-origins: ${FRONTEND_URL:http://localhost:3000}`.
4. **`application-dev.yml`**:
   - Datasource: `jdbc:mysql://localhost:3306/zoomclone?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC`, `zoom` / `zoompass`.
   - JWT secret: `dev-super-secret-jwt-key-that-is-at-least-32-characters-long` (62 characters >= 32 bytes), `expiration-ms: 86400000`, `allowed-origins: http://localhost:3000`.
5. **`db/migration/V1__init_schema.sql`**:
   - `users`: `id`, `name`, `email` (`uk_users_email`), `password_hash`, `avatar_url`, `created_at`, `updated_at`.
   - `meetings`: `id`, `meeting_code` (`uk_meetings_code`, `idx_meetings_meeting_code`), `title`, `host_id` (`fk_meetings_host ON DELETE CASCADE`, `idx_meetings_host_id`), `status` (`ENUM('SCHEDULED','ACTIVE','ENDED')`), `passcode`, `waiting_room_enabled`, `scheduled_at`, `started_at`, `ended_at`, `created_at`, `updated_at`.
   - `meeting_participants`: `id`, `meeting_id` (`fk_mp_meeting ON DELETE CASCADE`), `user_id` (`fk_mp_user ON DELETE SET NULL`), `display_name`, `role` (`ENUM('HOST','CO_HOST','PARTICIPANT')`), `status` (`ENUM('WAITING','JOINED','LEFT','REMOVED')` — updated in V2), `joined_at`, `left_at`, index `idx_mp_meeting_status (meeting_id, status)`.
   - `chat_messages`: `id`, `meeting_id` (`fk_chat_meeting ON DELETE CASCADE`), `sender_id` (`fk_chat_sender ON DELETE SET NULL`), `sender_name`, `content TEXT`, `sent_at`, index `idx_chat_meeting_sent_at (meeting_id, sent_at)`.
   - `recordings`: `id`, `meeting_id` (`fk_rec_meeting ON DELETE CASCADE`), `recorded_by` (`fk_rec_user ON DELETE SET NULL`), `file_url`, `duration_seconds`, `file_size_bytes`, `status` (`ENUM('RECORDING','PROCESSING','READY','FAILED')`), `started_at`, `ended_at`, index `idx_rec_meeting_status (meeting_id, status)`.
6. **JPA Entities (`com.zoomclone.entity`)**:
   - `User.java`, `Meeting.java`, `MeetingParticipant.java`, `ChatMessage.java` — matching every migration column with `@PrePersist` / `@PreUpdate` timestamp hooks.
7. **`HealthController.java` & `ZoomCloneApplication.java`**:
   - `GET /api/health` returns `200 OK` with `{"status": "UP"}`.
8. **`Zoom-Clone/backend/Dockerfile`**:
   - Stage 1: `maven:3.9.9-eclipse-temurin-21` runs `mvn dependency:go-offline -B` and `mvn clean package -DskipTests -B`.
   - Stage 2: `eclipse-temurin:21-jre-alpine` runs `java -Dserver.port=${PORT} -jar app.jar` with `ENV PORT=8080`, `EXPOSE 8080`.

#### Database Schema (ER Diagram — V1 + V2)

```mermaid
erDiagram
    USERS ||--o{ MEETINGS : hosts
    USERS ||--o{ MEETING_PARTICIPANTS : joins
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ RECORDINGS : records
    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ CHAT_MESSAGES : logs
    MEETINGS ||--o{ RECORDINGS : stores

    USERS {
        bigint id PK
        varchar name
        varchar email UK
        varchar password_hash
        varchar avatar_url
        timestamp created_at
        timestamp updated_at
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
        varchar sender_name
        text content
        timestamp sent_at
    }

    RECORDINGS {
        bigint id PK
        bigint meeting_id FK
        bigint recorded_by FK
        varchar file_url
        int duration_seconds
        bigint file_size_bytes
        enum status
        timestamp started_at
        timestamp ended_at
    }
```

---

### Step 2: Stateless JWT Auth & Security — Theory & Every Point Implemented

#### Theoretical Deep Dive
1. **Stateless Sessions & CORS (`SecurityConfig`)**: `SessionCreationPolicy.STATELESS` removes server session state so API servers scale horizontally. CSRF is disabled (safe with `Authorization: Bearer` tokens instead of ambient cookies), and CORS restricts browser origins exclusively to `FRONTEND_URL`.
2. **BCrypt & Anti-Enumeration (`AuthService`)**: Passwords are salted and hashed via `BCryptPasswordEncoder` and never returned in DTOs. Login normalizes emails and throws the exact same `401 Unauthorized` (`"Invalid email or password"`) for both unknown emails and wrong passwords so attackers cannot enumerate registered users.
3. **HS256 Key Length & Filter Chain (`JwtUtil`, `JwtAuthFilter`)**: HMAC-SHA256 requires at least 256 bits (`32` UTF-8 bytes) of key material. `JwtAuthFilter` parses the Bearer token once per request, sets `Long userId` as the `Authentication` principal, and clears context on invalid tokens so Spring Security returns `401`.
4. **Uniform Error Contract (`GlobalExceptionHandler`)**: Translates validation failures and `ResponseStatusException` into structured JSON instead of Spring's default error pages.

#### Point-by-Point Implementation Details (Step 2)
1. **`JwtUtil.java` (`com.zoomclone.security`)**:
   - Validates `secret.getBytes(UTF_8).length >= 32` in constructor (`IllegalArgumentException` if shorter).
   - Signs tokens with `Keys.hmacShaKeyFor(...)` and `Jwts.SIG.HS256`; parses claims via `Jwts.parser().verifyWith(signingKey).build().parseSignedClaims(token)`.
2. **`JwtAuthFilter.java` (`com.zoomclone.security`)**:
   - Reads `Authorization: Bearer <token>`, extracts `Long userId` via `jwtUtil.extractUserId(token)`, sets `UsernamePasswordAuthenticationToken(userId, null, Collections.emptyList())` into `SecurityContextHolder`, and clears context on `JwtException | IllegalArgumentException`.
3. **`SecurityConfig.java` (`com.zoomclone.config`)**:
   - Stateless sessions, CSRF disabled, CORS allowing `app.cors.allowed-origins` (`GET, POST, PUT, PATCH, DELETE, OPTIONS`, `allowCredentials = true`, `maxAge = 3600`), `BCryptPasswordEncoder` bean, `HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)`.
   - Public routes: `/api/auth/**` (except `GET /api/auth/me` which is authenticated), `/api/health`, `/actuator/health/**`, `/ws/**`, `/swagger-ui.html`, `/swagger-ui/**`, `/v3/api-docs/**`, `GET /api/meetings/*` (except `GET /api/meetings/mine`), `POST /api/meetings/*/join`. All other endpoints require authentication.
   - `OpenApiConfig.java`: configures Swagger UI (`bearerAuth` HTTP Bearer JWT scheme) and hides `Authentication` wrapper parameters from endpoint docs.
4. **Auth DTOs (`com.zoomclone.dto`)**:
   - `RegisterRequest`: `name` (`@NotBlank`, max 100), `email` (`@NotBlank`, `@Email`, max 255), `password` (`@NotBlank`, min 8, max 100).
   - `LoginRequest`: `email` (`@NotBlank`, `@Email`), `password` (`@NotBlank`).
   - `UserResponse`: `id`, `name`, `email`, `avatarUrl`, `createdAt` (never exposes `passwordHash`).
   - `AuthResponse`: `token`, `type` (`"Bearer"`), `expiresIn` (seconds), `user` (`UserResponse`).
5. **`UserRepository.java`, `AuthService.java`, `AuthController.java`**:
   - `POST /api/auth/register` -> normalizes email, checks `existsByEmail` (`409 Conflict` if duplicate), BCrypt hashes password, saves `User`, returns `201 Created` with `AuthResponse`.
   - `POST /api/auth/login` -> checks email and BCrypt match; returns `200 OK` with `AuthResponse`, or `401 Unauthorized` (`"Invalid email or password"`) on either unknown email or wrong password.
   - `GET /api/auth/me` -> extracts `userId` via `SecurityUtils.extractUserId(authentication)` and returns `200 OK` `UserResponse` (`401` if unauthenticated).
6. **`GlobalExceptionHandler.java` (`com.zoomclone.exception`)**:
   - Handles `MethodArgumentNotValidException` (`400` + `errors` field-to-message map), `ResponseStatusException` (preserves status + message), `HttpMessageNotReadableException` (`400`), and `MethodArgumentTypeMismatchException` (`400`).
7. **Step 2 Tests**:
   - `AuthServiceTest.java` (6 Mockito unit tests): `register_duplicateEmail_throwsConflict`, `register_hashesPasswordAndReturnsToken`, `login_wrongPassword_throwsUnauthorizedWithGenericMessage`, `login_correctCredentials_returnsAuthResponse`, `jwtUtil_rejectsShortSecret`, `jwtUtil_separatesAccessAndJoinTokens`.
   - `AuthIntegrationTest.java` (4 `@SpringBootTest` + `MockMvc` tests on `dev` profile): `register_login_and_me_flow`, `me_withoutToken_returnsUnauthorized`, `login_wrongPassword_returnsUnauthorized`, `register_invalidInput_returnsBadRequestWithFieldDetails`.

#### Authentication Request Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Filter as JwtAuthFilter
    participant AuthC as AuthController
    participant AuthS as AuthService
    participant Repo as UserRepository
    participant JWT as JwtUtil

    Note over User,JWT: 1. User Registration
    User->>AuthC: POST /api/auth/register (name, email, password)
    AuthC->>AuthS: register(request)
    AuthS->>Repo: existsByEmail(lowercaseEmail)
    alt Email already exists
        AuthS-->>User: 409 Conflict (Email is already registered)
    else New email
        AuthS->>Repo: save(User with BCrypt passwordHash)
        AuthS->>JWT: generateToken(user, typ=access)
        AuthS-->>User: 201 Created (AuthResponse without hash)
    end

    Note over User,JWT: 2. User Login (Anti-Enumeration)
    User->>AuthC: POST /api/auth/login (email, password)
    AuthC->>AuthS: login(request)
    AuthS->>Repo: findByEmail(lowercaseEmail)
    alt Email missing OR BCrypt mismatch
        AuthS-->>User: 401 Unauthorized (Invalid email or password)
    else Credentials valid
        AuthS->>JWT: generateToken(user, typ=access)
        AuthS-->>User: 200 OK (AuthResponse)
    end

    Note over User,JWT: 3. Protected Profile Request
    User->>Filter: GET /api/auth/me (Authorization Bearer token)
    Filter->>JWT: extractUserId(token) verifies typ=access
    alt Valid access JWT
        Filter->>AuthC: Set principal = Long userId
        AuthC-->>User: 200 OK (UserResponse)
    else Missing, expired, or non-access token
        Filter-->>User: 401 Unauthorized
    end
```

---

## Prompt 2 — Step 3: Meetings REST API

### Theoretical Deep Dive
1. **Non-Destructive Migration (`V2__meetings_step3_fields.sql`)**: Appends `locked` and `duration_minutes`, widens `passcode` to `VARCHAR(255)` for 60-char BCrypt hashes, and migrates `JOINED` -> `ADMITTED` without mutating `V1` checksums.
2. **Random Meeting Codes (`123-456-7890`)**: Uses `SecureRandom` with collision retry (`existsByMeetingCode`, up to 20 attempts) so active rooms cannot be guessed sequentially.
3. **Token Isolation (`typ: access` vs `typ: join`)**: Login tokens carry `typ=access` (`sub=userId`), while 2-hour join tokens carry `typ=join` (`sub=participantId`, `meetingCode`, `role`). `JwtUtil.extractUserId` enforces `parseAccessClaims`, preventing join tokens from calling HTTP endpoints.
4. **Security Rule Ordering**: `GET /api/meetings/mine` is matched as `.authenticated()` before `GET /api/meetings/*` (`.permitAll()`) so `/mine` is never treated as a public `{code}`.
5. **Duplicate-Free Pagination (`MeetingRepository.findAllForUser`)**: Uses an `EXISTS` subquery + explicit `countQuery` ordered newest-first (`createdAt DESC, id DESC`), avoiding duplicate `Meeting` rows from join multiplication.
6. **Tri-State `PATCH` Passcode Semantics**: `UpdateMeetingRequest.setPasscode` flags `passcodeProvided = true`, distinguishing an omitted field (preserve hash) from `null`, `""`, or `clearPasscode: true` (clear passcode) vs a new passcode (BCrypt-hash & save).

### Point-by-Point Implementation Details (Step 3)
1. **Schema & Entities**:
   - `V2__meetings_step3_fields.sql`: alters `meetings` (`passcode VARCHAR(255)`, `locked BOOLEAN NOT NULL DEFAULT FALSE`, `duration_minutes INT NOT NULL DEFAULT 60`) and `meeting_participants` (`status ENUM('WAITING','ADMITTED','LEFT','REMOVED')`).
   - `Meeting.java`: added `locked`, `durationMinutes` (default 60), widened `passcode` length to 255.
   - `MeetingParticipant.java`: updated `Status` enum to `WAITING`, `ADMITTED`, `LEFT`, `REMOVED`.
2. **JWT & Security**:
   - `JwtUtil.java`: `TOKEN_TYPE_ACCESS = "access"`, `TOKEN_TYPE_JOIN = "join"`, `generateJoinToken(participantId, meetingCode, role)` (2h / `7200s`), `parseAccessClaims`, `parseJoinClaims`.
   - `SecurityConfig.java`: added `.requestMatchers(HttpMethod.GET, "/api/meetings/mine").authenticated()` before `GET /api/meetings/*`.
   - `SecurityUtils.java`: shared `extractUserId` (`401` if missing) and `extractOptionalUserId` (nullable for guests).
3. **Repositories (`com.zoomclone.repository`)**:
   - `MeetingRepository.java`: `findByMeetingCode`, `existsByMeetingCode`, `findAllForUser(userId, pageable)` via `EXISTS` subquery + explicit `countQuery`.
   - `MeetingParticipantRepository.java`: `findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc`, `findByMeetingIdAndStatusIn`, `deleteByMeetingId`.
4. **Meeting DTOs (`com.zoomclone.dto`)**:
   - `CreateMeetingRequest`: `title` (`@NotBlank`, max 255), `passcode` (optional, max 64), `waitingRoomEnabled` (optional), `scheduledStart` (optional, `@JsonAlias("scheduledAt")`), `durationMinutes` (`@Min(1) @Max(1440)`, defaults to 60).
   - `UpdateMeetingRequest`: optional `title`, `passcode` (`passcodeProvided` flag), `clearPasscode`, `locked`, `waitingRoomEnabled`.
   - `JoinMeetingRequest`: optional `displayName` (required if guest), optional `passcode`.
   - `MeetingResponse`: `id`, `meetingCode`, `title`, `hostId`, `hostName`, `status`, `passcodeRequired`, `waitingRoomEnabled`, `locked`, `scheduledStart`, `durationMinutes`, `startedAt`, `endedAt`, `createdAt`, `updatedAt` (never exposes `passcode` hash).
   - `MeetingPublicResponse`: `meetingCode`, `title`, `hostName`, `status`, `scheduledStart`, `durationMinutes`, `passcodeRequired`, `waitingRoomEnabled`, `locked`.
   - `JoinMeetingResponse`: `joinToken`, `tokenType`, `expiresIn`, `meetingCode`, `participantId`, `displayName`, `role`, `status`, `meetingStatus`.
   - `PagedResponse<T>`: `content`, `page`, `size`, `totalElements`, `totalPages`, `last`.
5. **All 7 Endpoints (`MeetingController` + `MeetingService`, DTO mapping inside `@Transactional`)**:
   - `POST /api/meetings` (auth) -> `201` `MeetingResponse`; creates `SCHEDULED` meeting + `HOST` (`ADMITTED`) participant row.
   - `GET /api/meetings/mine?page=0&size=10` (auth) -> `200` `PagedResponse<MeetingResponse>`, newest first.
   - `GET /api/meetings/{code}` (public) -> `200` `MeetingPublicResponse` (`404` if missing).
   - `POST /api/meetings/{code}/join` (public) -> `410` if `ENDED`, `423` if `locked`, `401` if passcode wrong/missing, `400` if guest `displayName` blank; logged-in users use full name (`HOST` if host); waiting room + non-host -> `WAITING`, else `ADMITTED`; first `ADMITTED` join sets `ACTIVE` + `startedAt`; returns 2h `typ=join` JWT.
   - `PATCH /api/meetings/{code}` (host only, `403` otherwise) -> updates `title`, sets/clears `passcode`, toggles `locked` & `waitingRoomEnabled`.
   - `POST /api/meetings/{code}/end` (host only, `403` otherwise) -> sets status `ENDED`, `endedAt`, marks `ADMITTED` & `WAITING` participants `LEFT` with `leftAt`.
   - `DELETE /api/meetings/{id}` (host only, `403` otherwise) -> `204 No Content` only if `SCHEDULED`, else `409 Conflict`.
6. **Step 3 Tests**:
   - `MeetingServiceTest.java` (7 Mockito tests): collision retry + BCrypt + host participant, wrong passcode (`401`), locked (`423`), waiting room (`WAITING` + join JWT claims), end by non-host (`403`), end by host marks `ADMITTED`/`WAITING` `LEFT`, delete non-scheduled (`409`).
   - `MeetingControllerIT.java` (3 `@SpringBootTest` + `MockMvc` tests on `dev` profile): create + public GET + `/mine` + guest join + join-token rejected on `/api/auth/me` & `/api/meetings/mine` + delete active `409` + end + join ended `410`, non-host `PATCH` `403` + host `PATCH` set/clear passcode, and `DELETE` scheduled `204`.

### Meeting Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: POST /api/meetings (Creator row HOST + ADMITTED)
    SCHEDULED --> ACTIVE: First ADMITTED join sets startedAt
    SCHEDULED --> [*]: DELETE /api/meetings/id (Host only, 204)
    ACTIVE --> ENDED: POST /api/meetings/code/end (Host only)
    SCHEDULED --> ENDED: POST /api/meetings/code/end (Host only)
    ENDED --> [*]: Any join returns 410 Gone
```

### Join Validation & Admission Flow

```mermaid
flowchart TD
    Req["POST /api/meetings/code/join"] --> Exists{"Meeting exists?"}
    Exists -- No --> R404["404 Not Found"]
    Exists -- Yes --> Ended{"Status == ENDED?"}
    Ended -- Yes --> R410["410 Gone"]
    Ended -- No --> Locked{"Meeting locked?"}
    Locked -- Yes --> R423["423 Locked"]
    Locked -- No --> Pass{"Passcode valid?"}
    Pass -- No --> R401["401 Unauthorized"]
    Pass -- Yes --> Identity{"Authenticated User?"}

    Identity -- "Yes" --> UserName["displayName = user.name, role = HOST if host else PARTICIPANT"]
    Identity -- "No (Guest)" --> GuestCheck{"displayName provided?"}
    GuestCheck -- No --> R400["400 Bad Request"]
    GuestCheck -- Yes --> GuestName["displayName = body, role = PARTICIPANT"]

    UserName --> WaitRoom{"waitingRoomEnabled AND not Host?"}
    GuestName --> WaitRoom

    WaitRoom -- Yes --> SaveWait["Save participant status = WAITING"]
    WaitRoom -- No --> SaveAdmit["Save participant status = ADMITTED"]
    SaveAdmit --> Activate{"Meeting was SCHEDULED?"}
    Activate -- Yes --> SetActive["Set meeting ACTIVE + startedAt"]
    Activate -- No --> IssueJWT["Issue 2h join JWT (sub=participantId, typ=join)"]
    SetActive --> IssueJWT
    SaveWait --> IssueJWT
```

---

## Prompt 3 — Step 4: Real-Time WebSocket Signaling (STOMP)

### Theoretical Deep Dive
1. **STOMP over SockJS (`/ws`)**: Adds pub/sub (`/topic`), user queues (`/user/queue`), and command routes (`/app`) over WebSockets, with SockJS HTTP fallback when proxies block raw WebSocket upgrades and CORS restricted to `FRONTEND_URL`.
2. **STOMP Channel Security (`StompAuthChannelInterceptor`)**: Validates `Authorization: Bearer` (`access` or `join`) on `CONNECT`, sets `StompPrincipal.getName()` to `participantId` so `convertAndSendToUser` targets individual peers, and enforces on `SEND` to `/app/room/{code}/...` that `join` token `meetingCode` matches `{code}` and participant DB status is `ADMITTED`.
3. **Thread-Safe In-Memory Rooms (`ConcurrentHashMap<String, Room>`)**: Tracks transient presence (`micEnabled`, `cameraEnabled`, `handRaised`) without DB polling and atomically drops empty rooms (`rooms.computeIfPresent`).
4. **Opaque WebRTC Relay (`/signal`)**: Forwards `offer`, `answer`, and `ice-candidate` payloads (`JsonNode data`, no SDP parsing) while stamping `fromId` server-side from `StompPrincipal` to prevent spoofing.
5. **Persistent Chat, Role Moderation & Disconnect Cleanup**: Saves all chat messages to `chat_messages`, checks `HOST`/`CO_HOST` on `/host-action` (`ADMIT`/`DENY` strictly for `WAITING` participants), and handles `SessionDisconnectEvent` to clean up dropped sockets and mark `LEFT` + `leftAt` in MySQL.

### Point-by-Point Implementation Details (Step 4)
1. **WebSocket Setup & Security**:
   - `WebSocketConfig.java`: `@EnableWebSocketMessageBroker`, `/ws` with `.setAllowedOrigins(...)` (`FRONTEND_URL`) and `.withSockJS()`, simple broker `/topic` & `/queue`, app prefix `/app`, user prefix `/user`, registers `StompAuthChannelInterceptor`.
   - `JwtUtil.java`: `parseWebSocketToken(token)` accepts `access` or `join` JWTs.
   - `StompPrincipal.java`: `Principal` exposing `participantId`, `userId`, `tokenType`, `meetingCode` (`getName()` returns `String.valueOf(participantId)`).
   - `StompAuthChannelInterceptor.java`: authenticates `CONNECT` `Authorization: Bearer ...` (rejects invalid/expired/inactive with `MessageDeliveryException`) and validates `SEND` `/app/room/{code}/...` (`meetingCode` match + DB `status == ADMITTED`).
2. **In-Memory Rooms & Repositories**:
   - `Room.java`: thread-safe `ConcurrentHashMap<Long, RoomParticipantState>` holding `id`, `displayName`, `role`, `micEnabled`, `cameraEnabled`, `handRaised`; atomic `join` returning `existingPeers` and `allParticipants`; `removeParticipant`, `isEmpty`, `updateMediaState`, `setHandRaised`, `mute`, `muteAllExcept`, `updateRole`.
   - `ChatMessageRepository.java`: `JpaRepository<ChatMessage, Long>`.
   - `MeetingParticipantRepository.java`: added `findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc`, `findFirstByUserIdOrderByJoinedAtDesc`, `findByIdAndMeetingMeetingCode`.
3. **WebSocket DTOs (`com.zoomclone.dto`)**:
   - `RoomParticipantDto`, `SignalMessage` (`type`, `targetId`, `fromId`, opaque `JsonNode data`), `ChatMessageRequest` (`content`, optional `recipientId`), `ChatMessageResponse`, `ReactionRequest`, `RaiseHandRequest`, `MediaStateRequest`, `HostActionRequest` (`MUTE`, `MUTE_ALL`, `REMOVE`, `LOCK`, `PROMOTE_CO_HOST`, `ADMIT`, `DENY`), `RoomEventResponse`.
4. **STOMP Destinations (`SignalingController` + `SignalingService`)**:
   - `/app/room/{code}/join` -> verifies `ADMITTED`, adds to `Room`, tracks `sessionId`, sends `existingPeers` to `/user/{participantId}/queue/peers`, broadcasts full list to `/topic/room/{code}/participants`.
   - `/app/room/{code}/leave` -> removes from `Room` (drops room if empty), marks `LEFT` + `leftAt` in DB, broadcasts `/topic/room/{code}/participants`.
   - `/app/room/{code}/signal` -> validates `offer`|`answer`|`ice-candidate` & room membership, sets server `fromId`, relays untouched `data` to `/user/{targetId}/queue/signal`.
   - `/app/room/{code}/chat` -> persists `ChatMessage` in DB; if `recipientId != null`, sends only to recipient & sender `/user/queue/chat`; else broadcasts to `/topic/room/{code}/chat`.
   - `/app/room/{code}/reaction`, `/raise-hand`, `/media-state` -> updates `Room` state (`handRaised`, `micEnabled`, `cameraEnabled`) and broadcasts `RoomEventResponse` to `/topic/room/{code}`.
   - `/app/room/{code}/host-action` -> verifies sender is `HOST` or `CO_HOST` (`AccessDeniedException` otherwise); executes `MUTE`, `MUTE_ALL`, `REMOVE`, `LOCK`, `PROMOTE_CO_HOST`, `ADMIT` (`WAITING` only), `DENY` (`WAITING` only).
   - `SessionDisconnectEvent` -> removes closed session's participant from `Room` (if no other session open), drops empty `Room`, broadcasts `/topic/room/{code}/participants`, marks `LEFT` + `leftAt` in DB.
   - `@MessageExceptionHandler` -> sends signaling errors to `/user/queue/errors`.
5. **Step 4 Tests**:
   - `RoomTest.java` (2 tests): peer tracking & empty room detection; media state, hand-raise, `muteAllExcept`, co-host promotion.
   - `SignalingServiceTest.java` (8 Mockito tests): `PARTICIPANT` host-action denial, `ADMIT`/`DENY` `WAITING`-only guard, `CO_HOST` `LOCK`, SDP pass-through relay with server `fromId`, private vs public chat persistence/routing, `SessionDisconnectEvent` `LEFT` + empty-room removal, explicit `leaveRoom` DB `LEFT` + partial room retention, and reaction/raise-hand/media-state room updates & broadcasts.
   - `StompAuthChannelInterceptorTest.java` (4 Mockito tests): invalid/missing token rejection, `join` & `access` token `Principal = participantId`, `meetingCode` mismatch & `WAITING` `SEND` rejection.
   - `WebSocketIntegrationTest.java` (2 `@SpringBootTest(RANDOM_PORT)` + `SockJsClient` + `WebSocketStompClient` tests on `dev` profile): connects two users, joins room, relays `offer`, verifies target receives it on `/user/queue/signal` with `fromId` and disconnect marks `LEFT` in DB; plus invalid-token STOMP `CONNECT` rejection.

### STOMP Security & Routing Architecture

```mermaid
flowchart TD
    Connect["STOMP CONNECT + Authorization Bearer JWT"] --> VerifyJWT{"Valid access or join token?"}
    VerifyJWT -- No --> RejectConn["Reject CONNECT (MessageDeliveryException)"]
    VerifyJWT -- Yes --> SetUser["Bind StompPrincipal (name = participantId)"]

    SetUser --> SendMsg["STOMP SEND to /app/room/code/..."]
    SendMsg --> AdmittedGuard{"meetingCode matches AND DB status == ADMITTED?"}
    AdmittedGuard -- No --> RejectSend["AccessDeniedException"]
    AdmittedGuard -- Yes --> Dispatch{"Route Destination"}

    Dispatch -->|"/join"| JoinFlow["Add to Room -> /user/queue/peers + broadcast /participants"]
    Dispatch -->|"/leave or Disconnect"| LeaveFlow["Remove from Room, drop if empty -> DB LEFT + broadcast /participants"]
    Dispatch -->|"/signal"| SignalFlow["Stamp server fromId -> relay /user/targetId/queue/signal"]
    Dispatch -->|"/chat"| ChatFlow["Save DB ChatMessage -> DM /user/queue/chat OR /topic/room/code/chat"]
    Dispatch -->|"/reaction, /raise-hand, /media-state"| StateFlow["Update Room state -> broadcast /topic/room/code"]
    Dispatch -->|"/host-action"| RoleGuard{"Role == HOST or CO_HOST?"}

    RoleGuard -- No --> RejectSend
    RoleGuard -- Yes --> Actions["MUTE | MUTE_ALL | REMOVE | LOCK | PROMOTE_CO_HOST | ADMIT | DENY"]
```

### Two-Peer WebRTC Offer Relay & Disconnect Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Host as Peer A (Host)
    participant Auth as StompAuthChannelInterceptor
    participant Sig as SignalingService & Room
    participant DB as MySQL (Participant & Chat)
    actor Guest as Peer B (Guest)

    Note over Host,Guest: 1. Authenticated STOMP Connections
    Host->>Auth: CONNECT Bearer joinTokenA
    Auth-->>Host: CONNECTED (Principal = participantId A)
    Guest->>Auth: CONNECT Bearer joinTokenB
    Auth-->>Guest: CONNECTED (Principal = participantId B)

    Note over Host,Guest: 2. Room Join & Peer Discovery
    Host->>Sig: SEND /app/room/code/join
    Sig-->>Host: /user/queue/peers []
    Sig-->>Host: /topic/room/code/participants [A]

    Guest->>Sig: SEND /app/room/code/join
    Sig-->>Guest: /user/queue/peers [A]
    Sig-->>Host: /topic/room/code/participants [A, B]
    Sig-->>Guest: /topic/room/code/participants [A, B]

    Note over Host,Guest: 3. Opaque SDP Offer Relay (Server Stamps fromId)
    Host->>Sig: SEND /app/room/code/signal (offer, targetId B, sdp)
    Sig-->>Guest: /user/queue/signal (offer, fromId A, targetId B, sdp)

    Note over Host,Guest: 4. Persistent Chat & Host Moderation
    Host->>Sig: SEND /app/room/code/chat (content, recipientId null)
    Sig->>DB: Save ChatMessage
    Sig-->>Host: /topic/room/code/chat
    Sig-->>Guest: /topic/room/code/chat

    Note over Guest,DB: 5. Ungraceful Tab Close (SessionDisconnectEvent)
    Guest--xSig: TCP / WebSocket Closed
    Sig->>DB: Update Peer B status = LEFT + leftAt
    Sig-->>Host: /topic/room/code/participants [A]
```

---

## IDE Setup & Verification Status

| Check | Result | Details |
| --- | --- | --- |
| Maven Compilation (`release 21`) | **Passed** | `46` main Java files + `8` test files compiled with `0` errors |
| Full Suite (`mvn clean test`) | **36 / 36 Passed** | `AuthIntegrationTest` (4), `MeetingControllerIT` (3), `WebSocketIntegrationTest` (2), `StompAuthChannelInterceptorTest` (4), `AuthServiceTest` (6), `MeetingServiceTest` (7), `RoomTest` (2), `SignalingServiceTest` (8) |
| Flyway & Hibernate Validation | **Passed** | Applied `V1` + `V2` against MySQL 8.0 (`ddl-auto: validate` passed with zero mismatches) |
| Live Runtime & Swagger UI | **Verified** | `mvn spring-boot:run` starts on port `8080` (`dev` profile default); `/api/health` (`200`), all Auth/Meeting REST endpoints, and `/swagger-ui.html` (`200` on `/swagger-ui/index.html`, `/v3/api-docs`) verified |
| IDE Configuration | **Configured** | `.vscode/settings.json` sets `"java.compile.nullAnalysis.mode": "disabled"` and `"java.configuration.updateBuildConfiguration": "automatic"` |
