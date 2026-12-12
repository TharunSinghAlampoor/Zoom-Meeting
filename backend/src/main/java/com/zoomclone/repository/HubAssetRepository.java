package com.zoomclone.repository;

import com.zoomclone.entity.HubAsset;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface HubAssetRepository extends JpaRepository<HubAsset, Long> {

    @Query("""
            SELECT h FROM HubAsset h
            JOIN FETCH h.user u
            WHERE u.id = :userId
              AND (:type IS NULL OR h.type = :type)
            ORDER BY h.updatedAt DESC, h.id DESC
            """)
    List<HubAsset> findForUserByOptionalType(
            @Param("userId") Long userId,
            @Param("type") HubAsset.AssetType type);

    @Query("SELECT h FROM HubAsset h JOIN FETCH h.user WHERE h.id = :id")
    Optional<HubAsset> findByIdWithUser(@Param("id") Long id);
}
