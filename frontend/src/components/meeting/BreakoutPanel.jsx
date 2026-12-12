import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { LoadingSpinner } from '../StatusAlerts';
import { CloseXIcon, ReturnMainRoomIcon, SendPlaneIcon } from './CallIcons';

export function BreakoutPanel({
  meetingCode,
  breakoutState,
  participants,
  myParticipantId,
  isHost,
  busy,
  onCreateRooms,
  onAssignParticipant,
  onOpenRooms,
  onCloseRooms,
  onBroadcast,
  onJoinRoom,
  onClose,
}) {
  const [roomCount, setRoomCount] = useState(2);
  const [assignmentMode, setAssignmentMode] = useState('auto');
  const [roomNames, setRoomNames] = useState(['Breakout Room 1', 'Breakout Room 2']);
  const [broadcastText, setBroadcastText] = useState('');
  const [draggedPeerId, setDraggedPeerId] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);
  const dialogRef = useRef(null);
  useFocusTrap(true, dialogRef, onClose);

  const rooms = breakoutState?.rooms || [];
  const isOpen = Boolean(breakoutState?.open);

  useEffect(() => {
    const count = Math.min(50, Math.max(2, Number(roomCount) || 2));
    setRoomNames((prev) =>
      Array.from({ length: count }, (_, idx) => prev[idx] ?? `Breakout Room ${idx + 1}`)
    );
  }, [roomCount]);

  const assignmentByParticipant = {};
  rooms.forEach((room) => {
    (room.participants || []).forEach((p) => {
      assignmentByParticipant[String(p.participantId)] = room;
    });
  });

  const myAssignedRoom = assignmentByParticipant[String(myParticipantId)] || null;
  const assignableParticipants = participants || [];
  const unassignedParticipants = assignableParticipants.filter(
    (p) => !assignmentByParticipant[String(p.id)]
  );

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const clamped = Math.min(50, Math.max(2, Number(roomCount) || 2));
    const normalizedNames = roomNames
      .slice(0, clamped)
      .map((name, idx) => (name && name.trim() ? name.trim() : `Breakout Room ${idx + 1}`));
    await onCreateRooms({
      count: clamped,
      assignmentMode,
      names: normalizedNames,
    });
  };

  const handleBroadcastSubmit = async (e) => {
    e.preventDefault();
    if (!broadcastText.trim()) {
      return;
    }
    const ok = await onBroadcast(broadcastText.trim());
    if (ok) {
      setBroadcastText('');
    }
  };

  const handleDropToTarget = async (e, targetRoomId) => {
    e.preventDefault();
    setDragOverTarget(null);
    const rawId = e.dataTransfer?.getData('text/plain') || draggedPeerId;
    setDraggedPeerId(null);
    const participantId = Number(rawId);
    if (!participantId || Number.isNaN(participantId) || busy) {
      return;
    }
    await onAssignParticipant({
      assignments: [{ participantId, roomId: targetRoomId ?? null }],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="breakout-modal-title"
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#333333] bg-[#222222] text-white shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <h2
              id="breakout-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Breakout Rooms
            </h2>
            {isOpen && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                In Progress
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close breakout rooms modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <CloseXIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div tabIndex={0} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {isHost && (
            <form
              onSubmit={handleCreateSubmit}
              className="space-y-3 rounded-xl border border-slate-700 bg-slate-800/60 p-3.5"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-400">
                Step 1: Setup Rooms (2–50)
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="breakout-count"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Number of Rooms (2–50)
                  </label>
                  <input
                    id="breakout-count"
                    type="number"
                    min={2}
                    max={50}
                    value={roomCount}
                    onChange={(e) => setRoomCount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100"
                  />
                </div>
                <div className="flex flex-col justify-end pb-1">
                  <label
                    htmlFor="breakout-auto-toggle"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200"
                  >
                    <input
                      id="breakout-auto-toggle"
                      type="checkbox"
                      checked={assignmentMode === 'auto'}
                      onChange={(e) =>
                        setAssignmentMode(e.target.checked ? 'auto' : 'manual')
                      }
                      className="h-4 w-4 rounded border-slate-500 text-blue-600"
                    />
                    <span>Auto-assign participants</span>
                  </label>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  Room Names
                </p>
                <div className="grid max-h-36 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {roomNames.map((name, idx) => (
                    <input
                      key={idx}
                      type="text"
                      maxLength={100}
                      value={name}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setRoomNames((prev) =>
                          prev.map((item, i) => (i === idx ? nextVal : item))
                        );
                      }}
                      placeholder={`Breakout Room ${idx + 1}`}
                      aria-label={`Name for breakout room ${idx + 1}`}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy
                    ? 'Working...'
                    : rooms.length > 0
                    ? 'Recreate Breakout Rooms'
                    : 'Create Breakout Rooms'}
                </button>
                {rooms.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onAssignParticipant({ autoAssign: true })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Auto-Assign Evenly
                  </button>
                )}
              </div>
            </form>
          )}

          {busy && (
            <div className="flex justify-center py-2">
              <LoadingSpinner size="sm" label="Updating breakout rooms..." />
            </div>
          )}

          {!isHost && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
              {isOpen && myAssignedRoom ? (
                <p>
                  You are currently in <strong>{myAssignedRoom.name}</strong>. You will return to
                  the main session automatically when the host closes breakout rooms.
                </p>
              ) : (
                <p>
                  You are in the Main Session. When the host opens breakout rooms, you will be moved
                  to your assigned room automatically.
                </p>
              )}
            </div>
          )}

          {rooms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No breakout rooms created yet.
            </div>
          ) : (
            <div className="space-y-3">
              {isHost && (
                <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-800/40 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400">
                    Step 3: Open &amp; Control Rooms
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isOpen ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onOpenRooms}
                        className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Open Rooms
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onCloseRooms}
                        className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Close All Rooms
                      </button>
                    )}
                    {myAssignedRoom && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onJoinRoom(0)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-700 bg-purple-900/30 px-3 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-900/50"
                      >
                        <ReturnMainRoomIcon className="h-3.5 w-3.5" />
                        <span>Return to Main</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isHost && isOpen && (
                <form onSubmit={handleBroadcastSubmit} className="flex gap-2">
                  <input
                    type="text"
                    value={broadcastText}
                    onChange={(e) => setBroadcastText(e.target.value)}
                    placeholder="Broadcast a message to all breakout rooms..."
                    aria-label="Broadcast message to all breakout rooms"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy || !broadcastText.trim()}
                    aria-label="Send broadcast message"
                    title="Send broadcast"
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <SendPlaneIcon className="h-3.5 w-3.5" />
                    <span>Broadcast</span>
                  </button>
                </form>
              )}

              {/* Unassigned Main Session Dropzone (Host Drag & Drop) */}
              {isHost && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverTarget('main');
                  }}
                  onDragLeave={() => setDragOverTarget((curr) => (curr === 'main' ? null : curr))}
                  onDrop={(e) => handleDropToTarget(e, null)}
                  className={`rounded-xl border p-3 transition ${
                    dragOverTarget === 'main'
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/40'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-400">
                      Step 2: Assign Participants — Main / Unassigned ({unassignedParticipants.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Drag participants onto a room below
                    </span>
                  </div>
                  {unassignedParticipants.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      All participants are assigned to rooms (drop here to move back to main).
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {unassignedParticipants.map((p) => (
                        <span
                          key={p.id}
                          draggable={!busy}
                          onDragStart={(e) => {
                            setDraggedPeerId(String(p.id));
                            e.dataTransfer?.setData('text/plain', String(p.id));
                          }}
                          className="cursor-grab rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 shadow-sm active:cursor-grabbing dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {p.displayName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Room Cards (Drop Targets) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {rooms.map((room) => {
                  const isHostHere = myAssignedRoom?.id === room.id;
                  const count = room.participantCount ?? room.participants?.length ?? 0;
                  return (
                    <div
                      key={room.id}
                      onDragOver={(e) => {
                        if (!isHost) return;
                        e.preventDefault();
                        setDragOverTarget(String(room.id));
                      }}
                      onDragLeave={() =>
                        setDragOverTarget((curr) => (curr === String(room.id) ? null : curr))
                      }
                      onDrop={(e) => isHost && handleDropToTarget(e, room.id)}
                      className={`rounded-xl border p-3 transition ${
                        dragOverTarget === String(room.id)
                          ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-slate-100">
                          {room.name} ({count})
                        </span>
                        {isHost && isOpen && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={busy || isHostHere}
                              onClick={() => onJoinRoom(room.id)}
                              className="rounded-md bg-blue-900/50 px-2.5 py-1 text-[11px] font-semibold text-blue-200 hover:bg-blue-800/70 disabled:opacity-50"
                            >
                              {isHostHere ? 'Joined' : 'Join'}
                            </button>
                            {meetingCode && (
                              <a
                                href={`/meeting/${encodeURIComponent(meetingCode)}?breakoutRoomId=${room.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${room.name} in new tab`}
                                title="Open breakout room in new tab"
                                className="rounded-md border border-slate-600 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                              >
                                ↗
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {!room.participants || room.participants.length === 0 ? (
                        <p className="mt-2 text-[11px] text-slate-400">
                          {isHost ? 'Drop participant here' : 'No participants assigned'}
                        </p>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {room.participants.map((p) => (
                            <span
                              key={p.participantId}
                              draggable={isHost && !busy}
                              onDragStart={(e) => {
                                if (!isHost) return;
                                setDraggedPeerId(String(p.participantId));
                                e.dataTransfer?.setData('text/plain', String(p.participantId));
                              }}
                              className={`rounded-full px-2.5 py-0.5 text-xs ${
                                isHost
                                  ? 'cursor-grab border border-slate-200 bg-slate-100 text-slate-800 active:cursor-grabbing dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {p.displayName}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Accessible Dropdown Assignment Fallback */}
              {isHost && assignableParticipants.length > 0 && (
                <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Quick Dropdown Assignment
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {assignableParticipants.map((p) => {
                      const assigned = assignmentByParticipant[String(p.id)];
                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-slate-800 dark:text-slate-200">
                            {p.displayName}
                          </span>
                          <select
                            aria-label={`Assign ${p.displayName} to breakout room`}
                            value={assigned ? String(assigned.id) : ''}
                            disabled={busy}
                            onChange={(e) =>
                              onAssignParticipant({
                                assignments: [
                                  {
                                    participantId: p.id,
                                    roomId: e.target.value ? Number(e.target.value) : null,
                                  },
                                ],
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="">Main Room</option>
                            {rooms.map((r) => (
                              <option key={r.id} value={String(r.id)}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
