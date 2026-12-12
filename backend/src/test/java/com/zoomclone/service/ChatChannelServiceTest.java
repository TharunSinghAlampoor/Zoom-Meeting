package com.zoomclone.service;

import com.zoomclone.dto.ChatChannelDtos;
import com.zoomclone.entity.ChatChannel;
import com.zoomclone.entity.ChatChannelMessage;
import com.zoomclone.entity.User;
import com.zoomclone.repository.ChatChannelMemberRepository;
import com.zoomclone.repository.ChatChannelMessageRepository;
import com.zoomclone.repository.ChatChannelRepository;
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
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ChatChannelServiceTest {

    @Mock
    private ChatChannelRepository chatChannelRepository;

    @Mock
    private ChatChannelMemberRepository chatChannelMemberRepository;

    @Mock
    private ChatChannelMessageRepository chatChannelMessageRepository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private ChatChannelService chatChannelService;

    @Test
    void createChannel_addsCreatorAndInvitedMembers() {
        User creator = User.builder().id(1L).name("Creator").email("c@example.com").build();
        User teammate = User.builder().id(2L).name("Teammate").email("t@example.com").build();

        when(userRepository.findById(1L)).thenReturn(Optional.of(creator));
        when(userRepository.findAllById(Set.of(2L))).thenReturn(List.of(teammate));
        when(chatChannelRepository.save(any(ChatChannel.class))).thenAnswer(inv -> {
            ChatChannel c = inv.getArgument(0);
            c.setId(88L);
            return c;
        });

        ChatChannelDtos.ChatChannelDto created = chatChannelService.createChannel(
                1L,
                ChatChannelDtos.CreateChatChannelRequest.builder()
                        .name("Engineering")
                        .type(ChatChannel.ChannelType.SPACE)
                        .memberIds(List.of(2L, 1L))
                        .build());

        assertEquals(88L, created.getId());
        assertEquals(2L, created.getMemberCount());
        assertEquals(ChatChannel.ChannelType.SPACE, created.getType());
        verify(chatChannelMemberRepository).saveAll(anyList());
    }

    @Test
    void sendAndListMessages_requiresMembershipAndPersistsMessage() {
        User sender = User.builder().id(1L).name("Alice").email("alice@example.com").build();
        ChatChannel channel = ChatChannel.builder().id(50L).name("General").type(ChatChannel.ChannelType.CHANNEL).build();

        when(chatChannelRepository.findById(50L)).thenReturn(Optional.of(channel));
        when(chatChannelMemberRepository.existsByChannelIdAndUserId(50L, 99L)).thenReturn(false);

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> chatChannelService.listMessages(99L, 50L, null));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());

        when(chatChannelMemberRepository.existsByChannelIdAndUserId(50L, 1L)).thenReturn(true);
        when(userRepository.findById(1L)).thenReturn(Optional.of(sender));
        when(chatChannelMessageRepository.save(any(ChatChannelMessage.class))).thenAnswer(inv -> {
            ChatChannelMessage m = inv.getArgument(0);
            m.setId(501L);
            m.setSentAt(Instant.now());
            return m;
        });

        ChatChannelDtos.ChannelMessageDto sent = chatChannelService.sendMessage(
                1L,
                50L,
                ChatChannelDtos.SendChannelMessageRequest.builder().content("Hello team!").build());

        assertEquals(501L, sent.getId());
        assertEquals("Alice", sent.getSenderName());
        assertEquals("Hello team!", sent.getContent());

        when(chatChannelMessageRepository.findChannelMessages(50L, null)).thenReturn(List.of(
                ChatChannelMessage.builder()
                        .id(501L)
                        .channel(channel)
                        .sender(sender)
                        .senderName("Alice")
                        .content("Hello team!")
                        .sentAt(sent.getSentAt())
                        .build()
        ));

        List<ChatChannelDtos.ChannelMessageDto> history = chatChannelService.listMessages(1L, 50L, null);
        assertEquals(1, history.size());
        assertEquals("Hello team!", history.get(0).getContent());
    }
}
