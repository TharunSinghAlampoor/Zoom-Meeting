package com.zoomclone.controller;

import com.zoomclone.dto.HubDtos;
import com.zoomclone.entity.HubAsset;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.HubService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/hub/assets")
@RequiredArgsConstructor
@Tag(name = "Hub & Notes", description = "Workplace docs, notes, spreadsheets, whiteboards, data tables, and clips")
public class HubController {

    private final HubService hubService;

    @GetMapping
    @Operation(summary = "List hub assets", description = "Lists user documents, notes, whiteboards, spreadsheets, data tables, and clips")
    public ResponseEntity<List<HubDtos.HubAssetDto>> listAssets(
            Authentication authentication,
            @RequestParam(required = false) HubAsset.AssetType type) {
        return ResponseEntity.ok(hubService.listAssets(SecurityUtils.extractUserId(authentication), type));
    }

    @PostMapping
    @Operation(summary = "Create hub asset", description = "Creates a new Hub document, whiteboard, notes, spreadsheet, or clip")
    public ResponseEntity<HubDtos.HubAssetDto> createAsset(
            Authentication authentication,
            @Valid @RequestBody HubDtos.CreateHubAssetRequest request) {
        HubDtos.HubAssetDto created = hubService.createAsset(SecurityUtils.extractUserId(authentication), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get hub asset", description = "Retrieves a single owned hub asset")
    public ResponseEntity<HubDtos.HubAssetDto> getAsset(
            Authentication authentication,
            @PathVariable Long id) {
        return ResponseEntity.ok(hubService.getAsset(SecurityUtils.extractUserId(authentication), id));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update hub asset", description = "Updates title, type, content JSON, or clip URL of an owned hub asset")
    public ResponseEntity<HubDtos.HubAssetDto> updateAsset(
            Authentication authentication,
            @PathVariable Long id,
            @Valid @RequestBody HubDtos.UpdateHubAssetRequest request) {
        return ResponseEntity.ok(hubService.updateAsset(SecurityUtils.extractUserId(authentication), id, request));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete hub asset", description = "Deletes an owned hub asset")
    public ResponseEntity<Void> deleteAsset(
            Authentication authentication,
            @PathVariable Long id) {
        hubService.deleteAsset(SecurityUtils.extractUserId(authentication), id);
        return ResponseEntity.noContent().build();
    }
}
