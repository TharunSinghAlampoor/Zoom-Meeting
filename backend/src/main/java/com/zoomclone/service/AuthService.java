package com.zoomclone.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.AuthOtpDtos;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UpdateProfileRequest;
import com.zoomclone.dto.UserPreferencesDto;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.RefreshToken;
import com.zoomclone.entity.User;
import com.zoomclone.repository.RefreshTokenRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Handles user registration (no tokens issued), login token issuance (24h access JWT + DB-backed refresh token),
 * and authenticated user profile + preferences management.
 */
@Service
@Slf4j
public class AuthService {

    private static final String INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";
    private static final String OTP_PURPOSE_REGISTRATION = "REGISTRATION";
    private static final String OTP_PURPOSE_PASSWORD_RESET = "PASSWORD_RESET";
    private static final long OTP_TTL_MINUTES = 10L;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final Pattern SAFE_DATA_IMAGE_PATTERN = Pattern.compile(
            "^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\\r\\n]+$",
            Pattern.CASE_INSENSITIVE);

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final ObjectMapper objectMapper;
    private final EmailService emailService;

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtUtil jwtUtil) {
        this(userRepository, refreshTokenRepository, passwordEncoder, jwtUtil, new ObjectMapper(), null);
    }

    @Autowired
    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtUtil jwtUtil,
            @Autowired(required = false) ObjectMapper objectMapper,
            @Autowired(required = false) EmailService emailService) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtUtil = jwtUtil;
        this.objectMapper = objectMapper != null ? objectMapper : new ObjectMapper();
        this.emailService = emailService;
    }

    /**
     * Registers a new user without issuing access or refresh tokens.
     */
    @Transactional
    public UserResponse register(RegisterRequest request) {
        String normalizedEmail = normalizeEmail(request.getEmail());
        if (userRepository.existsByEmail(normalizedEmail)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email is already registered");
        }

        String otpCode = generateOtpCode();
        User user = User.builder()
                .name(request.getName().trim())
                .email(normalizedEmail)
                .passwordHash(passwordEncoder.encode(request.getPassword()))
                .emailVerified(false)
                .otpCode(otpCode)
                .otpPurpose(OTP_PURPOSE_REGISTRATION)
                .otpExpiresAt(Instant.now().plus(OTP_TTL_MINUTES, ChronoUnit.MINUTES))
                .build();

        User savedUser = userRepository.save(user);
        if (emailService != null) {
            dispatchOtpOrThrow(
                    "registration OTP",
                    savedUser.getEmail(),
                    () -> emailService.sendRegistrationOtp(savedUser.getEmail(), otpCode));
        }
        return toUserResponse(savedUser);
    }

    @Transactional
    public UserResponse verifyRegistrationOtp(AuthOtpDtos.VerifyOtpRequest request) {
        String normalizedEmail = normalizeEmail(request.email());
        User user = userRepository.findByEmail(normalizedEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid verification code"));

        validateOtp(user, request.code(), OTP_PURPOSE_REGISTRATION);
        user.setEmailVerified(true);
        clearOtp(user);
        return toUserResponse(userRepository.save(user));
    }

    @Transactional
    public void resendRegistrationOtp(String rawEmail) {
        String normalizedEmail = normalizeEmail(rawEmail);
        userRepository.findByEmail(normalizedEmail).ifPresent(user -> {
            if (!user.isEmailVerified()) {
                String otpCode = generateOtpCode();
                user.setOtpCode(otpCode);
                user.setOtpPurpose(OTP_PURPOSE_REGISTRATION);
                user.setOtpExpiresAt(Instant.now().plus(OTP_TTL_MINUTES, ChronoUnit.MINUTES));
                userRepository.save(user);
                if (emailService != null) {
                    dispatchOtpOrThrow(
                            "registration OTP",
                            user.getEmail(),
                            () -> emailService.sendRegistrationOtp(user.getEmail(), otpCode));
                }
            }
        });
    }

    @Transactional
    public void forgotPassword(AuthOtpDtos.ForgotPasswordRequest request) {
        String normalizedEmail = normalizeEmail(request.email());
        User user = userRepository.findByEmail(normalizedEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No account found with this email"));
        if (user.isBanned()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
        }
        String otpCode = generateOtpCode();
        user.setOtpCode(otpCode);
        user.setOtpPurpose(OTP_PURPOSE_PASSWORD_RESET);
        user.setOtpExpiresAt(Instant.now().plus(OTP_TTL_MINUTES, ChronoUnit.MINUTES));
        userRepository.save(user);
        if (emailService != null) {
            dispatchOtpOrThrow(
                    "password reset OTP",
                    user.getEmail(),
                    () -> emailService.sendPasswordResetOtp(user.getEmail(), otpCode));
        }
    }

    private void dispatchOtpOrThrow(String label, String email, java.util.function.BooleanSupplier sender) {
        boolean sent;
        try {
            sent = sender.getAsBoolean();
        } catch (Exception ex) {
            log.warn("Failed dispatching {} for {}: {}", label, email, ex.getMessage());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to send OTP email right now. Verify EMAIL_API_KEY and EMAIL_FROM_ADDRESS.");
        }
        if (!sent) {
            String message = emailService.isLiveDeliveryEnabled()
                    ? "Failed to send OTP email. Verify EMAIL_API_KEY (Brevo API key) and a verified EMAIL_FROM_ADDRESS."
                    : "OTP email delivery is not configured on this server. Set EMAIL_API_KEY and EMAIL_FROM_ADDRESS.";
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, message);
        }
    }

    @Transactional(readOnly = true)
    public void verifyPasswordResetOtp(AuthOtpDtos.VerifyOtpRequest request) {
        String normalizedEmail = normalizeEmail(request.email());
        User user = userRepository.findByEmail(normalizedEmail)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "Verification code is invalid or expired"));
        validateOtp(user, request.code(), OTP_PURPOSE_PASSWORD_RESET);
    }

    @Transactional
    public void resetPassword(AuthOtpDtos.ResetPasswordRequest request) {
        String normalizedEmail = normalizeEmail(request.email());
        User user = userRepository.findByEmail(normalizedEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid reset code"));

        validateOtp(user, request.code(), OTP_PURPOSE_PASSWORD_RESET);
        if (request.confirmPassword() != null && !request.newPassword().equals(request.confirmPassword())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Passwords do not match");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        user.setEmailVerified(true);
        clearOtp(user);
        User saved = userRepository.save(user);
        if (emailService != null) {
            try {
                emailService.sendPasswordChangedConfirmation(saved.getEmail(), saved.getName());
            } catch (Exception ex) {
                log.warn("Failed dispatching password update confirmation to {}: {}", saved.getEmail(), ex.getMessage());
            }
        }
    }

    /**
     * Authenticates credentials and generates a 24-hour access JWT and a persisted refresh token.
     */
    @Transactional
    public AuthResponse login(LoginRequest request) {
        String normalizedEmail = normalizeEmail(request.getEmail());
        User user = userRepository.findByEmail(normalizedEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, INVALID_CREDENTIALS_MESSAGE));

        if (user.getPasswordHash() == null) {
            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "This account uses " + (user.getAuthProvider() != null ? user.getAuthProvider() : "social")
                            + " sign-in. Use Continue with your provider or click Forgot password to set a password.");
        }
        if (!passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, INVALID_CREDENTIALS_MESSAGE);
        }
        if (user.isBanned()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
        }

        return issueTokensAndPersistRefresh(user);
    }

    /**
     * Issues access and refresh tokens for a user authenticated via a trusted OAuth provider.
     */
    @Transactional
    public AuthResponse issueTokensForOAuthUser(User user) {
        if (user.isBanned()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
        }
        return issueTokensAndPersistRefresh(user);
    }

    /**
     * Returns full safe user details for an authenticated user ID.
     */
    @Transactional(readOnly = true)
    public UserResponse getCurrentUser(Long userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
        if (user.isBanned()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
        }
        return toUserResponse(user);
    }

    @Transactional
    public UserResponse updateProfile(Long userId, UpdateProfileRequest request) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
        if (user.isBanned()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
        }

        if (request != null) {
            if (request.getName() != null) {
                String trimmedName = request.getName().trim();
                if (trimmedName.length() < 2 || trimmedName.length() > 100) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Name must be between 2 and 100 characters");
                }
                user.setName(trimmedName);
            }

            if (Boolean.TRUE.equals(request.getRemoveAvatar())) {
                user.setAvatarUrl(null);
            } else if (request.getAvatarUrl() != null) {
                String sanitizedAvatar = validateAvatarUrl(request.getAvatarUrl());
                user.setAvatarUrl(sanitizedAvatar);
            }

            if (request.getPreferences() != null) {
                UserPreferencesDto currentPrefs = parsePreferences(user.getPreferencesJson());
                UserPreferencesDto mergedPrefs = mergePreferences(currentPrefs, request.getPreferences());
                user.setPreferencesJson(serializePreferences(mergedPrefs));
            }
        }

        User saved = userRepository.save(user);
        return toUserResponse(saved);
    }

    private UserResponse toUserResponse(User user) {
        return UserResponse.from(user, parsePreferences(user.getPreferencesJson()));
    }

    private String validateAvatarUrl(String rawUrl) {
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (SAFE_DATA_IMAGE_PATTERN.matcher(trimmed).matches()
                || trimmed.startsWith("https://")
                || trimmed.startsWith("http://")
                || trimmed.startsWith("/images/")) {
            return trimmed;
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid profile photo format");
    }

    private UserPreferencesDto parsePreferences(String json) {
        if (json == null || json.isBlank()) {
            return new UserPreferencesDto();
        }
        try {
            UserPreferencesDto parsed = objectMapper.readValue(json, UserPreferencesDto.class);
            if (parsed.getGeneral() == null) parsed.setGeneral(new UserPreferencesDto.GeneralSettings());
            if (parsed.getVideo() == null) parsed.setVideo(new UserPreferencesDto.VideoSettings());
            if (parsed.getAudio() == null) parsed.setAudio(new UserPreferencesDto.AudioSettings());
            if (parsed.getChat() == null) parsed.setChat(new UserPreferencesDto.ChatSettings());
            if (parsed.getNotifications() == null) parsed.setNotifications(new UserPreferencesDto.NotificationSettings());
            return parsed;
        } catch (Exception ex) {
            log.warn("Failed parsing user preferences JSON; falling back to defaults: {}", ex.getMessage());
            return new UserPreferencesDto();
        }
    }

    private UserPreferencesDto mergePreferences(UserPreferencesDto existing, Map<String, Object> incoming) {
        Map<String, Object> baseMap = objectMapper.convertValue(existing, new TypeReference<>() {});
        Map<String, Object> merged = deepMergeMaps(baseMap, incoming);
        return objectMapper.convertValue(merged, UserPreferencesDto.class);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> deepMergeMaps(Map<String, Object> target, Map<String, Object> source) {
        Map<String, Object> result = new LinkedHashMap<>(target);
        for (Map.Entry<String, Object> entry : source.entrySet()) {
            String key = entry.getKey();
            Object val = entry.getValue();
            if (val instanceof Map<?, ?> srcChild && result.get(key) instanceof Map<?, ?> dstChild) {
                result.put(key, deepMergeMaps((Map<String, Object>) dstChild, (Map<String, Object>) srcChild));
            } else if (val != null) {
                result.put(key, val);
            }
        }
        return result;
    }

    private String serializePreferences(UserPreferencesDto preferences) {
        try {
            return objectMapper.writeValueAsString(preferences);
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unable to serialize preferences");
        }
    }

    private AuthResponse issueTokensAndPersistRefresh(User user) {
        String accessToken = jwtUtil.generateToken(user);
        String refreshToken = jwtUtil.generateRefreshToken(user);

        RefreshToken refreshEntity = RefreshToken.builder()
                .user(user)
                .tokenHash(hashToken(refreshToken))
                .expiresAt(Instant.now().plusMillis(jwtUtil.getRefreshExpirationMs()))
                .revoked(false)
                .build();
        refreshTokenRepository.save(refreshEntity);

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtUtil.getExpirationSeconds())
                .refreshExpiresIn(jwtUtil.getRefreshExpirationSeconds())
                .user(toUserResponse(user))
                .build();
    }

    private String hashToken(String rawToken) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] encoded = digest.digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(encoded);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 digest algorithm unavailable", ex);
        }
    }

    private String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    private static String generateOtpCode() {
        return String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
    }

    private static void validateOtp(User user, String providedCode, String expectedPurpose) {
        if (user.getOtpCode() == null
                || user.getOtpExpiresAt() == null
                || !expectedPurpose.equals(user.getOtpPurpose())
                || Instant.now().isAfter(user.getOtpExpiresAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Verification code is invalid or expired");
        }
        String candidate = providedCode != null ? providedCode.trim() : "";
        if (!MessageDigest.isEqual(
                user.getOtpCode().getBytes(StandardCharsets.UTF_8),
                candidate.getBytes(StandardCharsets.UTF_8))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Verification code is invalid or expired");
        }
    }

    private static void clearOtp(User user) {
        user.setOtpCode(null);
        user.setOtpPurpose(null);
        user.setOtpExpiresAt(null);
    }
}
