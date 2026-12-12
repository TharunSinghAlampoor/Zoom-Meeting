package com.zoomclone.service;

import com.zoomclone.dto.HubDtos;
import com.zoomclone.entity.HubAsset;
import com.zoomclone.entity.User;
import com.zoomclone.repository.HubAssetRepository;
import com.zoomclone.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class HubServiceTest {

    @Mock
    private HubAssetRepository hubAssetRepository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private HubService hubService;

    @Test
    void createAndListAssets_persistsWithTypeFilter() {
        User owner = User.builder().id(12L).name("Bob").email("bob@example.com").build();
        HubDtos.CreateHubAssetRequest request = HubDtos.CreateHubAssetRequest.builder()
                .title("Architecture Sketch")
                .type(HubAsset.AssetType.WHITEBOARD)
                .contentJson("{\"shapes\":[]}")
                .build();

        when(userRepository.findById(12L)).thenReturn(Optional.of(owner));
        when(hubAssetRepository.save(any(HubAsset.class))).thenAnswer(inv -> {
            HubAsset saved = inv.getArgument(0);
            saved.setId(101L);
            saved.setCreatedAt(Instant.now());
            saved.setUpdatedAt(Instant.now());
            return saved;
        });

        HubDtos.HubAssetDto created = hubService.createAsset(12L, request);
        assertEquals(101L, created.getId());
        assertEquals(HubAsset.AssetType.WHITEBOARD, created.getType());

        when(hubAssetRepository.findForUserByOptionalType(12L, HubAsset.AssetType.WHITEBOARD))
                .thenReturn(List.of(HubAsset.builder()
                        .id(101L)
                        .user(owner)
                        .title("Architecture Sketch")
                        .type(HubAsset.AssetType.WHITEBOARD)
                        .contentJson("{\"shapes\":[]}")
                        .build()));

        List<HubDtos.HubAssetDto> filtered = hubService.listAssets(12L, HubAsset.AssetType.WHITEBOARD);
        assertEquals(1, filtered.size());
        assertEquals("Architecture Sketch", filtered.get(0).getTitle());
    }

    @Test
    void updateAndDeleteAsset_enforcesOwnership() {
        User owner = User.builder().id(12L).name("Bob").email("bob@example.com").build();
        HubAsset existing = HubAsset.builder()
                .id(202L)
                .user(owner)
                .title("Sprint Notes")
                .type(HubAsset.AssetType.NOTES)
                .contentJson("{\"text\":\"v1\"}")
                .build();
        when(hubAssetRepository.findByIdWithUser(202L)).thenReturn(Optional.of(existing));

        ResponseStatusException forbiddenGet = assertThrows(
                ResponseStatusException.class,
                () -> hubService.getAsset(99L, 202L));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenGet.getStatusCode());

        HubDtos.UpdateHubAssetRequest updateReq = HubDtos.UpdateHubAssetRequest.builder()
                .title("Sprint Notes v2")
                .contentJson("{\"text\":\"v2\"}")
                .build();
        when(hubAssetRepository.save(any(HubAsset.class))).thenAnswer(inv -> inv.getArgument(0));

        HubDtos.HubAssetDto updated = hubService.updateAsset(12L, 202L, updateReq);
        assertEquals("Sprint Notes v2", updated.getTitle());
        assertEquals("{\"text\":\"v2\"}", updated.getContentJson());

        ResponseStatusException forbiddenDelete = assertThrows(
                ResponseStatusException.class,
                () -> hubService.deleteAsset(99L, 202L));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenDelete.getStatusCode());
        verify(hubAssetRepository, never()).delete(any());

        hubService.deleteAsset(12L, 202L);
        verify(hubAssetRepository).delete(existing);
    }
}
