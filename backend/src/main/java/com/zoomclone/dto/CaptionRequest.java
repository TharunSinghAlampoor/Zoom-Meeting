package com.zoomclone.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CaptionRequest {

    @NotBlank(message = "Caption text is required")
    @Size(max = 1000, message = "Caption text is too long")
    private String text;

    private boolean isFinal = true;
}
