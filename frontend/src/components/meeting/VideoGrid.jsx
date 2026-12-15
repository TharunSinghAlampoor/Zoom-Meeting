import { MicIcon } from './CallIcons';
import { VideoTile } from './VideoTile';

/**
 * Responsive Zoom video grid with Gallery (1 col mobile / 2 col tablet / 3-5 col desktop)
 * and Speaker view (large stage + floating mobile pills / right tablet-desktop strip).
 * Marks the 5th+ participant tile with "SFU needed" when mesh exceeds 4 peers without SFU.
 */
export function VideoGrid({
  viewMode,
  galleryCols,
  screenShareTiles,
  sortedDisplayParticipants,
  spotlightParticipant,
  activeScreenSpotlight,
  thumbnailPeers,
  myParticipantId,
  pinnedParticipantId,
  spotlightId,
  mediaMode,
  webrtc,
  selectedSpeakerId,
  reactionsByParticipant,
  isHost,
  isModerator,
  getParticipantTileStream,
  onTogglePin,
  onSpotlight,
  onSelectSpotlight,
  onPromoteCoHost,
  onRemoveParticipant,
}) {
  const isMeshOverflowWithoutSfu =
    mediaMode !== 'sfu' && sortedDisplayParticipants.length > 4;

  const activeSpeakerLabel =
    activeScreenSpotlight?.participant?.displayName ||
    spotlightParticipant?.displayName ||
    'No active speaker';

  return (
    <section
      role="main"
      tabIndex={0}
      aria-label="Meeting video stage"
      className="relative z-10 h-full min-h-0 flex-1 overflow-y-auto bg-[#111317] px-2.5 py-2.5 sm:px-4 sm:py-3"
    >
      <span className="sr-only" aria-live="polite">
        {viewMode === 'speaker' ? `Active speaker: ${activeSpeakerLabel}` : ''}
      </span>

      {viewMode === 'gallery' ? (
        screenShareTiles.length > 0 ? (
          <div className="flex h-full w-full flex-col gap-3 md:flex-row">
            <div className="zm-stage-container flex h-full min-h-0 flex-1 items-center justify-center">
              {screenShareTiles.length === 1 ? (
                <VideoTile
                  large
                  fullStage
                  participant={screenShareTiles[0].participant}
                  stream={screenShareTiles[0].stream}
                  isLocal={screenShareTiles[0].isLocal}
                  isScreenSharing
                  selectedSpeakerId={selectedSpeakerId}
                  quality={screenShareTiles[0].quality}
                  reactions={reactionsByParticipant[String(screenShareTiles[0].participant?.id)] || []}
                />
              ) : (
                <div className="zm-gallery-grid" data-cols={Math.min(2, screenShareTiles.length)}>
                  {screenShareTiles.map((tile) => (
                    <VideoTile
                      key={tile.key}
                      participant={tile.participant}
                      stream={tile.stream}
                      isLocal={tile.isLocal}
                      isScreenSharing
                      selectedSpeakerId={selectedSpeakerId}
                      quality={tile.quality}
                      reactions={reactionsByParticipant[String(tile.participant?.id)] || []}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-2 overflow-y-auto md:flex md:w-[196px] md:flex-col">
              {sortedDisplayParticipants.map((p, index) => {
                const isLocal = Number(p.id) === Number(myParticipantId);
                return (
                  <VideoTile
                    key={p.id}
                    compact
                    participant={p}
                    stream={getParticipantTileStream(p)}
                    isLocal={isLocal}
                    isScreenSharing={
                      webrtc.activeMode !== 'sfu' &&
                      (Boolean(p.screenSharing) || (isLocal && webrtc.isScreenSharing))
                    }
                    selectedSpeakerId={selectedSpeakerId}
                    quality={webrtc.peerQualities[String(p.id)]}
                    reactions={reactionsByParticipant[String(p.id)] || []}
                    isPinned={Number(p.id) === Number(pinnedParticipantId)}
                    isSpotlight={Number(p.id) === Number(spotlightId)}
                    sfuNeeded={isMeshOverflowWithoutSfu && index >= 4}
                    isHost={isHost}
                    isModerator={isModerator}
                    onTogglePin={onTogglePin}
                    onSpotlight={onSpotlight}
                    onPromoteCoHost={onPromoteCoHost}
                    onRemoveParticipant={onRemoveParticipant}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-full w-full items-center justify-center">
            <div className="zm-gallery-grid" data-cols={galleryCols}>
              {sortedDisplayParticipants.map((p, index) => {
                const isLocal = Number(p.id) === Number(myParticipantId);
                return (
                  <VideoTile
                    key={p.id}
                    participant={p}
                    stream={getParticipantTileStream(p)}
                    isLocal={isLocal}
                    isScreenSharing={
                      Boolean(p.screenSharing) ||
                      (isLocal && webrtc.activeMode !== 'sfu' && webrtc.isScreenSharing)
                    }
                    fullStage={galleryCols === 1}
                    selectedSpeakerId={selectedSpeakerId}
                    quality={webrtc.peerQualities[String(p.id)]}
                    reactions={reactionsByParticipant[String(p.id)] || []}
                    isPinned={Number(p.id) === Number(pinnedParticipantId)}
                    isSpotlight={Number(p.id) === Number(spotlightId)}
                    sfuNeeded={isMeshOverflowWithoutSfu && index >= 4}
                    isHost={isHost}
                    isModerator={isModerator}
                    onTogglePin={onTogglePin}
                    onSpotlight={onSpotlight}
                    onPromoteCoHost={onPromoteCoHost}
                    onRemoveParticipant={onRemoveParticipant}
                  />
                );
              })}
            </div>
          </div>
        )
      ) : (
        <div className="flex h-full w-full flex-col gap-3 md:flex-row">
          <div className="zm-stage-container flex h-full min-h-0 flex-1 items-center justify-center">
            {activeScreenSpotlight ? (
              <VideoTile
                large
                fullStage
                participant={activeScreenSpotlight.participant}
                stream={activeScreenSpotlight.stream}
                isLocal={activeScreenSpotlight.isLocal}
                isScreenSharing
                selectedSpeakerId={selectedSpeakerId}
                quality={activeScreenSpotlight.quality}
                reactions={reactionsByParticipant[String(activeScreenSpotlight.participant?.id)] || []}
              />
            ) : (
              spotlightParticipant && (
                <VideoTile
                  large
                  fullStage
                  participant={spotlightParticipant}
                  stream={getParticipantTileStream(spotlightParticipant)}
                  isLocal={Number(spotlightParticipant.id) === Number(myParticipantId)}
                  isScreenSharing={
                    Boolean(spotlightParticipant.screenSharing) ||
                    (Number(spotlightParticipant.id) === Number(myParticipantId) &&
                      webrtc.activeMode !== 'sfu' &&
                      webrtc.isScreenSharing)
                  }
                  selectedSpeakerId={selectedSpeakerId}
                  quality={webrtc.peerQualities[String(spotlightParticipant.id)]}
                  reactions={reactionsByParticipant[String(spotlightParticipant.id)] || []}
                  isPinned={Number(spotlightParticipant.id) === Number(pinnedParticipantId)}
                  isSpotlight={Number(spotlightParticipant.id) === Number(spotlightId)}
                  isHost={isHost}
                  isModerator={isModerator}
                  onTogglePin={onTogglePin}
                  onSpotlight={onSpotlight}
                  onPromoteCoHost={onPromoteCoHost}
                  onRemoveParticipant={onRemoveParticipant}
                />
              )
            )}
          </div>

          {thumbnailPeers.length > 0 && (
            <div className="zm-speaker-thumbs" aria-label="Participant thumbnails">
              {thumbnailPeers.map((p, idx) => {
                const isLocal = Number(p.id) === Number(myParticipantId);
                const peerReactions = reactionsByParticipant[String(p.id)] || [];
                const latestReaction = peerReactions[peerReactions.length - 1];
                const initials = (p.displayName || '?')
                  .trim()
                  .split(/\s+/)
                  .map((part) => part[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <div key={p.id} className="shrink-0">
                    {/* Mobile (< 769px): floating thumbnail pills at bottom */}
                    <button
                      type="button"
                      onClick={() => onSelectSpotlight(p.id)}
                      aria-label={`Focus ${p.displayName}`}
                      className="zm-mobile-only items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium shadow-md transition"
                      style={{
                        backgroundColor: 'rgba(34, 34, 34, 0.92)',
                        borderColor:
                          Number(p.id) === Number(pinnedParticipantId)
                            ? 'var(--accent)'
                            : 'var(--border)',
                        color: 'var(--fg-primary)',
                      }}
                    >
                      {p.avatarUrl ? (
                        <img
                          src={p.avatarUrl}
                          alt={p.displayName}
                          className="h-5 w-5 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                          style={{ backgroundColor: 'var(--zm-avatar-bg, var(--accent-hover))' }}
                        >
                          {initials}
                        </span>
                      )}
                      <span className="max-w-[90px] truncate">{p.displayName}</span>
                      {latestReaction && (
                        <span className="text-sm leading-none" aria-hidden="true">
                          {latestReaction.emoji}
                        </span>
                      )}
                      {p.micEnabled === false && (
                        <MicIcon muted className="h-3 w-3" style={{ color: 'var(--danger)' }} />
                      )}
                    </button>

                    {/* Tablet & Desktop (>= 769px): right thumbnail sidebar/strip */}
                    <div className="zm-tablet-up w-full">
                      <VideoTile
                        compact
                        participant={p}
                        stream={getParticipantTileStream(p)}
                        isLocal={isLocal}
                        isScreenSharing={
                          webrtc.activeMode !== 'sfu' &&
                          (Boolean(p.screenSharing) || (isLocal && webrtc.isScreenSharing))
                        }
                        selectedSpeakerId={selectedSpeakerId}
                        quality={webrtc.peerQualities[String(p.id)]}
                        reactions={reactionsByParticipant[String(p.id)] || []}
                        isPinned={Number(p.id) === Number(pinnedParticipantId)}
                        sfuNeeded={isMeshOverflowWithoutSfu && idx >= 3}
                        onClick={() => onSelectSpotlight(p.id)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
