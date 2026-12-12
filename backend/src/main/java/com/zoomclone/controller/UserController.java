package com.zoomclone.controller;

import com.zoomclone.dto.UpdateProfileRequest;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/users/me")
@RequiredArgsConstructor
@Tag(name = "User Profile & Preferences", description = "Update display name, profile photo, and synced Zoom Workplace preferences")
public class UserController {

    private final AuthService authService;

    @GetMapping
    @Operation(summary = "Get current user profile & preferences")
    public ResponseEntity<UserResponse> getMyProfile(Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(authService.getCurrentUser(userId));
    }

    @RequestMapping(method = {RequestMethod.PUT, RequestMethod.PATCH})
    @Operation(summary = "Update profile photo, display name, or preferences")
    public ResponseEntity<UserResponse> updateMyProfile(
            Authentication authentication,
            @Valid @RequestBody UpdateProfileRequest request) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(authService.updateProfile(userId, request));
    }

    @RequestMapping(value = "/preferences", method = {RequestMethod.PUT, RequestMethod.PATCH})
    @Operation(summary = "Update user preferences")
    public ResponseEntity<UserResponse> updateMyPreferences(
            Authentication authentication,
            @RequestBody Map<String, Object> preferences) {
        Long userId = SecurityUtils.extractUserId(authentication);
        UpdateProfileRequest req = UpdateProfileRequest.builder().preferences(preferences).build();
        return ResponseEntity.ok(authService.updateProfile(userId, req));
    }
}
