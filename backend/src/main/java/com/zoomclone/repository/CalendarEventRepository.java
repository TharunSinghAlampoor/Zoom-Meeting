package com.zoomclone.repository;

import com.zoomclone.entity.CalendarEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

public interface CalendarEventRepository extends JpaRepository<CalendarEvent, Long> {

    @Query("""
            SELECT e FROM CalendarEvent e
            JOIN FETCH e.user u
            WHERE u.id = :userId
              AND (:start IS NULL OR e.endTime >= :start)
              AND (:end IS NULL OR e.startTime <= :end)
            ORDER BY e.startTime ASC, e.id ASC
            """)
    List<CalendarEvent> findForUserInRange(
            @Param("userId") Long userId,
            @Param("start") Instant start,
            @Param("end") Instant end);
}
