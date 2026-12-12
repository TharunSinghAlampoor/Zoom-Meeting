import { useEffect, useMemo, useRef, useState } from 'react';
import { extractApiError } from '../api/errors';
import { buildMeetingInviteLink, inviteMeetingEmails } from '../api/meetings';
import { useToast } from '../context/ToastContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  buildMeetingInvitationText,
  copyTextSafely,
  shareMeetingWithFallback,
} from '../utils/meetingShare';
import { LoadingSpinner } from './StatusAlerts';

function parseEmailTokens(raw) {
  const seen = new Set();
  const list = [];
  for (const part of (raw || '').split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(trimmed);
    }
  }
  return list;
}

/**
 * Shared Invite modal for Dashboard rows and In-Meeting Host toolbar.
 * Accepts comma/space/newline separated emails and shows per-recipient sent/failed results.
 */
export function InviteModal({
  open,
  meeting,
  variant = 'dashboard',
  onClose,
}) {
  const toast = useToast();
  const dialogRef = useRef(null);
  const [rawEmails, setRawEmails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);

  const meetingCode = meeting?.meetingCode || meeting?.code || '';
  const meetingTitle = meeting?.title || `Meeting ${meetingCode}`;
  const inviteLink = useMemo(() => buildMeetingInviteLink(meetingCode), [meetingCode]);
  const invitationDetails = useMemo(
    () => buildMeetingInvitationText(meeting || {}),
    [meeting]
  );
  const parsedEmails = useMemo(() => parseEmailTokens(rawEmails), [rawEmails]);

  useFocusTrap(Boolean(open), dialogRef, onClose);

  useEffect(() => {
    if (!open) {
      setRawEmails('');
      setError('');
      setResult(null);
      setCopiedLink(false);
      setCopiedDetails(false);
      setSubmitting(false);
    }
  }, [open, meetingCode]);

  if (!open || !meetingCode) {
    return null;
  }

  const isMeetingTheme = variant === 'meeting';

  const handleCopyLink = async () => {
    const ok = await copyTextSafely(inviteLink);
    if (ok) {
      setCopiedLink(true);
      toast.success('Invite link copied');
      setTimeout(() => setCopiedLink(false), 1800);
    } else {
      toast.info(`Invite link: ${inviteLink}`);
    }
  };

  const handleCopyDetails = async () => {
    const ok = await copyTextSafely(invitationDetails);
    if (ok) {
      setCopiedDetails(true);
      toast.success('Meeting details copied');
      setTimeout(() => setCopiedDetails(false), 1800);
    } else {
      toast.error('Unable to copy meeting details.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (parsedEmails.length === 0) {
      setError('Enter at least one email address separated by commas.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await inviteMeetingEmails(meetingCode, parsedEmails);
      setResult(response);
      if (response.failedCount === 0) {
        toast.success(`Sent ${response.sentCount} calendar invite${response.sentCount === 1 ? '' : 's'}`);
      } else if (response.sentCount > 0) {
        toast.warning(
          `Sent ${response.sentCount}, failed ${response.failedCount} invite${response.failedCount === 1 ? '' : 's'}`
        );
      } else {
        toast.error('Failed to send email invites.');
      }
    } catch (err) {
      const message = extractApiError(err, 'Failed to send email invitations.');
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-modal-title"
        tabIndex={-1}
        className={
          isMeetingTheme
            ? 'w-full max-w-lg rounded-2xl border p-5 shadow-2xl'
            : 'w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
        }
        style={
          isMeetingTheme
            ? {
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border)',
                color: 'var(--fg-primary)',
              }
            : undefined
        }
      >
        <div
          className={
            isMeetingTheme
              ? 'flex items-start justify-between gap-3 border-b pb-3'
              : 'flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800'
          }
          style={isMeetingTheme ? { borderColor: 'var(--border)' } : undefined}
        >
          <div className="min-w-0">
            <h2 id="invite-modal-title" className="text-base font-bold truncate">
              Invite People to Meeting
            </h2>
            <p
              className={
                isMeetingTheme ? 'mt-0.5 text-xs truncate' : 'mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate'
              }
              style={isMeetingTheme ? { color: 'var(--fg-secondary)' } : undefined}
            >
              {meetingTitle} &middot; <span className="font-semibold tabular-nums">{meetingCode}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite modal"
            className={
              isMeetingTheme
                ? 'flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#2D2D2D]'
                : 'flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }
            style={isMeetingTheme ? { color: 'var(--fg-secondary)' } : undefined}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Quick Join Link, Details & Share Bar */}
          <div
            className={
              isMeetingTheme
                ? 'space-y-2 rounded-lg border px-3 py-2 text-xs'
                : 'space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/60'
            }
            style={
              isMeetingTheme
                ? { borderColor: 'var(--border)', backgroundColor: 'var(--bg-primary)' }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium tabular-nums opacity-90">{inviteLink}</span>
              <button
                type="button"
                onClick={handleCopyLink}
                className={
                  isMeetingTheme
                    ? 'zm-btn-secondary shrink-0 px-2.5 py-1 text-xs'
                    : 'shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                }
              >
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-current/10 pt-2">
              <button
                type="button"
                onClick={handleCopyDetails}
                className={
                  isMeetingTheme
                    ? 'zm-btn-secondary px-2.5 py-1 text-xs'
                    : 'rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                }
              >
                {copiedDetails ? 'Copied Details' : 'Copy Meeting Details'}
              </button>
              <button
                type="button"
                onClick={() => shareMeetingWithFallback(meeting, toast)}
                className={
                  isMeetingTheme
                    ? 'zm-btn-secondary px-2.5 py-1 text-xs'
                    : 'rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-400'
                }
              >
                Share
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="invite-emails-input"
                className={
                  isMeetingTheme
                    ? 'block text-xs font-semibold'
                    : 'block text-xs font-semibold text-slate-700 dark:text-slate-200'
                }
                style={isMeetingTheme ? { color: 'var(--fg-secondary)' } : undefined}
              >
                Email addresses (comma-separated)
              </label>
              <span
                className={
                  isMeetingTheme ? 'text-[11px]' : 'text-[11px] text-slate-500 dark:text-slate-400'
                }
                style={isMeetingTheme ? { color: 'var(--fg-secondary)' } : undefined}
              >
                {parsedEmails.length} recipient{parsedEmails.length === 1 ? '' : 's'}
              </span>
            </div>
            <textarea
              id="invite-emails-input"
              rows={3}
              value={rawEmails}
              onChange={(e) => setRawEmails(e.target.value)}
              placeholder="alice@example.com, bob@example.com"
              className={
                isMeetingTheme
                  ? 'zm-input mt-1.5 w-full px-3 py-2 text-sm'
                  : 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100'
              }
            />
            <p
              className={
                isMeetingTheme ? 'mt-1 text-[11px]' : 'mt-1 text-[11px] text-slate-500 dark:text-slate-400'
              }
              style={isMeetingTheme ? { color: 'var(--fg-muted)' } : undefined}
            >
              Includes the meeting join link and an RFC-5545 calendar attachment (.ics).
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400"
            >
              {error}
            </div>
          )}

          {result && (
            <div
              aria-live="polite"
              aria-label="Invite delivery summary"
              className={
                isMeetingTheme
                  ? 'space-y-2 rounded-lg border p-3 text-xs'
                  : 'space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50'
              }
              style={
                isMeetingTheme
                  ? { borderColor: 'var(--border)', backgroundColor: 'var(--bg-primary)' }
                  : undefined
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  Sent: <span className="text-emerald-500">{result.sentCount}</span> &middot; Failed:{' '}
                  <span className="text-red-500">{result.failedCount}</span>
                </span>
                {result.testMode && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                    Test mode (EMAIL_API_KEY unset)
                  </span>
                )}
              </div>

              {Array.isArray(result.results) && result.results.length > 0 && (
                <ul className="max-h-36 space-y-1 overflow-y-auto pt-1">
                  {result.results.map((item) => {
                    const ok = item.status === 'SENT';
                    return (
                      <li
                        key={item.email}
                        className="flex items-center justify-between gap-2 rounded px-2 py-1"
                        style={
                          isMeetingTheme ? { backgroundColor: 'var(--bg-secondary)' } : undefined
                        }
                      >
                        <span className="truncate font-mono">{item.email}</span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            ok
                              ? 'bg-emerald-500/20 text-emerald-500'
                              : 'bg-red-500/20 text-red-500'
                          }`}
                        >
                          {ok ? 'SENT' : `FAILED${item.error ? `: ${item.error}` : ''}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={
                isMeetingTheme
                  ? 'zm-btn-secondary px-4 py-2 text-xs'
                  : 'rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'
              }
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting || parsedEmails.length === 0}
              className={
                isMeetingTheme
                  ? 'zm-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs disabled:opacity-50'
                  : 'inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50'
              }
            >
              {submitting && <LoadingSpinner size="sm" label="Sending" />}
              <span>{submitting ? 'Sending...' : 'Send Invites'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
