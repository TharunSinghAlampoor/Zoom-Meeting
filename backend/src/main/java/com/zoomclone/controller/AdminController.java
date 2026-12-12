package com.zoomclone.controller;

import com.zoomclone.dto.AdminDtos;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.User;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.AdminService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
@Tag(name = "Admin", description = "Admin user management, meeting moderation, and system statistics")
public class AdminController {

    private final AdminService adminService;

    @GetMapping("/users")
    @Operation(summary = "List users", description = "Paginated user directory with meeting counts and search filter")
    public ResponseEntity<PagedResponse<AdminDtos.AdminUserDto>> listUsers(
            Authentication authentication,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String search) {
        adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        return ResponseEntity.ok(adminService.listUsers(page, size, search));
    }

    @GetMapping("/meetings")
    @Operation(summary = "List meetings", description = "Paginated global meetings directory with status and search filters")
    public ResponseEntity<PagedResponse<AdminDtos.AdminMeetingDto>> listMeetings(
            Authentication authentication,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) Meeting.Status status,
            @RequestParam(required = false) String search) {
        adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        return ResponseEntity.ok(adminService.listMeetings(page, size, status, search));
    }

    @PostMapping("/users/{id}/ban")
    @Operation(summary = "Ban user", description = "Marks a user account as banned and revokes active refresh tokens")
    public ResponseEntity<AdminDtos.AdminUserDto> banUser(
            Authentication authentication,
            @PathVariable Long id) {
        User admin = adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        return ResponseEntity.ok(adminService.setBanStatus(admin.getId(), id, true));
    }

    @PostMapping("/users/{id}/unban")
    @Operation(summary = "Unban user", description = "Restores access to a previously banned user account")
    public ResponseEntity<AdminDtos.AdminUserDto> unbanUser(
            Authentication authentication,
            @PathVariable Long id) {
        User admin = adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        return ResponseEntity.ok(adminService.setBanStatus(admin.getId(), id, false));
    }

    @DeleteMapping("/meetings/{id}")
    @Operation(summary = "Delete meeting", description = "Force-deletes any meeting record regardless of status")
    public ResponseEntity<Void> deleteMeeting(
            Authentication authentication,
            @PathVariable Long id) {
        adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        adminService.deleteMeeting(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/stats")
    @Operation(summary = "System statistics", description = "Returns aggregate counts of users, meetings, recordings, and participants")
    public ResponseEntity<AdminDtos.AdminStatsDto> getStats(Authentication authentication) {
        adminService.requireAdmin(SecurityUtils.extractUserId(authentication));
        return ResponseEntity.ok(adminService.getStats());
    }
}
