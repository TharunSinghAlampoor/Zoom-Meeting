package com.zoomclone.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SignalMessage {

    @NotBlank(message = "Signal type is required")
    private String type;

    @NotNull(message = "Target participant ID is required")
    private Long targetId;

    private Long fromId;

    private JsonNode data;
}
