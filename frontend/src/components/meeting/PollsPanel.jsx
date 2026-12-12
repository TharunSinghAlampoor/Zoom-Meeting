import { useRef, useState } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { LoadingSpinner } from '../StatusAlerts';
import { CloseXIcon } from './CallIcons';

export function isPollLive(poll) {
  return poll?.status === 'LAUNCHED' || poll?.status === 'LIVE';
}

export function isMultipleChoicePoll(poll) {
  return poll?.type === 'MULTIPLE_CHOICE' || Boolean(poll?.allowMultiple);
}

function sameSelection(a = [], b = []) {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(Number));
  return b.every((id) => setA.has(Number(id)));
}

/**
 * Shared horizontal bar chart for poll results, displaying percentages and (for hosts) voter names.
 */
export function PollResultsBreakdown({
  options = [],
  totalVotes = 0,
  isHost = false,
  detailedOptions = null,
}) {
  const sumVotes =
    totalVotes > 0
      ? totalVotes
      : options.reduce((acc, o) => acc + (o.voteCount || 0), 0);

  return (
    <div className="space-y-2.5">
      {options.map((opt) => {
        const count = opt.voteCount || 0;
        const pct =
          typeof opt.percentage === 'number'
            ? opt.percentage
            : sumVotes === 0
            ? 0
            : Math.round((count * 1000) / sumVotes) / 10;
        const detailMatch = detailedOptions?.find((d) => Number(d.id) === Number(opt.id));
        const voters = isHost ? detailMatch?.voters ?? opt.voters ?? null : null;

        return (
          <div key={opt.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium" style={{ color: 'var(--fg-primary)' }}>
                {opt.text}
              </span>
              <span
                className="shrink-0 font-mono text-[11px] tabular-nums"
                style={{ color: 'var(--fg-secondary)' }}
              >
                {count} ({pct}%)
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--bg-tertiary)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(0, pct))}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
            {isHost && Array.isArray(voters) && (
              <p className="text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
                Voters: {voters.length > 0 ? voters.join(', ') : 'None yet'}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Live banner that slides down for all participants when a poll is launched: "Poll: [question]".
 */
export function ActivePollBanner({
  poll,
  isHost,
  busy,
  onVotePoll,
  onEndPoll,
  onDismiss,
}) {
  const [selectedIds, setSelectedIds] = useState(null);
  const multiple = isMultipleChoicePoll(poll);
  const committedIds = poll.mySelectedOptionIds ?? [];
  const currentSelection = selectedIds ?? committedIds;
  const alreadySubmittedSame =
    committedIds.length > 0 && sameSelection(currentSelection, committedIds);
  const totalVotes =
    poll.totalVotes ?? (poll.options || []).reduce((acc, o) => acc + (o.voteCount || 0), 0);

  const toggleOption = (optionId) => {
    setSelectedIds((prev) => {
      const base = prev ?? poll.mySelectedOptionIds ?? [];
      if (!multiple) {
        return [optionId];
      }
      return base.includes(optionId)
        ? base.filter((id) => id !== optionId)
        : [...base, optionId];
    });
  };

  return (
    <div
      role="region"
      aria-label={`Live poll: ${poll.question}`}
      className="zm-banner-slide-down border-b px-4 py-3 shadow-lg"
      style={{
        backgroundColor: 'rgba(26, 26, 26, 0.96)',
        borderColor: 'var(--border)',
        color: 'var(--fg-primary)',
      }}
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
              style={{ backgroundColor: 'rgba(40, 167, 69, 0.2)', color: '#6ee7b7' }}
            >
              Live Poll
            </span>
            <p className="text-sm font-semibold" style={{ color: 'var(--fg-primary)' }}>
              Poll: {poll.question}
            </p>
            {isHost && (
              <span className="text-xs" style={{ color: 'var(--fg-secondary)' }}>
                ({poll.totalVoters || 0} voter{poll.totalVoters === 1 ? '' : 's'})
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {(poll.options || []).map((opt) => {
              const checked = currentSelection.includes(opt.id);
              const pct =
                typeof opt.percentage === 'number'
                  ? opt.percentage
                  : totalVotes === 0
                  ? 0
                  : Math.round(((opt.voteCount || 0) * 1000) / totalVotes) / 10;

              return (
                <label
                  key={opt.id}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition"
                  style={{
                    borderColor: checked ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: checked ? 'var(--accent-muted)' : 'var(--bg-secondary)',
                    color: 'var(--fg-primary)',
                  }}
                >
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    name={`banner-poll-${poll.id}`}
                    checked={checked}
                    onChange={() => toggleOption(opt.id)}
                    className="accent-[#2D8CFF]"
                  />
                  <span>{opt.text}</span>
                  {isHost && (
                    <span className="font-mono text-[11px]" style={{ color: '#93c5fd' }}>
                      {opt.voteCount || 0} ({pct}%)
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={busy || currentSelection.length === 0 || alreadySubmittedSame}
            onClick={() => onVotePoll(poll.id, currentSelection)}
            className="zm-btn-primary px-3.5 py-1.5 text-xs disabled:opacity-50"
          >
            {alreadySubmittedSame
              ? 'Submitted'
              : committedIds.length > 0
              ? 'Update Vote'
              : 'Submit'}
          </button>
          {isHost && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onEndPoll(poll.id)}
              className="zm-btn-danger px-3 py-1.5 text-xs disabled:opacity-50"
            >
              End
            </button>
          )}
          <button
            type="button"
            onClick={() => onDismiss(poll.id)}
            aria-label="Dismiss poll banner"
            className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <CloseXIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shared Results Modal broadcast to all participants when the host clicks "Share Results".
 */
export function SharedPollResultsModal({ results, isHost, onClose }) {
  const modalRef = useRef(null);
  useFocusTrap(Boolean(results), modalRef, onClose);

  if (!results) {
    return null;
  }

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
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shared-poll-results-title"
        tabIndex={-1}
        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          borderColor: 'var(--border)',
          color: 'var(--fg-primary)',
        }}
      >
        <div
          className="flex items-start justify-between gap-3 border-b pb-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <p
              className="text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--accent)' }}
            >
              Shared Poll Results
            </p>
            <h2
              id="shared-poll-results-title"
              className="mt-0.5 text-base font-bold"
              style={{ color: 'var(--fg-primary)' }}
            >
              {results.question}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--fg-secondary)' }}>
              {results.totalVoters || 0} voter{results.totalVoters === 1 ? '' : 's'} &middot;{' '}
              {results.totalVotes || 0} total vote{results.totalVotes === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shared poll results"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <CloseXIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">
          <PollResultsBreakdown
            options={results.options || []}
            totalVotes={results.totalVotes || 0}
            isHost={isHost}
          />
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="zm-btn-secondary px-4 py-2 text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Full Polls Management & Voting Modal opened from the bottom toolbar "Polls" icon.
 */
export function PollsPanel({
  polls,
  detailedResultsByPoll = {},
  isHost,
  busy,
  onCreatePoll,
  onLaunchPoll,
  onVotePoll,
  onEndPoll,
  onFetchResults,
  onShareResults,
  onExportPoll,
  onClose,
}) {
  const [question, setQuestion] = useState('');
  const [pollType, setPollType] = useState('SINGLE_CHOICE');
  const [options, setOptions] = useState(['', '']);
  const [draftVotes, setDraftVotes] = useState({});
  const dialogRef = useRef(null);
  useFocusTrap(true, dialogRef, onClose);

  const handleOptionChange = (idx, val) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  };

  const handleAddOption = () => {
    if (options.length < 10) {
      setOptions((prev) => [...prev, '']);
    }
  };

  const handleRemoveOption = (idx) => {
    if (options.length <= 2) {
      return;
    }
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const submitCreate = async (launchImmediately) => {
    const cleaned = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleaned.length < 2) {
      return;
    }
    const ok = await onCreatePoll({
      question: question.trim(),
      type: pollType,
      allowMultiple: pollType === 'MULTIPLE_CHOICE',
      launchImmediately,
      options: cleaned,
    });
    if (ok) {
      setQuestion('');
      setPollType('SINGLE_CHOICE');
      setOptions(['', '']);
    }
  };

  const toggleDraftVote = (poll, optionId) => {
    const multiple = isMultipleChoicePoll(poll);
    setDraftVotes((prev) => {
      const current = prev[poll.id] || poll.mySelectedOptionIds || [];
      if (!multiple) {
        return { ...prev, [poll.id]: [optionId] };
      }
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...prev, [poll.id]: next };
    });
  };

  const canCreate = Boolean(question.trim()) && options.filter((o) => o.trim()).length >= 2;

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
        aria-labelledby="polls-modal-title"
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#333333] bg-[#222222] text-white shadow-2xl"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2
            id="polls-modal-title"
            className="text-base font-bold"
            style={{ color: 'var(--fg-primary)' }}
          >
            Meeting Polls
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close polls modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <CloseXIcon className="h-4 w-4" />
          </button>
        </div>

        <div tabIndex={0} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {isHost && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitCreate(true);
              }}
              className="space-y-3 rounded-xl border p-3.5"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--bg-primary)',
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="poll-question"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    Question
                  </label>
                  <input
                    id="poll-question"
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask participants a question..."
                    className="zm-input mt-1 w-full px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="poll-type"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    Poll Type
                  </label>
                  <select
                    id="poll-type"
                    value={pollType}
                    onChange={(e) => setPollType(e.target.value)}
                    className="zm-input mt-1 w-full px-2.5 py-1.5 text-sm"
                  >
                    <option value="SINGLE_CHOICE">Single Choice</option>
                    <option value="MULTIPLE_CHOICE">Multiple Choice</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium" style={{ color: 'var(--fg-secondary)' }}>
                    Options ({options.length}/10)
                  </span>
                  {options.length < 10 && (
                    <button
                      type="button"
                      onClick={handleAddOption}
                      className="text-xs font-semibold hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      + Add option
                    </button>
                  )}
                </div>
                {options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Poll option ${idx + 1}`}
                      className="zm-input w-full px-2.5 py-1.5 text-xs"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(idx)}
                        aria-label={`Remove option ${idx + 1}`}
                        title="Remove option"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border hover:bg-[#3A2022]"
                        style={{
                          borderColor: 'var(--border)',
                          color: 'var(--fg-secondary)',
                        }}
                      >
                        <CloseXIcon className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy || !canCreate}
                  onClick={() => submitCreate(false)}
                  className="zm-btn-secondary px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="submit"
                  disabled={busy || !canCreate}
                  className="zm-btn-primary flex-1 px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  Create &amp; Launch
                </button>
              </div>
            </form>
          )}

          {busy && (
            <div className="flex justify-center py-2">
              <LoadingSpinner size="sm" label="Syncing poll..." />
            </div>
          )}

          {polls.length === 0 ? (
            <div
              className="rounded-xl border border-dashed py-8 text-center text-xs"
              style={{
                borderColor: 'var(--border)',
                color: 'var(--fg-secondary)',
              }}
            >
              No polls have been created yet.
            </div>
          ) : (
            <div className="space-y-3">
              {polls.map((poll) => {
                const live = isPollLive(poll);
                const multiple = isMultipleChoicePoll(poll);
                const committed = poll.mySelectedOptionIds || [];
                const selected = draftVotes[poll.id] ?? committed;
                const alreadySubmittedSame =
                  committed.length > 0 && sameSelection(selected, committed);
                const detailed = detailedResultsByPoll[poll.id] || null;
                const totalVotes =
                  poll.totalVotes ??
                  (poll.options || []).reduce((acc, o) => acc + (o.voteCount || 0), 0);

                return (
                  <div
                    key={poll.id}
                    className="space-y-3 rounded-xl border p-3.5"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--bg-primary)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold" style={{ color: 'var(--fg-primary)' }}>
                          {poll.question}
                        </h3>
                        <p className="mt-0.5 text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
                          {multiple ? 'Multiple choice' : 'Single choice'}
                          {isHost
                            ? ` · ${poll.totalVoters || 0} voter${poll.totalVoters === 1 ? '' : 's'}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={
                          live
                            ? { backgroundColor: 'rgba(40, 167, 69, 0.2)', color: '#6ee7b7' }
                            : poll.status === 'ENDED'
                            ? { backgroundColor: 'var(--bg-tertiary)', color: 'var(--fg-secondary)' }
                            : { backgroundColor: 'rgba(255, 180, 0, 0.2)', color: 'var(--warning)' }
                        }
                      >
                        {poll.status}
                      </span>
                    </div>

                    {live ? (
                      <div className="space-y-2">
                        {(poll.options || []).map((opt) => {
                          const pct =
                            typeof opt.percentage === 'number'
                              ? opt.percentage
                              : totalVotes === 0
                              ? 0
                              : Math.round(((opt.voteCount || 0) * 1000) / totalVotes) / 10;
                          const checked = selected.includes(opt.id);
                          return (
                            <label key={opt.id} className="block cursor-pointer space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span
                                  className="flex items-center gap-2"
                                  style={{ color: 'var(--fg-primary)' }}
                                >
                                  <input
                                    type={multiple ? 'checkbox' : 'radio'}
                                    name={`poll-${poll.id}`}
                                    checked={checked}
                                    onChange={() => toggleDraftVote(poll, opt.id)}
                                    className="accent-[#2D8CFF]"
                                  />
                                  <span>{opt.text}</span>
                                </span>
                                {isHost && (
                                  <span
                                    className="shrink-0 font-mono text-[11px] tabular-nums"
                                    style={{ color: '#93c5fd' }}
                                  >
                                    {opt.voteCount || 0} ({pct}%)
                                  </span>
                                )}
                              </div>
                              {isHost && (
                                <div
                                  className="h-1.5 w-full overflow-hidden rounded-full"
                                  style={{ backgroundColor: 'var(--bg-tertiary)' }}
                                >
                                  <div
                                    className="h-full rounded-full transition-all duration-300"
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: 'var(--accent)',
                                    }}
                                  />
                                </div>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <PollResultsBreakdown
                        options={poll.options || []}
                        totalVotes={totalVotes}
                        isHost={isHost}
                        detailedOptions={detailed?.options || null}
                      />
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {live && (
                        <button
                          type="button"
                          disabled={busy || selected.length === 0 || alreadySubmittedSame}
                          onClick={() => onVotePoll(poll.id, selected)}
                          className="zm-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                        >
                          {alreadySubmittedSame
                            ? 'Submitted'
                            : committed.length > 0
                            ? 'Update Vote'
                            : 'Submit Vote'}
                        </button>
                      )}

                      {isHost && poll.status === 'DRAFT' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onLaunchPoll(poll.id)}
                          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--success)' }}
                        >
                          Launch
                        </button>
                      )}

                      {isHost && live && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onEndPoll(poll.id)}
                          className="zm-btn-danger px-3 py-1.5 text-xs"
                        >
                          End Poll
                        </button>
                      )}

                      {isHost && poll.status === 'ENDED' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onShareResults(poll.id)}
                            className="zm-btn-primary px-3 py-1.5 text-xs"
                          >
                            Share Results
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onFetchResults(poll.id)}
                            className="zm-btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            {detailed ? 'Refresh Voters' : 'Show Voter Names'}
                          </button>
                        </>
                      )}

                      {isHost && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onExportPoll(poll.id)}
                          className="zm-btn-secondary px-2.5 py-1.5 text-xs"
                        >
                          Export CSV
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
