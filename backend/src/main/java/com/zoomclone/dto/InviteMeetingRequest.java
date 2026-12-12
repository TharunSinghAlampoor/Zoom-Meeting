package com.zoomclone.dto;

import jakarta.validation.constraints.NotEmpty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class InviteMeetingRequest {

    @NotEmpty(message = "Provide at least one email address")
    private List<String> emails;
}
