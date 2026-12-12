package com.zoomclone.controller;

import com.zoomclone.dto.SearchDtos;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.SearchService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/search")
@RequiredArgsConstructor
@Tag(name = "Global Search", description = "Unified dashboard search across meetings, calendar events, chat channels, and Hub assets")
public class SearchController {

    private final SearchService searchService;

    @GetMapping
    @Operation(summary = "Search workspace items")
    public ResponseEntity<SearchDtos.GlobalSearchResponse> search(
            Authentication authentication,
            @RequestParam(name = "q", defaultValue = "") String query) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(searchService.searchAll(userId, query));
    }
}
