package com.zoomclone.service;

import com.zoomclone.dto.ChatChannelDtos;
import com.zoomclone.entity.ChatChannel;
import com.zoomclone.entity.ChatChannelMember;
import com.zoomclone.entity.ChatChannelMessage;
import com.zoomclone.entity.User;
import com.zoomclone.repository.ChatChannelMemberRepository;
import com.zoomclone.repository.ChatChannelMessageRepository;
import com.zoomclone.repository.ChatChannelRepository;
import com.zoomclone.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class ChatChannelService {

    private final ChatChannelRepository chatChannelRepository;
    private final ChatChannelMemberRepository chatChannelMemberRepository;
    private final ChatChannelMessageRepository chatChannelMessageRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public List<ChatChannelDtos.ChatChannelDto> listChannels(Long userId) {
        List<ChatChannel> channels = chatChannelRepository.findChannelsForUser(userId);
        if (channels.isEmpty()) {
            return List.of();
        }

        List<Long> channelIds = channels.stream().map(ChatChannel::getId).toList();
        Map<Long, Long> counts = new HashMap<>();
        for (Object[] row : chatChannelMemberRepository.countMembersByChannelIds(channelIds)) {
            counts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
        }

        return channels.stream()
                .map(channel -> ChatChannelDtos.ChatChannelDto.from(
                        channel,
                        counts.getOrDefault(channel.getId(), 1L)))
                .toList();
    }

    @Transactional
    public ChatChannelDtos.ChatChannelDto createChannel(
            Long userId,
            ChatChannelDtos.CreateChatChannelRequest request) {
        User creator = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        ChatChannel channel = ChatChannel.builder()
                .name(request.getName().trim())
                .type(request.getType())
                .createdBy(creator)
                .build();
        ChatChannel savedChannel = chatChannelRepository.save(channel);

        Set<Long> extraMemberIds = new LinkedHashSet<>();
        if (request.getMemberIds() != null) {
            for (Long memberId : request.getMemberIds()) {
                if (memberId != null && !memberId.equals(userId)) {
                    extraMemberIds.add(memberId);
                }
            }
        }

        List<ChatChannelMember> memberships = new ArrayList<>();
        memberships.add(ChatChannelMember.builder()
                .channel(savedChannel)
                .user(creator)
                .build());

        if (!extraMemberIds.isEmpty()) {
            List<User> extraUsers = userRepository.findAllById(extraMemberIds);
            if (extraUsers.size() != extraMemberIds.size()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "One or more invited members were not found");
            }
            for (User extraUser : extraUsers) {
                memberships.add(ChatChannelMember.builder()
                        .channel(savedChannel)
                        .user(extraUser)
                        .build());
            }
        }

        chatChannelMemberRepository.saveAll(memberships);
        return ChatChannelDtos.ChatChannelDto.from(savedChannel, memberships.size());
    }

    @Transactional(readOnly = true)
    public List<ChatChannelDtos.ChannelMessageDto> listMessages(Long userId, Long channelId, Instant since) {
        requireChannelMembership(channelId, userId);
        return chatChannelMessageRepository.findChannelMessages(channelId, since)
                .stream()
                .map(ChatChannelDtos.ChannelMessageDto::from)
                .toList();
    }

    @Transactional
    public ChatChannelDtos.ChannelMessageDto sendMessage(
            Long userId,
            Long channelId,
            ChatChannelDtos.SendChannelMessageRequest request) {
        ChatChannel channel = requireChannelMembership(channelId, userId);
        User sender = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        ChatChannelMessage message = ChatChannelMessage.builder()
                .channel(channel)
                .sender(sender)
                .senderName(sender.getName())
                .content(request.getContent().trim())
                .build();

        return ChatChannelDtos.ChannelMessageDto.from(chatChannelMessageRepository.save(message));
    }

    private ChatChannel requireChannelMembership(Long channelId, Long userId) {
        ChatChannel channel = chatChannelRepository.findById(channelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Chat channel not found"));
        if (!chatChannelMemberRepository.existsByChannelIdAndUserId(channelId, userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You are not a member of this channel");
        }
        return channel;
    }
}
