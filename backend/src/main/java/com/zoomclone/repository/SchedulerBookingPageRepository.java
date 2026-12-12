package com.zoomclone.repository;

import com.zoomclone.entity.SchedulerBookingPage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface SchedulerBookingPageRepository extends JpaRepository<SchedulerBookingPage, Long> {

    @Query("""
            SELECT p FROM SchedulerBookingPage p
            JOIN FETCH p.user u
            WHERE u.id = :userId
            ORDER BY p.createdAt DESC, p.id DESC
            """)
    List<SchedulerBookingPage> findByUserIdOrderByCreatedAtDescIdDesc(@Param("userId") Long userId);

    @Query("SELECT p FROM SchedulerBookingPage p JOIN FETCH p.user WHERE LOWER(p.slug) = LOWER(:slug)")
    Optional<SchedulerBookingPage> findBySlugIgnoreCase(@Param("slug") String slug);

    @Query("SELECT p FROM SchedulerBookingPage p JOIN FETCH p.user WHERE p.id = :id")
    Optional<SchedulerBookingPage> findByIdWithUser(@Param("id") Long id);

    boolean existsBySlugIgnoreCase(String slug);
}
