package com.zoomclone.service;

import com.zoomclone.dto.HubDtos;
import com.zoomclone.entity.HubAsset;
import com.zoomclone.entity.User;
import com.zoomclone.repository.HubAssetRepository;
import com.zoomclone.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Service
@RequiredArgsConstructor
public class HubService {

    private final HubAssetRepository hubAssetRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public List<HubDtos.HubAssetDto> listAssets(Long userId, HubAsset.AssetType type) {
        return hubAssetRepository.findForUserByOptionalType(userId, type)
                .stream()
                .map(HubDtos.HubAssetDto::from)
                .toList();
    }

    @Transactional
    public HubDtos.HubAssetDto createAsset(Long userId, HubDtos.CreateHubAssetRequest request) {
        User owner = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        HubAsset asset = HubAsset.builder()
                .user(owner)
                .title(request.getTitle().trim())
                .type(request.getType())
                .contentJson(request.getContentJson())
                .fileUrl(trimToNull(request.getFileUrl()))
                .build();

        return HubDtos.HubAssetDto.from(hubAssetRepository.save(asset));
    }

    @Transactional(readOnly = true)
    public HubDtos.HubAssetDto getAsset(Long userId, Long assetId) {
        return HubDtos.HubAssetDto.from(findOwnedAsset(userId, assetId));
    }

    @Transactional
    public HubDtos.HubAssetDto updateAsset(
            Long userId,
            Long assetId,
            HubDtos.UpdateHubAssetRequest request) {
        HubAsset asset = findOwnedAsset(userId, assetId);

        if (request.getTitle() != null) {
            if (request.getTitle().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Asset title cannot be blank");
            }
            asset.setTitle(request.getTitle().trim());
        }
        if (request.getType() != null) {
            asset.setType(request.getType());
        }
        if (request.getContentJson() != null) {
            asset.setContentJson(request.getContentJson());
        }
        if (request.getFileUrl() != null) {
            asset.setFileUrl(trimToNull(request.getFileUrl()));
        }

        return HubDtos.HubAssetDto.from(hubAssetRepository.save(asset));
    }

    @Transactional
    public void deleteAsset(Long userId, Long assetId) {
        HubAsset asset = findOwnedAsset(userId, assetId);
        hubAssetRepository.delete(asset);
    }

    private HubAsset findOwnedAsset(Long userId, Long assetId) {
        HubAsset asset = hubAssetRepository.findByIdWithUser(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hub asset not found"));
        if (!asset.getUser().getId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not own this hub asset");
        }
        return asset;
    }

    private static String trimToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
