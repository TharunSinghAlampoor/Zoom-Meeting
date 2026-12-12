import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Hash,
  MessageSquare,
  Plus,
  Send,
  Users,
} from 'lucide-react';
import { createChannel, getChannels, getMessages, sendMessage } from '../api/chatChannels';
import { extractApiError } from '../api/errors';
import { EmptyState } from '../components/common/EmptyState';
import { Modal } from '../components/common/Modal';
import { useToast } from '../context/ToastContext';

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatMessageTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  }).format(new Date(iso));
}

export function ChatPage() {
  const toast = useToast();
  const messagesEndRef = useRef(null);

  const [channels, setChannels] = useState([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [channelsError, setChannelsError] = useState('');
  const [selectedChannelId, setSelectedChannelId] = useState(null);

  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageInput, setMessageInput] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  const [openSections, setOpenSections] = useState({
    spaces: true,
    channels: true,
  });

  // Create Channel modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [chanName, setChanName] = useState('');
  const [chanType, setChanType] = useState('CHANNEL');
  const [memberIdInput, setMemberIdInput] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [creatingChannel, setCreatingChannel] = useState(false);

  const loadChannels = useCallback(async () => {
    setLoadingChannels(true);
    setChannelsError('');
    try {
      const list = await getChannels();
      setChannels(list);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to load chat channels.');
      setChannelsError(msg);
      toast.error(msg);
    } finally {
      setLoadingChannels(false);
    }
  }, [toast]);

  useEffect(() => {
    loadChannels();
  }, [loadChannels]);

  const loadMessages = useCallback(
    async (channelId) => {
      if (!channelId) {
        setMessages([]);
        return;
      }
      setLoadingMessages(true);
      try {
        const list = await getMessages(channelId, { limit: 50 });
        setMessages(list);
      } catch (err) {
        toast.error(extractApiError(err, 'Failed to load channel messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (selectedChannelId) {
      loadMessages(selectedChannelId);
    }
  }, [selectedChannelId, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) || null,
    [channels, selectedChannelId]
  );

  const spaceChannels = useMemo(
    () => channels.filter((c) => c.type === 'SPACE'),
    [channels]
  );
  const regularChannels = useMemo(
    () => channels.filter((c) => c.type === 'CHANNEL' || c.type === 'DIRECT'),
    [channels]
  );

  const openCreateModal = () => {
    setFormErrors({});
    setChanName('');
    setChanType('CHANNEL');
    setMemberIdInput('');
    setCreateOpen(true);
  };

  const handleCreateChannel = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!chanName.trim()) {
      errs.name = 'Channel name is required';
    }
    const parsedIds = [];
    if (memberIdInput.trim()) {
      const parts = memberIdInput.split(',').map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        const num = Number(part);
        if (!Number.isInteger(num) || num <= 0) {
          errs.memberIds = 'Member IDs must be positive integers separated by commas';
          break;
        }
        parsedIds.push(num);
      }
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }

    setCreatingChannel(true);
    try {
      const created = await createChannel({
        name: chanName.trim(),
        type: chanType,
        memberIds: parsedIds,
      });
      toast.success(`Created "${created.name}"`);
      setCreateOpen(false);
      setChanName('');
      setMemberIdInput('');
      await loadChannels();
      setOpenSections((prev) => ({
        ...prev,
        spaces: created.type === 'SPACE' ? true : prev.spaces,
        channels: created.type !== 'SPACE' ? true : prev.channels,
      }));
      setSelectedChannelId(created.id);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to create channel.'));
    } finally {
      setCreatingChannel(false);
    }
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!selectedChannelId || !messageInput.trim() || sendingMessage) {
      return;
    }
    setSendingMessage(true);
    try {
      await sendMessage(selectedChannelId, { content: messageInput.trim() });
      setMessageInput('');
      await loadMessages(selectedChannelId);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to send message.'));
    } finally {
      setSendingMessage(false);
    }
  };

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="flex h-full min-h-0 bg-[#F7F8FA]">
      {/* Left Sidebar (only backend-backed Spaces, Channels, and Direct threads) */}
      <aside
        aria-label="Team Chat navigation"
        className={`flex shrink-0 flex-col border-r border-[#E5E7EB] bg-[#F2F3F5] md:w-[260px] lg:w-[320px] ${
          selectedChannel ? 'hidden md:flex' : 'w-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-3">
          <h1 className="text-lg font-bold text-[#111827]">Team Chat</h1>
          <button
            type="button"
            onClick={openCreateModal}
            aria-label="Create chat channel or space"
            className="flex h-10 w-10 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#0B5CFF] text-white shadow-sm hover:bg-[#094ED4]"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-4">
          {loadingChannels && (
            <div className="space-y-2 px-2 py-2">
              <div className="h-9 animate-pulse rounded-lg bg-white/70" />
              <div className="h-9 animate-pulse rounded-lg bg-white/70" />
            </div>
          )}

          {channelsError && (
            <div className="mx-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {channelsError}
            </div>
          )}

          {/* Shared spaces */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('spaces')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280] hover:bg-white/60"
            >
              <span className="flex items-center gap-1.5">
                {openSections.spaces ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Shared spaces
              </span>
              <span className="text-[11px]">{spaceChannels.length}</span>
            </button>

            {openSections.spaces && (
              <div className="mt-0.5 space-y-0.5 pl-2">
                {spaceChannels.length === 0 ? (
                  <p className="px-3 py-1.5 text-xs text-[#6B7280]">No shared spaces yet</p>
                ) : (
                  spaceChannels.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedChannelId(c.id)}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                        selectedChannelId === c.id
                          ? 'bg-[#E6F0FF] font-semibold text-[#0B5CFF]'
                          : 'text-[#111827] hover:bg-white'
                      }`}
                    >
                      <Users className="h-4 w-4 shrink-0" />
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Chats & Channels */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('channels')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280] hover:bg-white/60"
            >
              <span className="flex items-center gap-1.5">
                {openSections.channels ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Chats &amp; Channels
              </span>
              <span className="text-[11px]">{regularChannels.length}</span>
            </button>

            {openSections.channels && (
              <div className="mt-0.5 space-y-0.5 pl-2">
                {regularChannels.length === 0 ? (
                  <p className="px-3 py-1.5 text-xs text-[#6B7280]">No channels yet</p>
                ) : (
                  regularChannels.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedChannelId(c.id)}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                        selectedChannelId === c.id
                          ? 'bg-[#E6F0FF] font-semibold text-[#0B5CFF]'
                          : 'text-[#111827] hover:bg-white'
                      }`}
                    >
                      {c.type === 'DIRECT' ? (
                        <MessageSquare className="h-4 w-4 shrink-0" />
                      ) : (
                        <Hash className="h-4 w-4 shrink-0" />
                      )}
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Conversation Area */}
      <section
        aria-label="Chat conversation"
        className={`min-w-0 flex-1 flex-col bg-white ${
          selectedChannel ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!selectedChannel ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              illustration={
                <svg viewBox="0 0 120 100" className="h-24 w-28" aria-hidden="true">
                  <rect x="14" y="14" width="92" height="62" rx="18" fill="#0B5CFF" />
                  <path d="M36 76 L30 90 L52 76 Z" fill="#0B5CFF" />
                  <circle cx="44" cy="45" r="5" fill="#FFFFFF" />
                  <circle cx="60" cy="45" r="5" fill="#FFFFFF" />
                  <circle cx="76" cy="45" r="5" fill="#FFFFFF" />
                </svg>
              }
              title="Start chatting"
              subtitle="Start chatting by clicking or creating a chat channel in the left sidebar."
              actionLabel="+ Create channel"
              onAction={openCreateModal}
            />
          </div>
        ) : (
          <>
            {/* Channel Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedChannelId(null)}
                  aria-label="Back to channels list"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA] md:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F0FF] text-[#0B5CFF]">
                  {selectedChannel.type === 'SPACE' ? (
                    <Users className="h-4 w-4" />
                  ) : (
                    <Hash className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-[#111827]">
                    {selectedChannel.name}
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    {selectedChannel.type} &middot; {selectedChannel.memberCount}{' '}
                    {selectedChannel.memberCount === 1 ? 'member' : 'members'}
                  </p>
                </div>
              </div>
            </div>

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {loadingMessages ? (
                <div className="space-y-3">
                  <div className="h-12 animate-pulse rounded-xl bg-[#F2F3F5]" />
                  <div className="h-12 animate-pulse rounded-xl bg-[#F2F3F5]" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center">
                  <div>
                    <p className="text-sm font-medium text-[#111827]">
                      Welcome to #{selectedChannel.name}
                    </p>
                    <p className="mt-1 text-xs text-[#6B7280]">
                      No messages yet. Send a message below to start the conversation.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {messages.map((msg) => (
                    <div key={msg.id} className="flex items-start gap-3">
                      {msg.senderAvatarUrl ? (
                        <img
                          src={msg.senderAvatarUrl}
                          alt={msg.senderName}
                          className="h-9 w-9 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
                        >
                          {getInitials(msg.senderName)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#111827]">
                            {msg.senderName}
                          </span>
                          <span className="text-xs text-[#6B7280]">
                            {formatMessageTime(msg.sentAt)}
                          </span>
                        </div>
                        <p
                          className="mt-0.5 whitespace-pre-wrap break-words leading-relaxed text-[#374151]"
                          style={{ fontSize: 'var(--zm-chat-font-size, 14px)' }}
                        >
                          {msg.content}
                        </p>
                      </div>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSendMessage}
              className="border-t border-[#E5E7EB] bg-[#F7F8FA] p-3 sm:p-4"
            >
              <div className="flex items-end gap-2 rounded-xl border border-[#E5E7EB] bg-white p-2 focus-within:border-[#0B5CFF]">
                <textarea
                  rows={1}
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={`Message ${selectedChannel.name}...`}
                  aria-label="Channel message input"
                  className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-[#111827] placeholder:text-[#6B7280] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!messageInput.trim() || sendingMessage}
                  aria-label="Send message"
                  className="flex h-10 min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-[#0B5CFF] px-3 text-white transition hover:bg-[#094ED4] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* Create Channel Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Chat Channel or Space"
        subtitle="Create a shared space, topic channel, or direct conversation."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-channel-form"
              disabled={creatingChannel}
              className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
            >
              {creatingChannel ? 'Creating...' : 'Create'}
            </button>
          </>
        }
      >
        <form id="create-channel-form" onSubmit={handleCreateChannel} className="space-y-4">
          <div>
            <label htmlFor="chan-name" className="block text-sm font-medium text-[#111827]">
              Name *
            </label>
            <input
              id="chan-name"
              type="text"
              value={chanName}
              onChange={(e) => setChanName(e.target.value)}
              placeholder="engineering-updates"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
              autoFocus
            />
            {formErrors.name && <p className="mt-1 text-xs text-red-600">{formErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="chan-type" className="block text-sm font-medium text-[#111827]">
              Type *
            </label>
            <select
              id="chan-type"
              value={chanType}
              onChange={(e) => setChanType(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            >
              <option value="CHANNEL">CHANNEL</option>
              <option value="SPACE">SPACE</option>
              <option value="DIRECT">DIRECT</option>
            </select>
          </div>

          <div>
            <label htmlFor="chan-members" className="block text-sm font-medium text-[#111827]">
              Add user IDs (optional)
            </label>
            <input
              id="chan-members"
              type="text"
              value={memberIdInput}
              onChange={(e) => setMemberIdInput(e.target.value)}
              placeholder="e.g. 2, 5 (leave blank for just yourself)"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            />
            {formErrors.memberIds && (
              <p className="mt-1 text-xs text-red-600">{formErrors.memberIds}</p>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
