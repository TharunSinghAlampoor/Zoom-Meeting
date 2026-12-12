package com.zoomclone.controller;

import com.zoomclone.dto.AuthOtpDtos;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * REST endpoints for user registration, OTP email verification, password reset, login token issuance, and profile details.
 */
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Authentication", description = "User registration, OTP verification, 24h access JWT + refresh token login, and profile details")
public class AuthController {

    private final AuthService authService;

    @PostMapping("/register")
    @Operation(summary = "Register user", description = "Creates a new user account, dispatches a registration OTP email, and returns user details without issuing tokens")
    public ResponseEntity<UserResponse> register(@Valid @RequestBody RegisterRequest request) {
        UserResponse response = authService.register(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/verify-otp")
    @Operation(summary = "Verify registration OTP", description = "Verifies a registration OTP code and marks the user email verified")
    public ResponseEntity<UserResponse> verifyOtp(@Valid @RequestBody AuthOtpDtos.VerifyOtpRequest request) {
        return ResponseEntity.ok(authService.verifyRegistrationOtp(request));
    }

    @PostMapping("/resend-otp")
    @Operation(summary = "Resend registration OTP", description = "Dispatches a fresh verification OTP code to the user email")
    public ResponseEntity<Map<String, String>> resendOtp(@Valid @RequestBody AuthOtpDtos.ForgotPasswordRequest request) {
        authService.resendRegistrationOtp(request.email());
        return ResponseEntity.ok(Map.of("message", "If the account needs verification, a new code has been sent."));
    }

    @PostMapping("/forgot-password")
    @Operation(summary = "Verify email and send password reset OTP", description = "Verifies that the email exists and sends a 6-digit password reset OTP")
    public ResponseEntity<Map<String, String>> forgotPassword(
            @Valid @RequestBody AuthOtpDtos.ForgotPasswordRequest request) {
        authService.forgotPassword(request);
        return ResponseEntity.ok(Map.of("message", "Email verified. A 6-digit reset OTP has been sent to your email."));
    }

    @PostMapping("/verify-reset-otp")
    @Operation(summary = "Verify password reset OTP", description = "Checks that the reset OTP matches before updating the password")
    public ResponseEntity<Map<String, Object>> verifyResetOtp(
            @Valid @RequestBody AuthOtpDtos.VerifyOtpRequest request) {
        authService.verifyPasswordResetOtp(request);
        return ResponseEntity.ok(Map.of(
                "verified", true,
                "message", "OTP verified. Enter your new password twice to update it."));
    }

    @PostMapping("/reset-password")
    @Operation(summary = "Reset password with OTP", description = "Verifies the reset OTP and updates the account password")
    public ResponseEntity<Map<String, String>> resetPassword(
            @Valid @RequestBody AuthOtpDtos.ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ResponseEntity.ok(Map.of("message", "Password updated successfully."));
    }

    @PostMapping("/login")
    @Operation(summary = "Login user", description = "Validates credentials and generates a 24-hour JWT access token and a refresh token")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(authService.login(request));
    }

    @GetMapping("/me")
    @Operation(summary = "Get current user details", description = "Returns profile details of the currently authenticated user")
    public ResponseEntity<UserResponse> me(Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(authService.getCurrentUser(userId));
    }
}
