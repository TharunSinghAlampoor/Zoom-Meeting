import { useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  CheckIcon,
  CloseXIcon,
  CopyIcon,
  CrownIcon,
  HandRaisedIcon,
  LockIcon,
  MicIcon,
  MoreHorizontalIcon,
  SearchIcon,
  ShieldIcon,
  VideoCameraIcon,
} from './CallIcons';
import { SidePanel } from './SidePanel';

function getInitials(name) {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function sortParticipantsForZoom(list) {
  return [...list].sort((a, b) => {
    const aHost = a.role === 'HOST';
    const bHost = b.role === 'HOST';
    if (aHost !== bHost) {
      return aHost ? -1 : 1;
    }

    const aHand = Boolean(a.handRaised);
    const bHand = Boolean(b.handRaised);
    if (aHand !== bHand) {
      return aHand ? -1 : 1;
    }

    const roleRank = (role) => (role === 'HOST' ? 0 : role === 'CO_HOST' ? 1 : 2);
    const rDiff = roleRank(a.role) - roleRank(b.role);
    if (rDiff !== 0) {
      return rDiff;
    }

    return (a.displayName || '').localeCompare(b.displayName || '', undefined, {
      sensitivity: 'base',
    });
  });
}

export function ParticipantsPanel({
  participants,
  waitingUsers,
  myParticipantId,
  isHost,
  isModerator,
  meetingLocked,
  waitingRoomEnabled,
  togglingSettings,
  onInviteCopy,
  onMuteParticipant,
  onUnmuteParticipant,
  onAskToUnmute,
  onMuteAll,
  onLowerAllHands,
  onRemoveParticipant,
  onPromoteCoHost,
  onDemoteCoHost,
  onAdmitUser,
  onDenyUser,
  onToggleLock,
  onToggleWaitingRoom,
  onOpenPrivateChat,
  onOpenHostControls,
  onClose,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (openMenuId != null && listRef.current && !listRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [openMenuId]);

  const sortedParticipants = useMemo(() => {
    const sorted = sortParticipantsForZoom(participants || []);
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return sorted;
    }
    return sorted.filter((p) => (p.displayName || '').toLowerCase().includes(q));
  }, [participants, searchQuery]);

  const anyHandsRaised = participants.some((p) => Boolean(p.handRaised));

  const handleInviteClick = async () => {
    await onInviteCopy?.();
    setInviteCopied(true);
    setTimeout(() => setInviteCopied(false), 1800);
  };

  return (
    <SidePanel
      title={`Participants (${participants.length})`}
      ariaLabel="Participants"
      onClose={onClose}
      closeLabel="Close participants panel"
    >
      {/* Search + Host Invite Bar */}
      <div
        className="flex shrink-0 items-center gap-2 border-b p-3"
        style={{ borderColor: 'var(--border)' }}
      >
        <div
          className="flex flex-1 items-center gap-2 rounded-[var(--radius)] border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-primary)',
            borderColor: 'var(--border)',
          }}
        >
          <SearchIcon
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: 'var(--fg-secondary)' }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find a participant..."
            aria-label="Search participants"
            className="w-full min-w-0 bg-transparent text-xs outline-none placeholder:text-[#B0B0B0]"
            style={{ color: 'var(--fg-primary)' }}
          />
        </div>
        {isHost && (
          <button
            type="button"
            onClick={handleInviteClick}
            className="zm-btn-primary shrink-0 px-2.5 py-1.5 text-xs"
          >
            {inviteCopied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
            <span>{inviteCopied ? 'Copied' : 'Invite'}</span>
          </button>
        )}
      </div>

      {/* Scrollable Waiting Room & Roster List */}
      <div ref={listRef} tabIndex={0} className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Waiting Room Lobby */}
        {isModerator && waitingUsers.length > 0 && (
          <section aria-label="Waiting room">
            <p
              className="mb-2 text-[11px] font-bold uppercase tracking-wide"
              style={{ color: 'var(--warning)' }}
            >
              Waiting ({waitingUsers.length})
            </p>
            <div className="space-y-1.5">
              {waitingUsers.map((waiting) => (
                <div
                  key={waiting.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <span className="truncate text-xs font-semibold" style={{ color: 'var(--fg-primary)' }}>
                    {waiting.displayName}
                  </span>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAdmitUser(waiting.id)}
                      aria-label={`Admit ${waiting.displayName}`}
                      className="rounded px-2 py-1 text-[11px] font-semibold text-white transition"
                      style={{ backgroundColor: 'var(--success)' }}
                    >
                      Admit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDenyUser(waiting.id)}
                      aria-label={`Remove ${waiting.displayName}`}
                      className="rounded px-2 py-1 text-[11px] font-semibold text-white transition"
                      style={{ backgroundColor: 'var(--danger-hover)' }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Sorted Roster */}
        {sortedParticipants.length === 0 ? (
          <div
            className="rounded-lg border border-dashed py-8 text-center text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--fg-secondary)' }}
          >
            {searchQuery ? 'No matching participants.' : 'No participants in this room.'}
          </div>
        ) : (
          <div className="space-y-1">
            {sortedParticipants.map((p) => {
              const isSelf = Number(p.id) === Number(myParticipantId);
              const canModerateTarget = isModerator && !isSelf && p.role !== 'HOST';
              const menuOpen = Number(openMenuId) === Number(p.id);

              return (
                <div
                  key={p.id}
                  className="relative flex items-center justify-between gap-2 rounded-lg px-2 py-2 transition hover:bg-[#2D2D2D]"
                >
                  <button
                    type="button"
                    disabled={isSelf}
                    onClick={() => !isSelf && onOpenPrivateChat(p)}
                    aria-label={isSelf ? `${p.displayName} (You)` : `Send private chat to ${p.displayName}`}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--accent-hover)' }}
                    >
                      {getInitials(p.displayName)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold" style={{ color: 'var(--fg-primary)' }}>
                          {p.displayName}
                          {isSelf ? ' (You)' : ''}
                        </span>
                        {p.role === 'HOST' && (
                          <CrownIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
                        )}
                      </div>
                      {p.role !== 'PARTICIPANT' && (
                        <span className="text-[10px]" style={{ color: 'var(--fg-secondary)' }}>
                          {p.role === 'HOST' ? 'Host' : 'Co-Host'}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Media & Hand Status Icons + "..." Actions Menu */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.handRaised && (
                      <span role="img" title="Hand raised" aria-label="Hand raised">
                        <HandRaisedIcon className="h-4 w-4" style={{ color: 'var(--warning)' }} />
                      </span>
                    )}
                    <span
                      role="img"
                      aria-label={p.micEnabled ? 'Microphone on' : 'Muted'}
                      title={p.micEnabled ? 'Microphone on' : 'Muted'}
                    >
                      <MicIcon
                        muted={!p.micEnabled}
                        className="h-4 w-4"
                        style={{ color: p.micEnabled ? 'var(--fg-secondary)' : 'var(--danger)' }}
                      />
                    </span>
                    <span
                      role="img"
                      aria-label={p.cameraEnabled ? 'Video on' : 'Video off'}
                      title={p.cameraEnabled ? 'Video on' : 'Video off'}
                    >
                      <VideoCameraIcon
                        off={!p.cameraEnabled}
                        className="h-4 w-4"
                        style={{ color: p.cameraEnabled ? 'var(--fg-secondary)' : 'var(--danger)' }}
                      />
                    </span>

                    {!isSelf && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((curr) => (Number(curr) === Number(p.id) ? null : p.id))}
                          aria-label={`More options for ${p.displayName}`}
                          aria-expanded={menuOpen}
                          aria-haspopup="menu"
                          className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1A1A1A]"
                          style={{ color: 'var(--fg-secondary)' }}
                        >
                          <MoreHorizontalIcon className="h-4 w-4" />
                        </button>

                        {menuOpen && (
                          <div
                            role="menu"
                            aria-label={`Host actions for ${p.displayName}`}
                            className="zm-surface absolute right-0 top-full z-20 mt-1 w-48 p-1 text-xs"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onOpenPrivateChat(p);
                                setOpenMenuId(null);
                              }}
                              className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                            >
                              Chat Privately
                            </button>

                            {canModerateTarget && p.micEnabled && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onMuteParticipant(p.id);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                              >
                                Mute
                              </button>
                            )}

                            {canModerateTarget && !p.micEnabled && onUnmuteParticipant && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onUnmuteParticipant(p.id);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                              >
                                Unmute
                              </button>
                            )}

                            {canModerateTarget && !p.micEnabled && onAskToUnmute && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onAskToUnmute(p);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                              >
                                Ask to Unmute
                              </button>
                            )}

                            {isHost && p.role === 'PARTICIPANT' && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onPromoteCoHost(p.id);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                              >
                                Make Co-Host
                              </button>
                            )}

                            {isHost && p.role === 'CO_HOST' && onDemoteCoHost && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onDemoteCoHost(p.id);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                              >
                                Remove Co-Host
                              </button>
                            )}

                            {isHost && canModerateTarget && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled
                                title="Waiting room demotion requires participant re-entry"
                                className="flex w-full cursor-not-allowed rounded px-2.5 py-1.5 text-left opacity-50"
                              >
                                Put in Waiting Room
                              </button>
                            )}

                            {canModerateTarget && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onRemoveParticipant(p.id);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                                style={{ color: 'var(--danger)' }}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Host Bottom Action Bar */}
      {isModerator && (
        <div
          className="shrink-0 space-y-2 border-t p-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)' }}
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onMuteAll}
              className="zm-btn-secondary flex-1 px-2.5 py-1.5 text-xs"
            >
              Mute All
            </button>
            <button
              type="button"
              disabled={!anyHandsRaised}
              onClick={onLowerAllHands}
              className="zm-btn-secondary flex-1 px-2.5 py-1.5 text-xs disabled:opacity-45"
            >
              Lower Hands
            </button>
            <button
              type="button"
              onClick={onToggleLock}
              aria-pressed={meetingLocked}
              aria-label={meetingLocked ? 'Unlock meeting' : 'Lock meeting'}
              title={meetingLocked ? 'Unlock meeting' : 'Lock meeting'}
              className="zm-btn-secondary px-2.5 py-1.5 text-xs"
              style={meetingLocked ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : undefined}
            >
              <LockIcon locked={meetingLocked} className="h-3.5 w-3.5" />
            </button>
          </div>

          {isHost && (
            <label
              className="flex cursor-pointer items-center justify-between rounded px-1 py-1 text-xs"
              style={{ color: 'var(--fg-secondary)' }}
            >
              <span>Waiting Room</span>
              <input
                type="checkbox"
                checked={waitingRoomEnabled}
                disabled={togglingSettings}
                onChange={onToggleWaitingRoom}
                aria-label="Enable waiting room"
                className="h-4 w-4 rounded accent-[#2D8CFF]"
              />
            </label>
          )}

          {onOpenHostControls && (
            <button
              type="button"
              onClick={onOpenHostControls}
              className="zm-btn-secondary w-full py-1.5 text-xs"
            >
              <ShieldIcon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>Open Host Controls</span>
            </button>
          )}
        </div>
      )}
    </SidePanel>
  );
}

/**
 * Responsive Host Controls Modal (HostControlsModal / ParticipantsPanel companion):
 * - Mobile (<= 768px): full-screen modal, horizontally scrollable header chrome, single-column roster.
 * - Tablet / Desktop (>= 769px): centered dialog with roster on left and host controls panel on right.
 */
export function HostControlsModal({
  open,
  participants = [],
  waitingUsers = [],
  myParticipantId,
  isHost,
  meetingLocked,
  waitingRoomEnabled,
  togglingSettings,
  onInviteCopy,
  onMuteParticipant,
  onUnmuteParticipant,
  onMuteAll,
  onLowerAllHands,
  onRemoveParticipant,
  onPromoteCoHost,
  onDemoteCoHost,
  onAdmitUser,
  onDenyUser,
  onToggleLock,
  onToggleWaitingRoom,
  onClose,
}) {
  const modalRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  useFocusTrap(open, modalRef, onClose);

  const sortedParticipants = useMemo(() => {
    const sorted = sortParticipantsForZoom(participants);
    const q = searchQuery.trim().toLowerCase();
    return q ? sorted.filter((p) => (p.displayName || '').toLowerCase().includes(q)) : sorted;
  }, [participants, searchQuery]);

  if (!open) {
    return null;
  }

  const anyHandsRaised = participants.some((p) => Boolean(p.handRaised));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-0 md:p-6"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-controls-modal-title"
        className="flex h-dvh w-screen flex-col bg-[#222222] text-white md:h-auto md:max-h-[85vh] md:w-full md:max-w-3xl md:rounded-xl md:border md:border-[#333333] md:shadow-2xl"
      >
        {/* Scrollable Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-3 overflow-x-auto whitespace-nowrap border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <ShieldIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <h2 id="host-controls-modal-title" className="text-sm font-bold">
              Host Controls & Participants ({participants.length})
            </h2>
            {waitingUsers.length > 0 && (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{ backgroundColor: 'rgba(255, 180, 0, 0.2)', color: 'var(--warning)' }}
              >
                {waitingUsers.length} waiting
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close host controls modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <CloseXIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Mobile single column | Tablet/Desktop split list left + Host Controls right */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[1fr_270px]">
          {/* Left: Single-column participant list + waiting users */}
          <div className="min-h-0 overflow-y-auto border-b p-4 md:border-b-0 md:border-r" style={{ borderColor: 'var(--border)' }}>
            <div
              className="mb-3 flex items-center gap-2 rounded-[var(--radius)] border px-2.5 py-2"
              style={{ backgroundColor: 'var(--bg-primary)', borderColor: 'var(--border)' }}
            >
              <SearchIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--fg-secondary)' }} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search participants..."
                aria-label="Search participants in host controls"
                className="w-full bg-transparent text-xs outline-none placeholder:text-[#B0B0B0]"
              />
            </div>

            {waitingUsers.length > 0 && (
              <div className="mb-4 space-y-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
                  Waiting Room ({waitingUsers.length})
                </p>
                {waitingUsers.map((w) => (
                  <div key={w.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{w.displayName}</span>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAdmitUser?.(w.id)}
                        className="rounded px-2 py-1 text-[11px] font-semibold text-white"
                        style={{ backgroundColor: 'var(--success)' }}
                      >
                        Admit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDenyUser?.(w.id)}
                        className="rounded px-2 py-1 text-[11px] font-semibold text-white"
                        style={{ backgroundColor: 'var(--danger-hover)' }}
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              {sortedParticipants.map((p) => {
                const isSelf = Number(p.id) === Number(myParticipantId);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--bg-primary)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                        style={{ backgroundColor: 'var(--accent-hover)' }}
                      >
                        {getInitials(p.displayName)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {p.displayName}
                          {isSelf ? ' (You)' : ''}
                        </p>
                        <p className="text-[10px]" style={{ color: 'var(--fg-secondary)' }}>
                          {p.role === 'HOST' ? 'Host' : p.role === 'CO_HOST' ? 'Co-Host' : 'Participant'}
                        </p>
                      </div>
                    </div>
                    {!isSelf && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {p.micEnabled ? (
                          <button
                            type="button"
                            onClick={() => onMuteParticipant?.(p.id)}
                            className="zm-btn-secondary px-2 py-1 text-[11px]"
                          >
                            Mute
                          </button>
                        ) : (
                          onUnmuteParticipant && (
                            <button
                              type="button"
                              onClick={() => onUnmuteParticipant(p.id)}
                              className="zm-btn-secondary px-2 py-1 text-[11px]"
                            >
                              Unmute
                            </button>
                          )
                        )}
                        {isHost && p.role === 'PARTICIPANT' && (
                          <button
                            type="button"
                            onClick={() => onPromoteCoHost?.(p.id)}
                            className="zm-btn-secondary px-2 py-1 text-[11px]"
                          >
                            Co-Host
                          </button>
                        )}
                        {isHost && p.role === 'CO_HOST' && onDemoteCoHost && (
                          <button
                            type="button"
                            onClick={() => onDemoteCoHost(p.id)}
                            className="zm-btn-secondary px-2 py-1 text-[11px]"
                          >
                            Demote
                          </button>
                        )}
                        {p.role !== 'HOST' && (
                          <button
                            type="button"
                            onClick={() => onRemoveParticipant?.(p.id)}
                            className="zm-btn-danger px-2 py-1 text-[11px]"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Dedicated Host Security & Moderation Controls */}
          <div className="flex flex-col gap-3 p-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--fg-secondary)' }}>
              Security & Moderation
            </h3>

            <button
              type="button"
              onClick={onMuteAll}
              className="zm-btn-secondary w-full py-2 text-xs"
            >
              Mute All Participants
            </button>

            <button
              type="button"
              disabled={!anyHandsRaised}
              onClick={onLowerAllHands}
              className="zm-btn-secondary w-full py-2 text-xs disabled:opacity-45"
            >
              Lower All Hands
            </button>

            <button
              type="button"
              onClick={onToggleLock}
              aria-pressed={meetingLocked}
              className="zm-btn-secondary w-full py-2 text-xs"
              style={meetingLocked ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : undefined}
            >
              <LockIcon locked={meetingLocked} className="h-3.5 w-3.5" />
              <span>{meetingLocked ? 'Unlock Meeting' : 'Lock Meeting'}</span>
            </button>

            {isHost && (
              <label
                className="flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-primary)' }}
              >
                <span>Enable Waiting Room</span>
                <input
                  type="checkbox"
                  checked={waitingRoomEnabled}
                  disabled={togglingSettings}
                  onChange={onToggleWaitingRoom}
                  className="h-4 w-4 accent-[#2D8CFF]"
                />
              </label>
            )}

            <button
              type="button"
              onClick={async () => {
                await onInviteCopy?.();
                setCopiedInvite(true);
                setTimeout(() => setCopiedInvite(false), 1800);
              }}
              className="zm-btn-primary mt-auto w-full py-2 text-xs"
            >
              {copiedInvite ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
              <span>{copiedInvite ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
