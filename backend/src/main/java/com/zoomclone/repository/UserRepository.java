package com.zoomclone.repository;

import com.zoomclone.entity.User;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    long countByIsBannedTrue();

    @Query(
            value = """
                    SELECT u FROM User u
                    WHERE (:q IS NULL
                           OR LOWER(u.name) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(u.email) LIKE LOWER(CONCAT('%', :q, '%')))
                    ORDER BY u.createdAt DESC, u.id DESC
                    """,
            countQuery = """
                    SELECT COUNT(u) FROM User u
                    WHERE (:q IS NULL
                           OR LOWER(u.name) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(u.email) LIKE LOWER(CONCAT('%', :q, '%')))
                    """
    )
    Page<User> searchAdminUsers(@Param("q") String q, Pageable pageable);
}
