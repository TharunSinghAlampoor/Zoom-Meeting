package com.zoomclone.controller;

import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.OAuthDtos.AuthorizeResponse;
import com.zoomclone.dto.OAuthDtos.CompleteSocialSignupRequest;
import com.zoomclone.dto.OAuthDtos.ExchangeRequest;
import com.zoomclone.dto.OAuthDtos.ProvidersResponse;
import com.zoomclone.service.OAuthProvider;
import com.zoomclone.service.OAuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * REST endpoints for real-world OAuth 2.0 registration and sign-in across Google, Facebook, X, and Microsoft.
 */
@RestController
@RequestMapping("/api/auth/oauth")
@RequiredArgsConstructor
@Tag(name = "OAuth Authentication", description = "OAuth 2.0 / OIDC login & registration for Google, Facebook, X, and Microsoft")
public class OAuthController {

    private final OAuthService oAuthService;

    @GetMapping("/providers")
    @Operation(summary = "List OAuth provider configuration readiness", description = "Returns non-secret boolean status and callback URLs for Google, Facebook, X, and Microsoft")
    public ResponseEntity<ProvidersResponse> providers() {
        return ResponseEntity.ok(oAuthService.getProvidersResponse());
    }

    @GetMapping("/authorize/{provider}")
    @Operation(summary = "Start OAuth authorization", description = "Builds provider consent URL with state and PKCE, or explains missing .env keys with HTTP 503 when unconfigured")
    public ResponseEntity<?> authorize(
            @PathVariable("provider") String providerId,
            @RequestParam(value = "format", required = false) String format,
            @RequestHeader(value = HttpHeaders.ACCEPT, required = false) String acceptHeader) {

        OAuthProvider provider = OAuthProvider.fromId(providerId);
        boolean wantsJson = "json".equalsIgnoreCase(format)
                || (acceptHeader != null && acceptHeader.contains("application/json") && !acceptHeader.contains("text/html"));

        try {
            AuthorizeResponse authorizeResponse = oAuthService.createAuthorizationUrl(provider);
            if (wantsJson) {
                return ResponseEntity.ok(authorizeResponse);
            }
            return ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create(authorizeResponse.authorizationUrl()))
                    .build();
        } catch (OAuthService.ProviderNotConfiguredException ex) {
            if (wantsJson) {
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("message", ex.getMessage());
                body.put("provider", ex.getProvider().getId());
                body.put("displayName", ex.getProvider().getDisplayName());
                body.put("callbackUrl", ex.getCallbackUrl());
                body.put("requiredEnvKeys", ex.getRequiredEnvKeys());
                return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
            }
            String redirectErrorUrl = oAuthService.buildFrontendCallbackRedirectError(provider, ex.getMessage());
            return ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create(redirectErrorUrl))
                    .build();
        }
    }

    @GetMapping("/callback/{provider}")
    @Operation(summary = "OAuth provider callback", description = "Receives provider authorization code, links/creates the user, and redirects cleanly back to the frontend callback page")
    public ResponseEntity<Void> callback(
            @PathVariable("provider") String providerId,
            @RequestParam(value = "code", required = false) String code,
            @RequestParam(value = "state", required = false) String state,
            @RequestParam(value = "error", required = false) String error,
            @RequestParam(value = "error_description", required = false) String errorDescription) {

        OAuthProvider provider = OAuthProvider.fromId(providerId);
        String redirectUrl = oAuthService.handleProviderCallback(provider, code, state, error, errorDescription);
        return ResponseEntity.status(HttpStatus.FOUND)
                .location(URI.create(redirectUrl))
                .build();
    }

    @PostMapping("/exchange")
    @Operation(summary = "Exchange short-lived OAuth code for tokens", description = "Consumes a single-use OAuth exchange code and returns standard Sabha JWT access and refresh tokens")
    public ResponseEntity<AuthResponse> exchange(@Valid @RequestBody ExchangeRequest request) {
        return ResponseEntity.ok(oAuthService.exchangeCode(request.code()));
    }

    @PostMapping("/complete")
    @Operation(summary = "Complete social sign-up with email", description = "Captures an email address when an OAuth provider does not share one, creates the account, and returns Sabha tokens")
    public ResponseEntity<AuthResponse> complete(@Valid @RequestBody CompleteSocialSignupRequest request) {
        return ResponseEntity.ok(oAuthService.completePendingSignup(request));
    }
}
