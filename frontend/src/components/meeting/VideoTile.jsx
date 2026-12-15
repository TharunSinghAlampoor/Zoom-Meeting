import { useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '../../context/AuthContext';
import {
  VIRTUAL_AVATARS,
  buildVideoCssFilter,
  getVideoEffectOverlayStyle,
  normalizeUserPreferences,
  resolveVirtualBackgroundDef,
} from '../../utils/userPreferences';
import { needsVideoPipeline } from '../../utils/videoEffectsPipeline';
import {
  HandRaisedIcon,
  MicIcon,
  MoreHorizontalIcon,
  PinIcon,
  VideoCameraIcon,
} from './CallIcons';

function getQualityDotCount(level) {
  if (level === 'good') {
    return 3;
  }
  if (level === 'fair') {
    return 2;
  }
  if (level === 'poor') {
    return 1;
  }
  return 0;
}

function getQualityColor(level) {
  if (level === 'good') {
    return 'var(--success)';
  }
  if (level === 'fair') {
    return 'var(--warning)';
  }
  if (level === 'poor') {
    return 'var(--danger)';
  }
  return 'var(--fg-muted)';
}

export function VideoTile({
  participant,
  stream,
  isLocal = false,
  isScreenSharing = false,
  selectedSpeakerId,
  quality,
  reactions = [],
  large = false,
  fullStage = false,
  compact = false,
  isPinned = false,
  isSpotlight = false,
  sfuNeeded = false,
  isHost = false,
  isModerator = false,
  onClick,
  onTogglePin,
  onSpotlight,
  onPromoteCoHost,
  onRemoveParticipant,
}) {
  const videoRef = useRef(null);
  const menuRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [videoRatio, setVideoRatio] = useState(16 / 9);
  const [streamTick, setStreamTick] = useState(0);

  useEffect(() => {
    if (!stream) {
      return undefined;
    }
    const bump = () => setStreamTick((n) => n + 1);
    const attachedTracks = stream.getTracks();
    stream.addEventListener?.('addtrack', bump);
    stream.addEventListener?.('removetrack', bump);
    attachedTracks.forEach((track) => {
      track.addEventListener?.('unmute', bump);
      track.addEventListener?.('mute', bump);
      track.addEventListener?.('ended', bump);
    });
    return () => {
      stream.removeEventListener?.('addtrack', bump);
      stream.removeEventListener?.('removetrack', bump);
      attachedTracks.forEach((track) => {
        track.removeEventListener?.('unmute', bump);
        track.removeEventListener?.('mute', bump);
        track.removeEventListener?.('ended', bump);
      });
    };
  }, [stream]);

  const hasVideo = Boolean(
    stream &&
      stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (participant?.cameraEnabled !== false || isScreenSharing)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) {
      return;
    }
    el.srcObject = stream || null;

    if (el.videoWidth > 0 && el.videoHeight > 0) {
      setVideoRatio(el.videoWidth / el.videoHeight);
    }

    const hasLiveAudio = Boolean(
      stream && stream.getAudioTracks().some((t) => t.readyState === 'live')
    );
    el.muted = Boolean(isLocal || !hasLiveAudio);

    if (stream && stream.getTracks().length > 0 && typeof el.play === 'function') {
      el.play().catch(() => {
        if (!el.muted) {
          el.muted = true;
          el.play().catch(() => {});
        }
      });
    }

    if (!isLocal && selectedSpeakerId && typeof el.setSinkId === 'function') {
      el.setSinkId(selectedSpeakerId).catch(() => {});
    }
  }, [stream, hasVideo, isLocal, selectedSpeakerId, streamTick]);

  // Real-time audio level detection for Zoom green speaking ring.
  useEffect(() => {
    if (!stream || !participant?.micEnabled || isScreenSharing || stream.getAudioTracks().length === 0) {
      setIsSpeaking(false);
      return undefined;
    }

    let timerId = null;
    let audioCtx = null;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) {
        return undefined;
      }
      audioCtx = new Ctor();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      timerId = setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          sum += data[i];
        }
        const avg = sum / data.length;
        setIsSpeaking(avg > 14);
      }, 220);
    } catch {
      setIsSpeaking(false);
    }

    return () => {
      if (timerId) {
        clearInterval(timerId);
      }
      audioCtx?.close?.().catch(() => {});
    };
  }, [stream, participant?.micEnabled, isScreenSharing]);

  useEffect(() => {
    const onOutside = (e) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const rawName = (participant?.displayName || '?').trim();
  const initials = rawName
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const qualityLevel = quality?.level || 'unknown';
  const filledDots = getQualityDotCount(qualityLevel);
  const dotColor = getQualityColor(qualityLevel);
  const metricParts = [];
  if (typeof quality?.rttMs === 'number') {
    metricParts.push(`RTT ${quality.rttMs} ms`);
  }
  if (typeof quality?.jitterMs === 'number') {
    metricParts.push(`Jitter ${quality.jitterMs} ms`);
  }
  if (typeof quality?.packetsLost === 'number') {
    metricParts.push(`Loss ${quality.packetsLost}`);
  }
  const rttLabel = metricParts.length > 0 ? metricParts.join(' · ') : `Connection: ${qualityLevel}`;

  const canShowHostControls = isHost || isModerator;
  const hasMenuActions = Boolean(
    onTogglePin ||
      (canShowHostControls && onSpotlight) ||
      (isHost && !isLocal && participant?.role === 'PARTICIPANT' && onPromoteCoHost) ||
      (isModerator && !isLocal && participant?.role !== 'HOST' && onRemoveParticipant)
  );

  const auth = useContext(AuthContext);
  const prefs = normalizeUserPreferences(auth?.preferences);
  const videoPrefs = prefs.video;
  const generalPrefs = prefs.general;
  const bgPreset =
    isLocal && !isScreenSharing
      ? resolveVirtualBackgroundDef(videoPrefs)
      : null;
  const avatarPreset =
    isLocal && !isScreenSharing
      ? VIRTUAL_AVATARS.find((av) => av.id === videoPrefs.virtualAvatar && av.id !== 'none')
      : null;
  const isCanvasProcessedLocal =
    isLocal && !isScreenSharing && hasVideo && needsVideoPipeline(videoPrefs);
  const localFilterCss =
    isLocal && !isScreenSharing && !isCanvasProcessedLocal ? buildVideoCssFilter(videoPrefs) : 'none';
  const effectOverlayStyle =
    isLocal && !isScreenSharing && !isCanvasProcessedLocal ? getVideoEffectOverlayStyle(videoPrefs) : null;
  const shouldMirrorLocal = isLocal && !isScreenSharing && videoPrefs.mirrorVideo !== false;
  const effectiveAvatarUrl =
    participant?.avatarUrl || (isLocal ? auth?.user?.avatarUrl : null) || '';
  const showAvatarPhoto = generalPrefs.showAvatars !== false && Boolean(effectiveAvatarUrl);
  const showVideoFeed = hasVideo && (!avatarPreset || isCanvasProcessedLocal);
  const effectiveTileAspectRatio =
    isScreenSharing || (isLocal && videoPrefs.originalRatio) ? videoRatio : 16 / 9;

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={
        onClick
          ? `Pin ${participant?.displayName || 'participant'} in speaker view`
          : undefined
      }
      onClick={(e) => {
        if (onClick && !e.target.closest('[data-tile-menu]')) {
          onClick();
        }
      }}
      onKeyDown={
        onClick
          ? (e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('[data-tile-menu]')) {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`zm-tile zm-tile-enter ${fullStage ? 'is-full-stage' : ''} ${
        showVideoFeed || isScreenSharing ? 'is-video-active' : 'is-camera-off'
      } ${isSpeaking ? 'is-speaking' : ''} ${onClick ? 'is-clickable' : ''} ${
        large && !fullStage ? 'max-h-[75dvh]' : ''
      }`}
      style={{ '--zm-tile-ar': String(effectiveTileAspectRatio) }}
    >
      {/* Screen-reader live speaking status */}
      <span className="sr-only" aria-live="polite">
        {isSpeaking ? `${participant?.displayName || 'Participant'} is speaking` : ''}
      </span>

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        aria-label={`${participant?.displayName || 'Participant'} video stream`}
        onLoadedMetadata={(e) => {
          const vw = e.currentTarget.videoWidth;
          const vh = e.currentTarget.videoHeight;
          if (vw > 0 && vh > 0) {
            setVideoRatio(vw / vh);
          }
        }}
        onResize={(e) => {
          const vw = e.currentTarget.videoWidth;
          const vh = e.currentTarget.videoHeight;
          if (vw > 0 && vh > 0) {
            setVideoRatio(vw / vh);
          }
        }}
        className={`zm-video-touch h-full w-full ${
          isScreenSharing || (isLocal && videoPrefs.originalRatio)
            ? 'bg-[#111317] object-contain'
            : 'object-cover'
        } ${showVideoFeed ? 'block' : 'hidden'}`}
        style={{
          transform: shouldMirrorLocal ? 'scaleX(-1)' : undefined,
          filter: localFilterCss !== 'none' ? localFilterCss : undefined,
        }}
      />

      {showVideoFeed && effectOverlayStyle && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={effectOverlayStyle}
        />
      )}

      {/* Non-video Zoom avatar stage */}
      {!showVideoFeed && (
        <div
          className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#1C2029] via-[#151820] to-[#111317] ${
            compact ? 'p-2' : 'p-4'
          }`}
          style={
            isLocal && bgPreset && videoPrefs.virtualBackground !== 'none'
              ? bgPreset.previewStyle
              : undefined
          }
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-56 w-56 rounded-full bg-[#0B5CFF]/[0.08] blur-3xl"
          />
          {avatarPreset ? (
            <div
              className={`relative flex flex-col items-center justify-center rounded-2xl border border-white/25 font-bold text-white shadow-[0_12px_30px_rgba(11,92,255,0.35)] ${
                fullStage || large
                  ? 'h-24 w-24 text-2xl'
                  : compact
                    ? 'h-10 w-10 text-xs'
                    : 'h-16 w-16 text-base'
              }`}
              style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
            >
              <span>{avatarPreset.badge}</span>
              {!compact && (
                <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-white/85">
                  {avatarPreset.label}
                </span>
              )}
            </div>
          ) : showAvatarPhoto ? (
            <img
              src={effectiveAvatarUrl}
              alt={`${participant?.displayName || 'Participant'} profile`}
              className={`relative rounded-full object-cover shadow-[0_12px_30px_rgba(11,92,255,0.35)] ring-4 ${
                fullStage || large
                  ? 'h-24 w-24'
                  : compact
                    ? 'h-10 w-10'
                    : 'h-14 w-14'
              }`}
              style={{ borderColor: 'var(--zm-avatar-ring, rgba(255,255,255,0.2))' }}
            />
          ) : (
            <div
              className={`relative flex items-center justify-center rounded-full font-bold text-white shadow-[0_12px_30px_rgba(11,92,255,0.35)] ring-4 ring-white/10 ${
                fullStage || large
                  ? 'h-24 w-24 text-3xl'
                  : compact
                    ? 'h-10 w-10 text-sm'
                    : 'h-14 w-14 text-lg'
              }`}
              style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
            >
              {initials || '?'}
            </div>
          )}
          <span
            className={`${compact ? 'mt-1.5 text-xs' : 'mt-3'} max-w-[80%] truncate font-semibold text-white`}
            style={compact ? undefined : { fontSize: 'var(--zm-video-font-size, 15px)' }}
          >
            {participant?.role === 'HOST'
              ? 'Host'
              : participant?.displayName || 'Participant'}
          </span>
          {!compact && (
            <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs font-medium text-[#B4BAC6]">
              <VideoCameraIcon off className="h-3.5 w-3.5 text-[#EB3941]" />
              <span>{avatarPreset ? `Avatar: ${avatarPreset.label}` : 'Camera off'}</span>
            </span>
          )}
        </div>
      )}

      {/* Top-Left Badges (Sharing / Hand Raised / Pin / Spotlight) */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
        {isScreenSharing && (
          <span
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-white shadow"
            style={{ backgroundColor: 'var(--success)' }}
          >
            Sharing
          </span>
        )}
        {participant?.handRaised && (
          <span
            className="zm-hand-pulse inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold shadow"
            style={{ backgroundColor: 'var(--warning)', color: '#1A1A1A' }}
          >
            <HandRaisedIcon className="h-3.5 w-3.5" />
            <span>Hand Raised</span>
          </span>
        )}
        {(isPinned || isSpotlight) && (
          <span
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-white shadow"
            style={{ backgroundColor: 'rgba(26, 26, 26, 0.85)' }}
          >
            <PinIcon className="h-3 w-3" style={{ color: 'var(--accent)' }} />
            <span>{isSpotlight ? 'Spotlight' : 'Pinned'}</span>
          </span>
        )}
        {sfuNeeded && (
          <span
            role="status"
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold shadow"
            style={{ backgroundColor: 'var(--warning)', color: '#1A1A1A' }}
          >
            Audio/Receive Mode
          </span>
        )}
      </div>

      {/* Top-Right: 3-Dot Connection Quality & Hover "..." Host/Tile Menu */}
      <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5" ref={menuRef} data-tile-menu="true">
        {!isLocal && (
          <div
            role="status"
            title={rttLabel}
            aria-label={rttLabel}
            className="inline-flex items-center gap-1 rounded px-2 py-1"
            style={{ backgroundColor: 'rgba(26, 26, 26, 0.8)' }}
          >
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    filledDots === 0
                      ? 'var(--fg-muted)'
                      : idx < filledDots
                      ? dotColor
                      : '#444444',
                }}
              />
            ))}
          </div>
        )}

        {hasMenuActions && (
          <div className="relative zm-tile-actions">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((o) => !o);
              }}
              aria-label={`More actions for ${participant?.displayName || 'participant'}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex h-7 w-7 items-center justify-center rounded text-white transition hover:bg-black/80"
              style={{ backgroundColor: 'rgba(26, 26, 26, 0.85)' }}
            >
              <MoreHorizontalIcon className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label={`Actions for ${participant?.displayName || 'participant'}`}
                className="zm-surface absolute right-0 top-full z-20 mt-1 w-44 p-1 text-xs"
              >
                {onTogglePin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onTogglePin(participant.id);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                  >
                    <PinIcon className="h-3.5 w-3.5" />
                    <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                  </button>
                )}

                {canShowHostControls && onSpotlight && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSpotlight(participant.id);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                  >
                    <span>Spotlight</span>
                  </button>
                )}

                {isHost && !isLocal && participant?.role === 'PARTICIPANT' && onPromoteCoHost && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onPromoteCoHost(participant.id);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                  >
                    <span>Make Co-Host</span>
                  </button>
                )}

                {isModerator && !isLocal && participant?.role !== 'HOST' && onRemoveParticipant && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onRemoveParticipant(participant.id);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-[#2D2D2D]"
                    style={{ color: 'var(--danger)' }}
                  >
                    <span>Remove</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Zoom Reactions (independent burst streams for continuous clicking) */}
      <div
        className={`pointer-events-none absolute inset-x-0 z-20 select-none ${
          compact ? 'bottom-6 h-14' : 'bottom-12 h-24'
        }`}
        aria-hidden="true"
      >
        {reactions.map((item) => {
          const clampedOffset = compact
            ? Math.max(-22, Math.min(22, item.offsetX || 0))
            : item.offsetX || 0;
          return (
            <span
              key={item.id}
              className={`zm-reaction-float absolute bottom-0 left-1/2 -translate-x-1/2 leading-none drop-shadow-md ${
                compact ? 'zm-reaction-float--compact text-2xl' : 'text-3xl'
              }`}
              style={{
                marginLeft: `${clampedOffset}px`,
                textShadow: '0 2px 10px rgba(0, 0, 0, 0.55)',
              }}
            >
              {item.emoji}
            </span>
          );
        })}
      </div>

      {/* Bottom-Left Translucent Dark Pill Badge */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
        <div
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 py-1 backdrop-blur-sm"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.65)' }}
        >
          {participant?.micEnabled === false && (
            <MicIcon muted className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--danger)' }} />
          )}
          {participant?.cameraEnabled === false && !isScreenSharing && (
            <VideoCameraIcon off className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--danger)' }} />
          )}
          <span
            className="zm-tile-name truncate font-semibold text-white"
            style={{ fontSize: 'var(--zm-video-font-size, 13.5px)' }}
          >
            {participant?.role === 'HOST'
              ? 'Host'
              : `${participant?.displayName || 'Participant'}${isLocal ? ' (You)' : ''}`}
          </span>
          {participant?.role === 'CO_HOST' && (
            <span
              className="shrink-0 rounded px-1 py-0.5 text-[9px] font-bold uppercase"
              style={{ backgroundColor: 'var(--accent-muted)', color: 'var(--accent)' }}
            >
              Co-Host
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
