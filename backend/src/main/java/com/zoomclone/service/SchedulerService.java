package com.zoomclone.service;

import com.zoomclone.dto.SchedulerDtos;
import com.zoomclone.entity.SchedulerBooking;
import com.zoomclone.entity.SchedulerBookingPage;
import com.zoomclone.entity.User;
import com.zoomclone.repository.SchedulerBookingPageRepository;
import com.zoomclone.repository.SchedulerBookingRepository;
import com.zoomclone.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class SchedulerService {

    private static final int DEFAULT_DURATION_MINUTES = 30;

    private final SchedulerBookingPageRepository bookingPageRepository;
    private final SchedulerBookingRepository bookingRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public List<SchedulerDtos.BookingPageDto> listPages(Long userId) {
        return bookingPageRepository.findByUserIdOrderByCreatedAtDescIdDesc(userId)
                .stream()
                .map(SchedulerDtos.BookingPageDto::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public SchedulerDtos.BookingPageDto getPublicPageBySlug(String slug) {
        if (slug == null || slug.isBlank()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page not found");
        }
        SchedulerBookingPage page = bookingPageRepository.findBySlugIgnoreCase(slug.trim())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page not found"));
        if (!page.isActive()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page is inactive");
        }
        return SchedulerDtos.BookingPageDto.from(page);
    }

    @Transactional
    public SchedulerDtos.BookingPageDto createPage(
            Long userId,
            SchedulerDtos.CreateBookingPageRequest request) {
        User owner = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        String resolvedSlug = resolveUniqueSlug(request.getTitle(), request.getSlug());

        SchedulerBookingPage page = SchedulerBookingPage.builder()
                .user(owner)
                .title(request.getTitle().trim())
                .slug(resolvedSlug)
                .durationMinutes(request.getDurationMinutes() != null
                        ? request.getDurationMinutes()
                        : DEFAULT_DURATION_MINUTES)
                .isActive(request.getActive() == null || Boolean.TRUE.equals(request.getActive()))
                .build();

        return SchedulerDtos.BookingPageDto.from(bookingPageRepository.save(page));
    }

    @Transactional(readOnly = true)
    public List<SchedulerDtos.BookingDto> listBookings(Long userId, Long pageId) {
        if (pageId != null) {
            SchedulerBookingPage page = bookingPageRepository.findByIdWithUser(pageId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page not found"));
            if (!page.getUser().getId().equals(userId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not own this booking page");
            }
        }

        return bookingRepository.findForOwner(userId, pageId)
                .stream()
                .map(SchedulerDtos.BookingDto::from)
                .toList();
    }

    @Transactional
    public SchedulerDtos.BookingDto createBooking(SchedulerDtos.CreateBookingRequest request) {
        SchedulerBookingPage page = resolveTargetPage(request);
        if (!page.isActive()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Booking page is not active");
        }

        if (request.getStartTime().isBefore(Instant.now().minusSeconds(60))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Booking slot cannot be in the past");
        }

        boolean slotTaken = bookingRepository.existsByBookingPageIdAndStartTimeAndStatus(
                page.getId(),
                request.getStartTime(),
                SchedulerBooking.Status.CONFIRMED);
        if (slotTaken) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Selected time slot is already booked");
        }

        SchedulerBooking booking = SchedulerBooking.builder()
                .bookingPage(page)
                .clientName(request.getClientName().trim())
                .clientEmail(request.getClientEmail().trim().toLowerCase(Locale.ROOT))
                .startTime(request.getStartTime())
                .status(SchedulerBooking.Status.CONFIRMED)
                .build();

        return SchedulerDtos.BookingDto.from(bookingRepository.save(booking));
    }

    private SchedulerBookingPage resolveTargetPage(SchedulerDtos.CreateBookingRequest request) {
        if (request.getBookingPageId() != null) {
            return bookingPageRepository.findByIdWithUser(request.getBookingPageId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page not found"));
        }
        if (request.getSlug() != null && !request.getSlug().isBlank()) {
            return bookingPageRepository.findBySlugIgnoreCase(request.getSlug().trim())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking page not found"));
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Either bookingPageId or slug is required");
    }

    private String resolveUniqueSlug(String title, String requestedSlug) {
        if (requestedSlug != null && !requestedSlug.isBlank()) {
            String normalized = requestedSlug.trim().toLowerCase(Locale.ROOT);
            if (bookingPageRepository.existsBySlugIgnoreCase(normalized)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Booking page slug already exists");
            }
            return normalized;
        }

        String base = title.trim()
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (base.isEmpty()) {
            base = "booking";
        }
        if (base.length() > 90) {
            base = base.substring(0, 90);
        }

        String candidate = base;
        if (bookingPageRepository.existsBySlugIgnoreCase(candidate)) {
            candidate = base + "-" + UUID.randomUUID().toString().substring(0, 6);
        }
        return candidate;
    }
}
