package com.zoomclone.security;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.repository.RefreshTokenRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.service.AdminService;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AdminAndRateLimitUnitTest {

    @Mock
    private UserRepository userRepository;
    @Mock
    private MeetingRepository meetingRepository;
    @Mock
    private MeetingParticipantRepository participantRepository;
    @Mock
    private RecordingRepository recordingRepository;
    @Mock
    private RefreshTokenRepository refreshTokenRepository;
    @Mock
    private FilterChain filterChain;

    @Test
    void jwtAuthFilter_returns403WhenUserIsBanned() throws Exception {
        JwtUtil jwtUtil = new JwtUtil(
                "unit-test-jwt-secret-key-at-least-32-chars",
                JwtUtil.DEFAULT_ACCESS_EXPIRATION_MS,
                JwtUtil.DEFAULT_REFRESH_EXPIRATION_MS);
        User bannedUser = User.builder()
                .id(99L)
                .name("Banned Person")
                .email("banned@example.com")
                .isBanned(true)
                .build();
        String token = jwtUtil.generateToken(bannedUser);
        when(userRepository.findById(99L)).thenReturn(Optional.of(bannedUser));

        JwtAuthFilter filter = new JwtAuthFilter(jwtUtil, userRepository);
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.addHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token);
        MockHttpServletResponse resp = new MockHttpServletResponse();

        SecurityContextHolder.clearContext();
        filter.doFilter(req, resp, filterChain);

        assertEquals(403, resp.getStatus());
        verify(filterChain, never()).doFilter(req, resp);
    }

    @Test
    void rateLimitFilter_enforces10PerMinuteOnAuthAndReturns429WithRetryAfter() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(true, 10, 20);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("10.0.0.15");
            MockHttpServletResponse resp = new MockHttpServletResponse();
            filter.doFilter(req, resp, filterChain);
            assertEquals(200, resp.getStatus());
        }

        MockHttpServletRequest eleventhReq = new MockHttpServletRequest("POST", "/api/auth/login");
        eleventhReq.setRemoteAddr("10.0.0.15");
        MockHttpServletResponse eleventhResp = new MockHttpServletResponse();
        filter.doFilter(eleventhReq, eleventhResp, filterChain);

        assertEquals(429, eleventhResp.getStatus());
        assertNotNull(eleventhResp.getHeader(HttpHeaders.RETRY_AFTER));
    }

    @Test
    void rateLimitFilter_ignoresSpoofedForwardedHeader() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(true, 10, 20);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("203.0.113.9");
            req.addHeader("X-Forwarded-For", "198.51.100." + i);
            MockHttpServletResponse resp = new MockHttpServletResponse();
            filter.doFilter(req, resp, filterChain);
            assertEquals(200, resp.getStatus());
        }

        MockHttpServletRequest eleventhReq = new MockHttpServletRequest("POST", "/api/auth/login");
        eleventhReq.setRemoteAddr("203.0.113.9");
        eleventhReq.addHeader("X-Forwarded-For", "198.51.100.250");
        MockHttpServletResponse eleventhResp = new MockHttpServletResponse();
        filter.doFilter(eleventhReq, eleventhResp, filterChain);

        assertEquals(429, eleventhResp.getStatus());
        assertNotNull(eleventhResp.getHeader(HttpHeaders.RETRY_AFTER));
    }

    @Test
    void adminService_preventsSelfBanAndRejectsNonAdminUsers() {
        AdminService service = new AdminService(
                userRepository,
                meetingRepository,
                participantRepository,
                recordingRepository,
                refreshTokenRepository,
                null,
                null,
                null);

        User member = User.builder().id(5L).isAdmin(false).isBanned(false).build();
        when(userRepository.findById(5L)).thenReturn(Optional.of(member));
        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> service.requireAdmin(5L));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());

        ResponseStatusException selfBan = assertThrows(
                ResponseStatusException.class,
                () -> service.setBanStatus(1L, 1L, true));
        assertEquals(HttpStatus.BAD_REQUEST, selfBan.getStatusCode());

        when(userRepository.count()).thenReturn(10L);
        when(userRepository.countByIsBannedTrue()).thenReturn(2L);
        when(meetingRepository.count()).thenReturn(7L);
        when(meetingRepository.countByStatus(Meeting.Status.ACTIVE)).thenReturn(1L);
        when(meetingRepository.countByStatus(Meeting.Status.SCHEDULED)).thenReturn(4L);
        when(meetingRepository.countByStatus(Meeting.Status.ENDED)).thenReturn(2L);
        when(recordingRepository.count()).thenReturn(3L);
        when(participantRepository.count()).thenReturn(25L);

        var stats = service.getStats();
        assertEquals(10L, stats.getTotalUsers());
        assertEquals(8L, stats.getActiveUsers());
        assertEquals(2L, stats.getBannedUsers());
        assertEquals(7L, stats.getTotalMeetings());
        assertEquals(3L, stats.getTotalRecordings());
    }
}
