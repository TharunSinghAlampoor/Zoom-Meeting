package com.zoomclone.repository;

import com.zoomclone.entity.SchedulerBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

public interface SchedulerBookingRepository extends JpaRepository<SchedulerBooking, Long> {

    @Query("""
            SELECT b FROM SchedulerBooking b
            JOIN FETCH b.bookingPage p
            JOIN FETCH p.user u
            WHERE u.id = :userId
              AND (:pageId IS NULL OR p.id = :pageId)
            ORDER BY b.startTime ASC, b.id ASC
            """)
    List<SchedulerBooking> findForOwner(
            @Param("userId") Long userId,
            @Param("pageId") Long pageId);

    boolean existsByBookingPageIdAndStartTimeAndStatus(
            Long bookingPageId,
            Instant startTime,
            SchedulerBooking.Status status);
}
