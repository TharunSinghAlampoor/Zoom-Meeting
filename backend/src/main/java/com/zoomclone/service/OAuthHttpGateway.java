package com.zoomclone.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.zoomclone.dto.OAuthDtos.OAuthUserProfile;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Locale;

/**
 * HTTP client adapter handling real OAuth 2.0 token exchanges and profile lookups for Google, Facebook, X, and Microsoft.
 */
@Component
@Slf4j
public class OAuthHttpGateway {

    private final RestTemplate restTemplate;

    @Autowired
    public OAuthHttpGateway() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(10_000);
        factory.setReadTimeout(10_000);
        this.restTemplate = new RestTemplate(factory);
    }

    public OAuthHttpGateway(RestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    public String exchangeAuthorizationCode(
            OAuthProvider provider,
            String clientId,
            String clientSecret,
            String code,
            String redirectUri,
            String codeVerifier) {

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        headers.setAccept(java.util.List.of(MediaType.APPLICATION_JSON));

        if (provider.isBasicAuthOnToken()) {
            String rawCredentials = clientId + ":" + clientSecret;
            String encoded = Base64.getEncoder().encodeToString(rawCredentials.getBytes(StandardCharsets.UTF_8));
            headers.set(HttpHeaders.AUTHORIZATION, "Basic " + encoded);
        }

        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("redirect_uri", redirectUri);
        form.add("client_id", clientId);
        if (!provider.isBasicAuthOnToken()) {
            form.add("client_secret", clientSecret);
        }
        if (provider.isPkceEnabled() && codeVerifier != null && !codeVerifier.isBlank()) {
            form.add("code_verifier", codeVerifier);
        }

        try {
            ResponseEntity<JsonNode> response = restTemplate.exchange(
                    provider.getTokenUrl(),
                    HttpMethod.POST,
                    new HttpEntity<>(form, headers),
                    JsonNode.class);
            JsonNode body = response.getBody();
            String accessToken = body != null ? textOrNull(body, "access_token") : null;
            if (accessToken == null || accessToken.isBlank()) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        provider.getDisplayName() + " did not return an access token");
            }
            return accessToken;
        } catch (HttpClientErrorException ex) {
            log.warn("{} OAuth token exchange rejected with status {}", provider.getId(), ex.getStatusCode().value());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    provider.getDisplayName() + " sign-in could not be verified (" + ex.getStatusCode().value() + ")");
        } catch (RestClientException ex) {
            log.warn("{} OAuth token exchange failed: {}", provider.getId(), ex.getMessage());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to contact " + provider.getDisplayName() + " OAuth server");
        }
    }

    public OAuthUserProfile fetchUserProfile(OAuthProvider provider, String accessToken) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(accessToken);
        headers.setAccept(java.util.List.of(MediaType.APPLICATION_JSON));

        try {
            ResponseEntity<JsonNode> response = restTemplate.exchange(
                    provider.getUserInfoUrl(),
                    HttpMethod.GET,
                    new HttpEntity<>(headers),
                    JsonNode.class);
            JsonNode body = response.getBody();
            if (body == null) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "Empty user profile response from " + provider.getDisplayName());
            }

            return switch (provider) {
                case GOOGLE -> parseGoogleProfile(body);
                case FACEBOOK -> parseFacebookProfile(body);
                case X -> parseXProfile(body);
                case MICROSOFT -> parseMicrosoftProfile(body, headers);
            };
        } catch (HttpClientErrorException ex) {
            log.warn("{} OAuth user profile lookup rejected with status {}", provider.getId(), ex.getStatusCode().value());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to retrieve profile from " + provider.getDisplayName());
        } catch (RestClientException ex) {
            log.warn("{} OAuth user profile lookup failed: {}", provider.getId(), ex.getMessage());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to retrieve profile from " + provider.getDisplayName());
        }
    }

    private OAuthUserProfile parseGoogleProfile(JsonNode node) {
        String sub = textOrNull(node, "sub");
        String email = normalizeEmail(textOrNull(node, "email"));
        String name = nonBlankOrDefault(textOrNull(node, "name"), emailNameFallback(email, "Google User"));
        boolean verified = node.path("email_verified").asBoolean(email != null);
        String picture = sanitizeUrl(textOrNull(node, "picture"));
        requireProviderUserId(OAuthProvider.GOOGLE, sub);
        return new OAuthUserProfile(OAuthProvider.GOOGLE.getId(), sub, name, email, verified, picture);
    }

    private OAuthUserProfile parseFacebookProfile(JsonNode node) {
        String id = textOrNull(node, "id");
        String email = normalizeEmail(textOrNull(node, "email"));
        String name = nonBlankOrDefault(textOrNull(node, "name"), emailNameFallback(email, "Facebook User"));
        String picture = sanitizeUrl(node.path("picture").path("data").path("url").asText(null));
        requireProviderUserId(OAuthProvider.FACEBOOK, id);
        return new OAuthUserProfile(OAuthProvider.FACEBOOK.getId(), id, name, email, email != null, picture);
    }

    private OAuthUserProfile parseXProfile(JsonNode root) {
        JsonNode data = root.has("data") ? root.get("data") : root;
        String id = textOrNull(data, "id");
        String email = normalizeEmail(textOrNull(data, "confirmed_email"));
        if (email == null) {
            email = normalizeEmail(textOrNull(data, "email"));
        }
        String username = textOrNull(data, "username");
        String name = nonBlankOrDefault(
                textOrNull(data, "name"),
                username != null ? "@" + username : "X User");
        String picture = sanitizeUrl(textOrNull(data, "profile_image_url"));
        requireProviderUserId(OAuthProvider.X, id);
        return new OAuthUserProfile(OAuthProvider.X.getId(), id, name, email, email != null, picture);
    }

    private OAuthUserProfile parseMicrosoftProfile(JsonNode node, HttpHeaders headers) {
        String id = textOrNull(node, "id");
        if (id == null) {
            id = textOrNull(node, "sub");
        }
        String mail = normalizeEmail(textOrNull(node, "mail"));
        String upn = textOrNull(node, "userPrincipalName");
        if (mail == null && upn != null && upn.contains("@") && !upn.contains("#EXT#")) {
            mail = normalizeEmail(upn);
        }
        String name = nonBlankOrDefault(textOrNull(node, "displayName"), textOrNull(node, "name"));

        // Fallback to Microsoft OIDC userinfo if Graph /me lacked an email claim
        if (mail == null) {
            try {
                ResponseEntity<JsonNode> oidcRes = restTemplate.exchange(
                        "https://graph.microsoft.com/oidc/userinfo",
                        HttpMethod.GET,
                        new HttpEntity<>(headers),
                        JsonNode.class);
                JsonNode oidc = oidcRes.getBody();
                if (oidc != null) {
                    if (id == null) {
                        id = textOrNull(oidc, "sub");
                    }
                    mail = normalizeEmail(textOrNull(oidc, "email"));
                    if (name == null) {
                        name = textOrNull(oidc, "name");
                    }
                }
            } catch (Exception ignored) {
                // Keep primary Graph fields when optional OIDC endpoint is unavailable
            }
        }

        requireProviderUserId(OAuthProvider.MICROSOFT, id);
        String resolvedName = nonBlankOrDefault(name, emailNameFallback(mail, "Microsoft User"));
        return new OAuthUserProfile(OAuthProvider.MICROSOFT.getId(), id, resolvedName, mail, mail != null, null);
    }

    private static void requireProviderUserId(OAuthProvider provider, String id) {
        if (id == null || id.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    provider.getDisplayName() + " profile response missed a user identifier");
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        String val = node.get(field).asText();
        return (val == null || val.isBlank()) ? null : val.trim();
    }

    private static String normalizeEmail(String raw) {
        if (raw == null || raw.isBlank() || !raw.contains("@")) {
            return null;
        }
        return raw.trim().toLowerCase(Locale.ROOT);
    }

    private static String emailNameFallback(String email, String fallback) {
        if (email == null || !email.contains("@")) {
            return fallback;
        }
        String local = email.substring(0, email.indexOf('@'));
        return local.isBlank() ? fallback : local;
    }

    private static String nonBlankOrDefault(String primary, String fallback) {
        if (primary != null && !primary.isBlank()) {
            return primary.trim();
        }
        return fallback;
    }

    private static String sanitizeUrl(String url) {
        if (url == null || url.isBlank()) {
            return null;
        }
        String trimmed = url.trim();
        if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            return trimmed;
        }
        return null;
    }
}
