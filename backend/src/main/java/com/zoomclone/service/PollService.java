package com.zoomclone.service;

import com.zoomclone.dto.PollDtos;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Poll;
import com.zoomclone.entity.PollOption;
import com.zoomclone.entity.PollVote;
import com.zoomclone.entity.User;
import com.zoomclone.repository.PollOptionRepository;
import com.zoomclone.repository.PollRepository;
import com.zoomclone.repository.PollVoteRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.MeetingAccessHelper;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Manages single- and multiple-choice meeting polls, vote validation & upsert,
 * live WebSocket telemetry (/topic/room/{code}/poll & /topic/room/{code}),
 * host-detailed results, and CSV export.
 */
@Service
@RequiredArgsConstructor
public class PollService {

    private final PollRepository pollRepository;
    private final PollOptionRepository pollOptionRepository;
    private final PollVoteRepository pollVoteRepository;
    private final UserRepository userRepository;
    private final RoomEventPublisher roomEventPublisher;

    @Transactional(readOnly = true)
    public String getMeetingCodeForPoll(Long pollId) {
        return pollRepository.findMeetingCodeById(pollId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Poll not found"));
    }

    @Transactional(readOnly = true)
    public List<PollDtos.PollDto> listPolls(Meeting meeting, Long viewerParticipantId) {
        List<Poll> polls = pollRepository.findByMeetingIdOrderByCreatedAtDescIdDesc(meeting.getId());
        if (polls.isEmpty()) {
            return List.of();
        }
        List<Long> pollIds = polls.stream().map(Poll::getId).toList();
        List<PollOption> allOptions = pollOptionRepository.findByPollIdInOrderByPollIdAscOptionIndexAsc(pollIds);
        List<PollVote> allVotes = pollVoteRepository.findByPollIdIn(pollIds);

        return polls.stream()
                .map(p -> toDto(p, allOptions, allVotes, viewerParticipantId))
                .toList();
    }

    @Transactional
    public PollDtos.PollDto createPoll(
            MeetingAccessHelper.CallerContext host,
            PollDtos.CreateRequest request) {
        Poll.Type resolvedType = request.getType() != null
                ? request.getType()
                : (request.isAllowMultiple() ? Poll.Type.MULTIPLE_CHOICE : Poll.Type.SINGLE_CHOICE);
        boolean allowMultiple = resolvedType == Poll.Type.MULTIPLE_CHOICE;
        boolean launchNow = request.isLaunchImmediately();
        Instant now = Instant.now();

        User creator = host.userId() != null
                ? userRepository.findById(host.userId()).orElse(null)
                : null;

        Poll saved = pollRepository.save(Poll.builder()
                .meeting(host.meeting())
                .createdByParticipantId(host.participantId())
                .createdBy(creator)
                .question(request.getQuestion().trim())
                .type(resolvedType)
                .allowMultiple(allowMultiple)
                .status(launchNow ? Poll.Status.LAUNCHED : Poll.Status.DRAFT)
                .launchedAt(launchNow ? now : null)
                .build());

        List<PollOption> savedOptions = new ArrayList<>();
        for (int i = 0; i < request.getOptions().size(); i++) {
            savedOptions.add(pollOptionRepository.save(PollOption.builder()
                    .poll(saved)
                    .optionIndex(i)
                    .optionText(request.getOptions().get(i).trim())
                    .build()));
        }

        PollDtos.PollDto dto = toDto(saved, savedOptions, List.of(), host.participantId());
        if (saved.isLaunchedOrLive()) {
            publishPollLifecycle(
                    host.meeting().getMeetingCode(),
                    "poll_launched",
                    host.participantId(),
                    callerDisplayName(host),
                    toDto(saved, savedOptions, List.of(), null));
        }
        return dto;
    }

    @Transactional
    public PollDtos.PollDto launchPoll(MeetingAccessHelper.CallerContext host, Long pollId) {
        Poll poll = requirePoll(host.meeting(), pollId);
        if (poll.getStatus() == Poll.Status.ENDED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Ended poll cannot be relaunched");
        }
        poll.setStatus(Poll.Status.LAUNCHED);
        if (poll.getLaunchedAt() == null) {
            poll.setLaunchedAt(Instant.now());
        }
        pollRepository.save(poll);

        PollDtos.PollDto publicDto = buildSinglePollDto(poll, null);
        publishPollLifecycle(
                host.meeting().getMeetingCode(),
                "poll_launched",
                host.participantId(),
                callerDisplayName(host),
                publicDto);
        return buildSinglePollDto(poll, host.participantId());
    }

    @Transactional
    public PollDtos.PollDto submitVote(
            MeetingAccessHelper.CallerContext caller,
            Long pollId,
            PollDtos.VoteRequest request) {
        return submitVote(caller, pollId, request != null ? request.resolveOptionIds() : List.of());
    }

    @Transactional
    public PollDtos.PollDto submitVote(
            MeetingAccessHelper.CallerContext caller,
            Long pollId,
            List<Long> optionIds) {
        MeetingParticipant participant = caller.participant();
        if (participant == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Join the room to submit votes");
        }
        Poll poll = requirePoll(caller.meeting(), pollId);
        if (!poll.isLaunchedOrLive()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Poll is not currently live");
        }
        if (optionIds == null || optionIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select at least one option");
        }

        Set<Long> incomingSet = new LinkedHashSet<>(optionIds);
        if (incomingSet.size() != optionIds.size()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Duplicate option selected in vote");
        }
        if (!poll.isMultipleChoice() && incomingSet.size() > 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only one option allowed for this poll");
        }

        List<PollOption> validOptions = pollOptionRepository.findByPollIdOrderByOptionIndexAsc(poll.getId());
        Map<Long, PollOption> optionMap = new HashMap<>();
        validOptions.forEach(opt -> optionMap.put(opt.getId(), opt));

        for (Long id : incomingSet) {
            if (!optionMap.containsKey(id)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid poll option: " + id);
            }
        }

        List<PollVote> existingVotes = pollVoteRepository.findByPollIdAndParticipantId(poll.getId(), participant.getId());
        Set<Long> previousOptionIds = existingVotes.stream()
                .map(v -> v.getOption().getId())
                .collect(Collectors.toSet());
        if (!previousOptionIds.isEmpty() && previousOptionIds.equals(incomingSet)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Duplicate vote: you have already submitted this vote");
        }

        if (!existingVotes.isEmpty()) {
            pollVoteRepository.deleteByPollIdAndParticipantId(poll.getId(), participant.getId());
            pollVoteRepository.flush();
        }
        for (Long id : incomingSet) {
            pollVoteRepository.save(PollVote.builder()
                    .poll(poll)
                    .option(optionMap.get(id))
                    .participant(participant)
                    .build());
        }

        PollDtos.PollDto publicDto = buildSinglePollDto(poll, null);
        publishPollLifecycle(
                caller.meeting().getMeetingCode(),
                "poll_update",
                participant.getId(),
                participant.getDisplayName(),
                publicDto);
        return buildSinglePollDto(poll, participant.getId());
    }

    @Transactional
    public PollDtos.PollDto endPoll(MeetingAccessHelper.CallerContext host, Long pollId) {
        Poll poll = requirePoll(host.meeting(), pollId);
        poll.setStatus(Poll.Status.ENDED);
        if (poll.getEndedAt() == null) {
            poll.setEndedAt(Instant.now());
        }
        pollRepository.save(poll);

        PollDtos.PollDto publicDto = buildSinglePollDto(poll, null);
        publishPollLifecycle(
                host.meeting().getMeetingCode(),
                "poll_ended",
                host.participantId(),
                callerDisplayName(host),
                publicDto);
        return buildSinglePollDto(poll, host.participantId());
    }

    @Transactional(readOnly = true)
    public PollDtos.PollResultsDto getResults(Meeting meeting, Long pollId, boolean includeVoters) {
        Poll poll = requirePoll(meeting, pollId);
        return buildResultsDto(poll, includeVoters);
    }

    @Transactional(readOnly = true)
    public PollDtos.PollResultsDto shareResults(MeetingAccessHelper.CallerContext host, Long pollId) {
        Poll poll = requirePoll(host.meeting(), pollId);
        if (poll.getStatus() != Poll.Status.ENDED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "End the poll before sharing results");
        }
        PollDtos.PollResultsDto publicResults = buildResultsDto(poll, false);
        publishPollLifecycle(
                host.meeting().getMeetingCode(),
                "poll_results_shared",
                host.participantId(),
                callerDisplayName(host),
                publicResults);
        return buildResultsDto(poll, true);
    }

    @Transactional(readOnly = true)
    public String exportCsv(Meeting meeting, Long pollId) {
        Poll poll = requirePoll(meeting, pollId);
        PollDtos.PollDto dto = buildSinglePollDto(poll, null);

        StringBuilder sb = new StringBuilder();
        sb.append("Poll ID,Question,Option,Votes,Share (%)\n");
        for (PollDtos.OptionDto opt : dto.getOptions()) {
            sb.append(poll.getId()).append(',')
                    .append(escapeCsv(poll.getQuestion())).append(',')
                    .append(escapeCsv(opt.getText())).append(',')
                    .append(opt.getVoteCount()).append(',')
                    .append(String.format("%.1f", opt.getPercentage())).append('\n');
        }
        return sb.toString();
    }

    private Poll requirePoll(Meeting meeting, Long pollId) {
        return pollRepository.findById(pollId)
                .filter(p -> p.getMeeting().getId().equals(meeting.getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Poll not found"));
    }

    private PollDtos.PollDto buildSinglePollDto(Poll poll, Long viewerParticipantId) {
        List<PollOption> options = pollOptionRepository.findByPollIdOrderByOptionIndexAsc(poll.getId());
        List<PollVote> votes = pollVoteRepository.findByPollIdIn(List.of(poll.getId()));
        return toDto(poll, options, votes, viewerParticipantId);
    }

    private PollDtos.PollResultsDto buildResultsDto(Poll poll, boolean includeVoters) {
        List<PollOption> options = pollOptionRepository.findByPollIdOrderByOptionIndexAsc(poll.getId());
        List<PollVote> votes = pollVoteRepository.findByPollIdIn(List.of(poll.getId()));

        Map<Long, List<String>> votersByOption = new LinkedHashMap<>();
        Map<Long, Long> counts = new HashMap<>();
        Set<Long> uniqueVoters = new HashSet<>();

        for (PollVote v : votes) {
            Long optId = v.getOption().getId();
            counts.merge(optId, 1L, Long::sum);
            uniqueVoters.add(v.getParticipant().getId());
            if (includeVoters) {
                votersByOption.computeIfAbsent(optId, k -> new ArrayList<>())
                        .add(v.getParticipant().getDisplayName());
            }
        }

        long totalVotes = counts.values().stream().mapToLong(Long::longValue).sum();
        List<PollDtos.OptionResultDto> optionResults = options.stream()
                .map(o -> {
                    long count = counts.getOrDefault(o.getId(), 0L);
                    return PollDtos.OptionResultDto.builder()
                            .id(o.getId())
                            .orderIndex(o.getOptionIndex())
                            .text(o.getOptionText())
                            .voteCount(count)
                            .percentage(roundPercentage(count, totalVotes))
                            .voters(includeVoters ? votersByOption.getOrDefault(o.getId(), List.of()) : null)
                            .build();
                })
                .toList();

        return PollDtos.PollResultsDto.builder()
                .pollId(poll.getId())
                .meetingCode(poll.getMeeting().getMeetingCode())
                .question(poll.getQuestion())
                .type(poll.getType() != null ? poll.getType()
                        : (poll.isAllowMultiple() ? Poll.Type.MULTIPLE_CHOICE : Poll.Type.SINGLE_CHOICE))
                .status(poll.getStatus())
                .totalVoters(uniqueVoters.size())
                .totalVotes(totalVotes)
                .options(optionResults)
                .createdAt(poll.getCreatedAt())
                .launchedAt(poll.getLaunchedAt())
                .endedAt(poll.getEndedAt())
                .build();
    }

    private PollDtos.PollDto toDto(
            Poll poll,
            List<PollOption> allOptions,
            List<PollVote> allVotes,
            Long viewerParticipantId) {
        List<PollOption> options = allOptions.stream()
                .filter(o -> o.getPoll().getId().equals(poll.getId()))
                .toList();
        List<PollVote> votes = allVotes.stream()
                .filter(v -> v.getPoll().getId().equals(poll.getId()))
                .toList();

        Map<Long, Long> counts = new HashMap<>();
        Set<Long> uniqueVoters = new HashSet<>();
        List<Long> mySelections = new ArrayList<>();

        for (PollVote v : votes) {
            counts.merge(v.getOption().getId(), 1L, Long::sum);
            uniqueVoters.add(v.getParticipant().getId());
            if (viewerParticipantId != null && viewerParticipantId.equals(v.getParticipant().getId())) {
                mySelections.add(v.getOption().getId());
            }
        }

        long totalVotes = counts.values().stream().mapToLong(Long::longValue).sum();
        List<PollDtos.OptionDto> optionDtos = options.stream()
                .map(o -> {
                    long count = counts.getOrDefault(o.getId(), 0L);
                    return PollDtos.OptionDto.builder()
                            .id(o.getId())
                            .optionIndex(o.getOptionIndex())
                            .orderIndex(o.getOptionIndex())
                            .text(o.getOptionText())
                            .voteCount(count)
                            .percentage(roundPercentage(count, totalVotes))
                            .build();
                })
                .toList();

        return PollDtos.PollDto.builder()
                .id(poll.getId())
                .meetingCode(poll.getMeeting().getMeetingCode())
                .question(poll.getQuestion())
                .type(poll.getType() != null ? poll.getType()
                        : (poll.isAllowMultiple() ? Poll.Type.MULTIPLE_CHOICE : Poll.Type.SINGLE_CHOICE))
                .allowMultiple(poll.isMultipleChoice())
                .status(poll.getStatus())
                .totalVoters(uniqueVoters.size())
                .totalVotes(totalVotes)
                .options(optionDtos)
                .mySelectedOptionIds(mySelections)
                .createdAt(poll.getCreatedAt())
                .launchedAt(poll.getLaunchedAt())
                .endedAt(poll.getEndedAt())
                .build();
    }

    private void publishPollLifecycle(
            String meetingCode,
            String pollTopicEventType,
            Long participantId,
            String displayName,
            Object payload) {
        roomEventPublisher.broadcastPollEvent(meetingCode, pollTopicEventType, participantId, displayName, payload);
        String roomTopicEventType = switch (pollTopicEventType) {
            case "poll_launched" -> "POLL_LAUNCHED";
            case "poll_update" -> "POLL_UPDATED";
            case "poll_ended" -> "POLL_ENDED";
            case "poll_results_shared" -> "POLL_RESULTS_SHARED";
            default -> pollTopicEventType.toUpperCase();
        };
        roomEventPublisher.broadcastRoomEvent(meetingCode, roomTopicEventType, participantId, displayName, payload);
    }

    private static double roundPercentage(long count, long totalVotes) {
        if (totalVotes <= 0) {
            return 0.0;
        }
        return Math.round((count * 1000.0) / totalVotes) / 10.0;
    }

    private static String callerDisplayName(MeetingAccessHelper.CallerContext caller) {
        return caller.participant() != null ? caller.participant().getDisplayName() : "Host";
    }

    private static String escapeCsv(String value) {
        if (value == null) {
            return "";
        }
        String safe = value.replace("\"", "\"\"");
        return "\"" + safe + "\"";
    }
}
