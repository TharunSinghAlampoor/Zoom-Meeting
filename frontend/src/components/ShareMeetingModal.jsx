import { useMemo, useState } from 'react';
import { Calendar, Check, Copy, ExternalLink, Link2, Mail, Share2, Video } from 'lucide-react';
import { buildGoogleCalendarUrl } from '../api/calendar';
import { buildMeetingInviteLink, openMeetingInNewTab } from '../api/meetings';
import { useToast } from '../context/ToastContext';
import {
  buildMeetingInvitationText,
  copyTextSafely,
  shareMeetingWithFallback,
} from '../utils/meetingShare';
import { Modal } from './common/Modal';

/**
 * Reusable Share & Copy Meeting Details modal shown after creating a meeting or clicking Share.
 */
export function ShareMeetingModal({
  open,
  meeting,
  onClose,
  onOpenEmailInvite,
  onNavigate,
}) {
  const toast = useToast();
  const [copiedMode, setCopiedMode] = useState(''); // '' | 'details' | 'link' | 'code'

  const meetingCode = meeting?.meetingCode || meeting?.code || '';
  const meetingTitle = meeting?.title || (meetingCode ? `Sabha Meeting ${meetingCode}` : 'Sabha Meeting');
  const passcode = meeting?.hostPasscode || meeting?.passcode || '';
  const inviteLink = useMemo(
    () => (meetingCode ? buildMeetingInviteLink(meetingCode) : ''),
    [meetingCode]
  );
  const invitationText = useMemo(
    () => buildMeetingInvitationText(meeting || {}),
    [meeting]
  );
  const hasCalendarTimes = Boolean(meeting?.startTime && meeting?.endTime);

  if (!open || !meeting) {
    return null;
  }

  const markCopied = (mode) => {
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode((curr) => (curr === mode ? '' : curr)), 2000);
  };

  const handleCopyDetails = async () => {
    const ok = await copyTextSafely(invitationText);
    if (ok) {
      markCopied('details');
      toast.success('Meeting details copied');
    } else {
      toast.error('Unable to copy meeting details.');
    }
  };

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    const ok = await copyTextSafely(inviteLink);
    if (ok) {
      markCopied('link');
      toast.success('Meeting link copied');
    } else {
      toast.error('Unable to copy meeting link.');
    }
  };

  const handleNativeShare = async () => {
    await shareMeetingWithFallback(meeting, toast);
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(invitationText)}`;
  const mailtoUrl = `mailto:?subject=${encodeURIComponent(`Invitation: ${meetingTitle}`)}&body=${encodeURIComponent(invitationText)}`;

  return (
    <Modal
      open={Boolean(open)}
      onClose={onClose}
      title={meetingCode ? 'Share Meeting Details' : 'Share Event Details'}
      subtitle={
        meetingCode
          ? 'Copy the complete invitation or share directly with participants.'
          : 'Copy or share your scheduled event details.'
      }
      size="md"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F7F8FA]"
          >
            Done
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyDetails}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F2F3F5]"
            >
              {copiedMode === 'details' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copied Details</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Meeting Details</span>
                </>
              )}
            </button>
            {meetingCode && (
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  openMeetingInNewTab(meetingCode, onNavigate);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B5CFF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#094ED4]"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Start / Join</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#111827]">{meetingTitle}</p>
              {meetingCode && (
                <p className="mt-1 text-xs text-[#6B7280]">
                  Meeting ID:{' '}
                  <span className="font-mono font-semibold text-[#111827]">{meetingCode}</span>
                  {passcode && (
                    <>
                      {' '}
                      &middot; Passcode:{' '}
                      <span className="font-mono font-semibold text-[#0B5CFF]">{passcode}</span>
                    </>
                  )}
                </p>
              )}
            </div>
          </div>

          <pre className="mt-3 max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#E5E7EB] bg-white p-3 font-sans text-xs leading-relaxed text-[#374151]">
            {invitationText}
          </pre>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyDetails}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1F2937]"
            >
              {copiedMode === 'details' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied Details</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Details</span>
                </>
              )}
            </button>

            {inviteLink && (
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
              >
                {copiedMode === 'link' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleNativeShare}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#0B5CFF]/30 bg-[#E6F0FF] px-3 py-1.5 text-xs font-semibold text-[#0B5CFF] hover:bg-[#DBEAFE]"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* Share Channels */}
        <div className="flex flex-wrap items-center gap-2">
          {meetingCode && onOpenEmailInvite && (
            <button
              type="button"
              onClick={() => {
                const current = meeting;
                onClose?.();
                onOpenEmailInvite(current);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
            >
              <Mail className="h-3.5 w-3.5 text-[#0B5CFF]" />
              <span>Invite by Email</span>
            </button>
          )}

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
          >
            <Share2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>WhatsApp</span>
          </a>

          <a
            href={mailtoUrl}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#374151]" />
            <span>Mail App</span>
          </a>

          {hasCalendarTimes && (
            <a
              href={buildGoogleCalendarUrl(meeting)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
            >
              <Calendar className="h-3.5 w-3.5 text-[#0B5CFF]" />
              <span>Google Calendar</span>
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
