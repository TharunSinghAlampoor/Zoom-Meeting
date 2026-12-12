package com.zoomclone.service;

import com.zoomclone.dto.SchedulerDtos;
import com.zoomclone.entity.SchedulerBooking;
import com.zoomclone.entity.SchedulerBookingPage;
import com.zoomclone.entity.User;
import com.zoomclone.repository.SchedulerBookingPageRepository;
import com.zoomclone.repository.SchedulerBookingRepository;
import com.zoomclone.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SchedulerServiceTest {

    @Mock
    private SchedulerBookingPageRepository bookingPageRepository;

    @Mock
    private SchedulerBookingRepository bookingRepository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private SchedulerService schedulerService;

    @Test
    void createPage_generatesSlugAndRejectsDuplicateExplicitSlug() {
        User owner = User.builder().id(5L).name("Host").email("host@example.com").build();
        when(userRepository.findById(5L)).thenReturn(Optional.of(owner));
        when(bookingPageRepository.existsBySlugIgnoreCase("coffee-chat")).thenReturn(false);
        when(bookingPageRepository.save(any(SchedulerBookingPage.class))).thenAnswer(inv -> {
            SchedulerBookingPage page = inv.getArgument(0);
            page.setId(31L);
            return page;
        });

        SchedulerDtos.BookingPageDto created = schedulerService.createPage(5L,
                SchedulerDtos.CreateBookingPageRequest.builder()
                        .title("Coffee Chat")
                        .durationMinutes(15)
                        .build());

        assertEquals("coffee-chat", created.getSlug());
        assertEquals(15, created.getDurationMinutes());
        assertTrue(created.isActive());

        when(bookingPageRepository.existsBySlugIgnoreCase("taken-slug")).thenReturn(true);
        ResponseStatusException conflict = assertThrows(
                ResponseStatusException.class,
                () -> schedulerService.createPage(5L, SchedulerDtos.CreateBookingPageRequest.builder()
                        .title("Another")
                        .slug("taken-slug")
                        .build()));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());
    }

    @Test
    void createBooking_allowsPublicSlotAndGuardsInactiveOrDoubleBooked() {
        User owner = User.builder().id(5L).name("Host").email("host@example.com").build();
        SchedulerBookingPage activePage = SchedulerBookingPage.builder()
                .id(40L)
                .user(owner)
                .title("30 Min Intro")
                .slug("30-min-intro")
                .durationMinutes(30)
                .isActive(true)
                .build();
        Instant slot = Instant.now().plus(3, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);

        when(bookingPageRepository.findBySlugIgnoreCase("30-min-intro")).thenReturn(Optional.of(activePage));
        when(bookingRepository.existsByBookingPageIdAndStartTimeAndStatus(
                40L, slot, SchedulerBooking.Status.CONFIRMED)).thenReturn(false);
        when(bookingRepository.save(any(SchedulerBooking.class))).thenAnswer(inv -> {
            SchedulerBooking booking = inv.getArgument(0);
            booking.setId(700L);
            booking.setCreatedAt(Instant.now());
            return booking;
        });

        SchedulerDtos.BookingDto booking = schedulerService.createBooking(SchedulerDtos.CreateBookingRequest.builder()
                .slug("30-min-intro")
                .clientName("Jane Client")
                .clientEmail("JANE@EXAMPLE.COM")
                .startTime(slot)
                .build());

        assertEquals(700L, booking.getId());
        assertEquals("jane@example.com", booking.getClientEmail());
        assertEquals(SchedulerBooking.Status.CONFIRMED, booking.getStatus());

        when(bookingRepository.existsByBookingPageIdAndStartTimeAndStatus(
                40L, slot, SchedulerBooking.Status.CONFIRMED)).thenReturn(true);
        ResponseStatusException slotConflict = assertThrows(
                ResponseStatusException.class,
                () -> schedulerService.createBooking(SchedulerDtos.CreateBookingRequest.builder()
                        .slug("30-min-intro")
                        .clientName("Other")
                        .clientEmail("other@example.com")
                        .startTime(slot)
                        .build()));
        assertEquals(HttpStatus.CONFLICT, slotConflict.getStatusCode());

        activePage.setActive(false);
        ResponseStatusException inactiveErr = assertThrows(
                ResponseStatusException.class,
                () -> schedulerService.createBooking(SchedulerDtos.CreateBookingRequest.builder()
                        .slug("30-min-intro")
                        .clientName("Other")
                        .clientEmail("other@example.com")
                        .startTime(slot)
                        .build()));
        assertEquals(HttpStatus.BAD_REQUEST, inactiveErr.getStatusCode());
    }

    @Test
    void listBookings_verifiesPageOwnershipWhenFiltered() {
        User owner = User.builder().id(5L).name("Host").email("host@example.com").build();
        SchedulerBookingPage page = SchedulerBookingPage.builder().id(40L).user(owner).build();
        when(bookingPageRepository.findByIdWithUser(40L)).thenReturn(Optional.of(page));
        when(bookingRepository.findForOwner(5L, 40L)).thenReturn(List.of());

        assertEquals(0, schedulerService.listBookings(5L, 40L).size());

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> schedulerService.listBookings(999L, 40L));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
    }

    @Test
    void createBooking_pastStartTime_throwsBadRequest() {
        User owner = User.builder().id(5L).name("Host").email("host@example.com").build();
        SchedulerBookingPage activePage = SchedulerBookingPage.builder()
                .id(40L)
                .user(owner)
                .slug("30-min-intro")
                .isActive(true)
                .build();
        when(bookingPageRepository.findBySlugIgnoreCase("30-min-intro")).thenReturn(Optional.of(activePage));

        ResponseStatusException err = assertThrows(
                ResponseStatusException.class,
                () -> schedulerService.createBooking(SchedulerDtos.CreateBookingRequest.builder()
                        .slug("30-min-intro")
                        .clientName("Late Client")
                        .clientEmail("late@example.com")
                        .startTime(Instant.now().minus(1, ChronoUnit.HOURS))
                        .build()));
        assertEquals(HttpStatus.BAD_REQUEST, err.getStatusCode());
    }
}
