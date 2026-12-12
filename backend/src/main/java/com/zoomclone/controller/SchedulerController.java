package com.zoomclone.controller;

import com.zoomclone.dto.SchedulerDtos;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.SchedulerService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/scheduler")
@RequiredArgsConstructor
@Tag(name = "Scheduler", description = "Booking pages for hosts and public time-slot reservation for clients")
public class SchedulerController {

    private final SchedulerService schedulerService;

    @GetMapping("/pages")
    @Operation(summary = "List booking pages", description = "Lists scheduling pages owned by the authenticated user")
    public ResponseEntity<List<SchedulerDtos.BookingPageDto>> listPages(Authentication authentication) {
        return ResponseEntity.ok(schedulerService.listPages(SecurityUtils.extractUserId(authentication)));
    }

    @PostMapping("/pages")
    @Operation(summary = "Create booking page", description = "Creates a new scheduling link/page")
    public ResponseEntity<SchedulerDtos.BookingPageDto> createPage(
            Authentication authentication,
            @Valid @RequestBody SchedulerDtos.CreateBookingPageRequest request) {
        SchedulerDtos.BookingPageDto created =
                schedulerService.createPage(SecurityUtils.extractUserId(authentication), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/bookings")
    @Operation(summary = "List bookings", description = "Lists client reservations across the authenticated user's booking pages")
    public ResponseEntity<List<SchedulerDtos.BookingDto>> listBookings(
            Authentication authentication,
            @RequestParam(required = false) Long pageId) {
        return ResponseEntity.ok(schedulerService.listBookings(SecurityUtils.extractUserId(authentication), pageId));
    }

    @GetMapping("/public/{slug}")
    @Operation(summary = "Get public booking page", description = "Loads an active public scheduling page by slug")
    public ResponseEntity<SchedulerDtos.BookingPageDto> getPublicPage(@PathVariable String slug) {
        return ResponseEntity.ok(schedulerService.getPublicPageBySlug(slug));
    }

    @PostMapping("/bookings")
    @Operation(summary = "Book time slot (Public)", description = "Allows anonymous clients to confirm a booking on an active booking page")
    public ResponseEntity<SchedulerDtos.BookingDto> createBooking(
            @Valid @RequestBody SchedulerDtos.CreateBookingRequest request) {
        SchedulerDtos.BookingDto created = schedulerService.createBooking(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }
}
