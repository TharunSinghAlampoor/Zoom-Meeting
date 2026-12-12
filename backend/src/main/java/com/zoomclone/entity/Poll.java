package com.zoomclone.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "polls")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Poll {

    public enum Type {
        SINGLE_CHOICE,
        MULTIPLE_CHOICE
    }

    public enum Status {
        DRAFT,
        LIVE,
        LAUNCHED,
        ENDED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @Column(name = "created_by_participant_id")
    private Long createdByParticipantId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by")
    private User createdBy;

    @Column(nullable = false, length = 500)
    private String question;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private Type type = Type.SINGLE_CHOICE;

    @Column(name = "allow_multiple", nullable = false)
    @Builder.Default
    private boolean allowMultiple = false;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private Status status = Status.DRAFT;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "launched_at")
    private Instant launchedAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    public boolean isLaunchedOrLive() {
        return status == Status.LAUNCHED || status == Status.LIVE;
    }

    public boolean isMultipleChoice() {
        return type == Type.MULTIPLE_CHOICE || allowMultiple;
    }

    @PrePersist
    protected void onCreate() {
        if (this.createdAt == null) {
            this.createdAt = Instant.now();
        }
        if (this.type == null) {
            this.type = this.allowMultiple ? Type.MULTIPLE_CHOICE : Type.SINGLE_CHOICE;
        }
        if (this.type == Type.MULTIPLE_CHOICE) {
            this.allowMultiple = true;
        }
        if (this.isLaunchedOrLive() && this.launchedAt == null) {
            this.launchedAt = this.createdAt;
        }
    }
}
