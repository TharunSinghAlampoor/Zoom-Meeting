import { useEffect, useMemo, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { isE2eeEnvelope } from '../../utils/e2ee';
import { LoadingSpinner } from '../StatusAlerts';
import { SendPlaneIcon } from './CallIcons';
import { MeetingDrawer } from './MeetingDrawer';

const CHAT_EMOJIS = ['👍', '👏', '😂', '🎉', '😊', '🤔', '🙌', '❤️'];

function formatMessageTime(iso) {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPanel({
  messages,
  systemMessages = [],
  participants,
  myParticipantId,
  activeTarget,
  unreadPrivateCount = 0,
  loadingHistory,
  onSelectTarget,
  onSendMessage,
  onClose,
}) {
  const [tab, setTab] = useState(activeTarget ? 'private' : 'everyone');
  const [draft, setDraft] = useState('');
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const endRef = useRef(null);

  const otherPeers = useMemo(
    () => (participants || []).filter((p) => Number(p.id) !== Number(myParticipantId)),
    [participants, myParticipantId]
  );

  useEffect(() => {
    if (activeTarget) {
      setTab('private');
    }
  }, [activeTarget]);

  const combinedMessages = useMemo(() => {
    const myId = Number(myParticipantId);

    if (tab === 'everyone') {
      const publicMsgs = (messages || []).filter((m) => m.recipientId == null);
      const merged = [
        ...publicMsgs.map((m) => ({ ...m, _sortTs: new Date(m.sentAt || 0).getTime() })),
        ...(systemMessages || []).map((s) => ({
          ...s,
          isSystem: true,
          _sortTs: new Date(s.sentAt || 0).getTime(),
        })),
      ];
      return merged.sort((a, b) => a._sortTs - b._sortTs);
    }

    const privateMsgs = (messages || []).filter((m) => m.recipientId != null);
    if (!activeTarget) {
      return privateMsgs;
    }
    const targetId = Number(activeTarget.id);
    return privateMsgs.filter((msg) => {
      const senderId = Number(msg.senderParticipantId);
      const recipientId = Number(msg.recipientId);
      return (
        (senderId === targetId && recipientId === myId) ||
        (senderId === myId && recipientId === targetId)
      );
    });
  }, [tab, messages, systemMessages, activeTarget, myParticipantId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [combinedMessages.length, tab, activeTarget]);

  const submitMessage = async () => {
    const content = draft.trim();
    if (!content) {
      return;
    }
    const recipientId = tab === 'private' ? Number(activeTarget?.id || otherPeers[0]?.id || 0) : null;
    if (tab === 'private' && !recipientId) {
      return;
    }
    const sent = await onSendMessage({
      content,
      recipientId: tab === 'private' ? recipientId : null,
    });
    if (sent) {
      setDraft('');
      setEmojiPickerOpen(false);
    }
  };

  const effectivePrivateTarget = activeTarget || (tab === 'private' ? otherPeers[0] || null : null);

  return (
    <MeetingDrawer
      title="Meeting Chat"
      ariaLabel="Chat"
      onClose={onClose}
      closeLabel="Close chat panel"
    >
      {/* Zoom Tabs: Everyone | Private */}
      <div
        role="tablist"
        aria-label="Chat channels"
        className="flex shrink-0 border-b px-3 pt-2"
        style={{ borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'everyone'}
          onClick={() => {
            setTab('everyone');
            onSelectTarget(null);
          }}
          className="flex-1 border-b-2 pb-2 text-[13.5px] font-semibold transition"
          style={{
            borderColor: tab === 'everyone' ? 'var(--accent)' : 'transparent',
            color: tab === 'everyone' ? 'var(--fg-primary)' : 'var(--fg-secondary)',
          }}
        >
          Everyone
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'private'}
          onClick={() => {
            setTab('private');
            if (!activeTarget && otherPeers[0]) {
              onSelectTarget(otherPeers[0]);
            }
          }}
          className="flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2 text-[13.5px] font-semibold transition"
          style={{
            borderColor: tab === 'private' ? 'var(--accent)' : 'transparent',
            color: tab === 'private' ? 'var(--fg-primary)' : 'var(--fg-secondary)',
          }}
        >
          <span>Private</span>
          {unreadPrivateCount > 0 && (
            <span
              className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
              style={{ backgroundColor: 'var(--accent-hover)' }}
            >
              {unreadPrivateCount}
            </span>
          )}
        </button>
      </div>

      {/* Recipient Picker in Private Tab */}
      {tab === 'private' && (
        <div
          className="shrink-0 border-b px-3 py-2"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-primary)' }}
        >
          <label
            htmlFor="chat-recipient"
            className="block text-xs font-medium"
            style={{ color: 'var(--fg-secondary)' }}
          >
            Direct Message To:
          </label>
          <select
            id="chat-recipient"
            value={effectivePrivateTarget ? String(effectivePrivateTarget.id) : ''}
            onChange={(e) => {
              const found = otherPeers.find((p) => String(p.id) === e.target.value);
              onSelectTarget(found || null);
            }}
            className="zm-input mt-1 py-2 text-[13.5px]"
          >
            {otherPeers.length === 0 ? (
              <option value="">No other participants</option>
            ) : (
              otherPeers.map((peer) => (
                <option key={peer.id} value={String(peer.id)}>
                  {peer.displayName}
                </option>
              ))
            )}
          </select>
        </div>
      )}

      {/* Messages Timeline */}
      <div tabIndex={0} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {loadingHistory ? (
          <div className="flex justify-center py-8">
            <LoadingSpinner size="sm" label="Loading chat history..." />
          </div>
        ) : combinedMessages.length === 0 ? (
          <div
            className="rounded-lg border border-dashed py-10 text-center text-[13.5px]"
            style={{ borderColor: 'var(--border)', color: 'var(--fg-secondary)' }}
          >
            {tab === 'private'
              ? effectivePrivateTarget
                ? `No private messages with ${effectivePrivateTarget.displayName} yet.`
                : 'Select a participant to start a direct message.'
              : 'No messages yet. Say hello to everyone!'}
          </div>
        ) : (
          combinedMessages.map((msg, idx) => {
            if (msg.isSystem) {
              return (
                <div
                  key={msg.id || `sys-${idx}`}
                  className="py-0.5 text-center text-xs italic"
                  style={{ color: 'var(--fg-secondary)' }}
                >
                  {msg.content}
                </div>
              );
            }

            const isSelf = Number(msg.senderParticipantId) === Number(myParticipantId);
            return (
              <div
                key={msg.id || `msg-${idx}`}
                className="group rounded-lg px-2.5 py-2 transition hover:bg-[#2D2D2D]/60"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className="inline-flex items-center gap-1.5 font-semibold"
                    style={{ color: isSelf ? 'var(--accent)' : 'var(--fg-primary)' }}
                  >
                    <span>
                      {isSelf ? 'You' : msg.senderName}
                      {msg.recipientId ? ' (Private)' : ''}
                    </span>
                    {msg.e2eeEncrypted && (
                      <span
                        title="End-to-end encrypted"
                        aria-label="End-to-end encrypted message"
                        className="inline-flex items-center text-[#22C55E]"
                      >
                        <Lock className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                  <span
                    className="opacity-0 transition group-hover:opacity-100"
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    {formatMessageTime(msg.sentAt)}
                  </span>
                </div>
                <p
                  className="mt-1 whitespace-pre-wrap break-words leading-relaxed"
                  style={{ color: 'var(--fg-primary)', fontSize: 'var(--zm-chat-font-size, 14px)' }}
                >
                  {isE2eeEnvelope(msg.content) ? 'Encrypted message' : msg.content}
                </p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer: Textarea (Enter sends, Shift+Enter newline) + 😀 Emoji Picker */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMessage();
        }}
        className="relative shrink-0 border-t p-3"
        style={{ borderColor: 'var(--border)' }}
      >
        {emojiPickerOpen && (
          <div
            role="menu"
            aria-label="Insert emoji into message"
            className="zm-surface absolute bottom-full left-3 mb-2 flex flex-wrap gap-1 p-1.5"
          >
            {CHAT_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                aria-label={`Insert ${emoji}`}
                onClick={() => {
                  setDraft((prev) => `${prev}${emoji}`);
                  setEmojiPickerOpen(false);
                }}
                className="flex h-7 w-7 items-center justify-center rounded text-base hover:bg-[#2D2D2D]"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submitMessage();
            }
          }}
          aria-label="Chat message input (Enter to send, Shift+Enter for newline)"
          placeholder={
            tab === 'private' && effectivePrivateTarget
              ? `Message ${effectivePrivateTarget.displayName} (Private)...`
              : 'Type message here... (Enter to send)'
          }
          className="zm-input resize-none text-[13.5px]"
        />

        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setEmojiPickerOpen((o) => !o)}
            aria-label="Toggle emoji picker"
            aria-expanded={emojiPickerOpen}
            className="rounded px-2 py-1 text-base hover:bg-[#2D2D2D]"
          >
            😀
          </button>

          <button
            type="submit"
            disabled={!draft.trim() || (tab === 'private' && !effectivePrivateTarget)}
            aria-label="Send chat message"
            className="zm-btn-primary zm-icon-trigger px-4 py-2 text-[13.5px]"
          >
            <SendPlaneIcon className="h-3.5 w-3.5" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </MeetingDrawer>
  );
}
