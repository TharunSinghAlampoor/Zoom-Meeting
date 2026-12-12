package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthOtpDtos {

    private AuthOtpDtos() {
    }

    public record VerifyOtpRequest(
            @NotBlank(message = "Email is required")
            @Email(message = "Email must be valid")
            String email,

            @NotBlank(message = "Verification code is required")
            @JsonAlias("otp")
            String code
    ) {
    }

    public record ForgotPasswordRequest(
            @NotBlank(message = "Email is required")
            @Email(message = "Email must be valid")
            String email
    ) {
    }

    public record ResetPasswordRequest(
            @NotBlank(message = "Email is required")
            @Email(message = "Email must be valid")
            String email,

            @NotBlank(message = "Verification code is required")
            @JsonAlias("otp")
            String code,

            @NotBlank(message = "New password is required")
            @Size(min = 8, max = 100, message = "Password must be between 8 and 100 characters")
            @JsonAlias("password")
            String newPassword,

            String confirmPassword
    ) {
        public ResetPasswordRequest(String email, String code, String newPassword) {
            this(email, code, newPassword, null);
        }
    }
}
