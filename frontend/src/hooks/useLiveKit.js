import {
  ConnectionQuality,
  ConnectionState,
  LocalAudioTrack,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';

function mapLiveKitQuality(lkQuality) {
  if (lkQuality === ConnectionQuality.Excellent || lkQuality === ConnectionQuality.Good) {
    return 'good';
  }
  if (lkQuality === ConnectionQuality.Poor) {
    return 'fair';
  }
  if (lkQuality === ConnectionQuality.Lost) {
    return 'poor';
  }
  return 'unknown';
}

function parseLiveKitParticipant(participant) {
  let meta = {};
  if (participant?.metadata) {
    try {
      meta = JSON.parse(participant.metadata);
    } catch {
      meta = {};
    }
  }
  const id = meta.participantId ?? participant?.identity;
  return {
    id: id != null ? Number(id) || id : null,
    displayName: meta.displayName || participant?.name || String(id || 'Participant'),
    role: meta.role || 'PARTICIPANT',
    micEnabled: participant?.isMicrophoneEnabled ?? true,
    cameraEnabled: participant?.isCameraEnabled ?? true,
    handRaised: false,
  };
}

async function extractRtcMetrics(statsReport) {
  let rttMs = null;
  let jitterMs = null;
  let packetsLost = null;

  statsReport?.forEach((report) => {
    if (
      report.type === 'candidate-pair' &&
      (report.nominated || report.state === 'succeeded') &&
      typeof report.currentRoundTripTime === 'number'
    ) {
      rttMs = Math.round(report.currentRoundTripTime * 1000);
    }
    if (report.type === 'remote-inbound-rtp' && typeof report.roundTripTime === 'number') {
      rttMs = Math.round(report.roundTripTime * 1000);
    }
    if (report.type === 'inbound-rtp') {
      if (typeof report.jitter === 'number') {
        jitterMs = Math.round(report.jitter * 1000);
      }
      if (typeof report.packetsLost === 'number') {
        packetsLost = report.packetsLost;
      }
    }
  });

  return { rttMs, jitterMs, packetsLost };
}

/**
 * Dedicated LiveKit SFU media engine hook for Audio, Video, and ScreenShare.
 * Group chat, reactions, hand-raise, polls, breakout actions, and host controls remain over STOMP.
 */
export function useLiveKit({
  enabled = false,
  livekitToken = null,
  livekitUrl = null,
  localStream,
  micEnabled,
  cameraEnabled,
  onParticipantJoin,
  onParticipantLeave,
  onDataReceived,
}) {
  const [remoteStreams, setRemoteStreams] = useState({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState({});
  const [peerQualities, setPeerQualities] = useState({});
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState(null);

  const lkRoomRef = useRef(null);
  const lkConnectPromiseRef = useRef(null);
  const lkPublishedRef = useRef({ audio: null, video: null, screenTracks: [] });
  const localStreamRef = useRef(localStream);
  const micEnabledRef = useRef(micEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  const configRef = useRef({ enabled, livekitToken, livekitUrl });
  const callbacksRef = useRef({ onParticipantJoin, onParticipantLeave, onDataReceived });

  localStreamRef.current = localStream;
  micEnabledRef.current = micEnabled;
  cameraEnabledRef.current = cameraEnabled;
  configRef.current = { enabled, livekitToken, livekitUrl };
  callbacksRef.current = { onParticipantJoin, onParticipantLeave, onDataReceived };

  const disconnect = useCallback(() => {
    const room = lkRoomRef.current;
    lkRoomRef.current = null;
    lkConnectPromiseRef.current = null;
    lkPublishedRef.current.screenTracks.forEach((t) => {
      try {
        if (t?.mediaStreamTrack) {
          t.mediaStreamTrack.onended = null;
        }
        t.stop();
      } catch {
        // Ignore stop failures during cleanup.
      }
    });
    lkPublishedRef.current = { audio: null, video: null, screenTracks: [] };
    if (room) {
      try {
        room.disconnect();
      } catch {
        // Ignore room disconnect errors.
      }
    }
    setRemoteStreams({});
    setRemoteScreenStreams({});
    setPeerQualities({});
    setScreenStream(null);
    setIsScreenSharing(false);
  }, []);

  const stopScreenShare = useCallback(async () => {
    const room = lkRoomRef.current;
    const { screenTracks } = lkPublishedRef.current;
    lkPublishedRef.current.screenTracks = [];
    setScreenStream(null);
    setIsScreenSharing(false);

    for (const lkTrack of screenTracks) {
      if (lkTrack?.mediaStreamTrack) {
        lkTrack.mediaStreamTrack.onended = null;
      }
      if (room && room.state === ConnectionState.Connected) {
        try {
          await room.localParticipant.unpublishTrack(lkTrack);
        } catch {
          // Ignore unpublish errors.
        }
      }
      try {
        lkTrack.stop();
      } catch {
        // Ignore stop errors.
      }
    }
  }, []);

  const startScreenShare = useCallback(async () => {
    if (lkPublishedRef.current.screenTracks.length > 0) {
      return;
    }

    let room = lkRoomRef.current;
    if (!room) {
      throw new Error('LiveKit room is not initialized yet. Please wait a moment and try again.');
    }

    if (room.state !== ConnectionState.Connected) {
      if (room.state === ConnectionState.Disconnected && configRef.current.livekitToken && configRef.current.livekitUrl) {
        try {
          lkConnectPromiseRef.current = room.connect(
            configRef.current.livekitUrl,
            configRef.current.livekitToken
          );
          await Promise.race([
            lkConnectPromiseRef.current,
            new Promise((resolve) => setTimeout(resolve, 6000)),
          ]);
        } catch {
          // Handled by connection check below.
        }
      } else if (lkConnectPromiseRef.current) {
        await Promise.race([
          lkConnectPromiseRef.current.catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 6000)),
        ]);
      }
      room = lkRoomRef.current;
      if (!room || room.state !== ConnectionState.Connected) {
        throw new Error('LiveKit room is not connected yet. Check your connection and try again.');
      }
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Screen sharing is not supported in this browser or requires a secure HTTPS context.');
    }

    let displayStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: true,
      });
    } catch (err) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
        throw err;
      }
      // Retry without system audio if hardware or OS blocks loopback audio capture.
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    }

    const rawVideoTrack = displayStream.getVideoTracks()[0];
    if (!rawVideoTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new Error('No screen video track was selected.');
    }
    const rawAudioTrack = displayStream.getAudioTracks()[0] || null;

    const lkVideo = new LocalVideoTrack(rawVideoTrack, undefined, false);
    lkVideo.source = Track.Source.ScreenShare;
    const published = [];

    try {
      await room.localParticipant.publishTrack(lkVideo, {
        source: Track.Source.ScreenShare,
      });
      published.push(lkVideo);
    } catch (err) {
      displayStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore stop failures.
        }
      });
      throw err;
    }

    if (rawAudioTrack) {
      try {
        const lkAudio = new LocalAudioTrack(rawAudioTrack, undefined, false);
        lkAudio.source = Track.Source.ScreenShareAudio;
        await room.localParticipant.publishTrack(lkAudio, {
          source: Track.Source.ScreenShareAudio,
        });
        published.push(lkAudio);
      } catch {
        // Screen audio capture is optional; continue sharing screen video.
        try {
          rawAudioTrack.stop();
        } catch {
          // Ignore stop error.
        }
      }
    }

    rawVideoTrack.onended = () => {
      stopScreenShare();
    };
    lkPublishedRef.current.screenTracks = published;
    setScreenStream(new MediaStream([rawVideoTrack]));
    setIsScreenSharing(true);
  }, [stopScreenShare]);

  useEffect(() => {
    if (!enabled || !livekitToken || !livekitUrl) {
      disconnect();
      return undefined;
    }

    let cancelled = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });
    lkRoomRef.current = room;

    const addRemoteTrack = (track, publication, remoteParticipant) => {
      const parsed = parseLiveKitParticipant(remoteParticipant);
      if (parsed.id == null) {
        return;
      }
      const key = String(parsed.id);
      const isScreen =
        publication.source === Track.Source.ScreenShare ||
        publication.source === Track.Source.ScreenShareAudio;
      const targetSetter = isScreen ? setRemoteScreenStreams : setRemoteStreams;

      targetSetter((prev) => {
        const existing = prev[key];
        const tracks = existing
          ? existing.getTracks().filter((t) => t.id !== track.mediaStreamTrack.id)
          : [];
        tracks.push(track.mediaStreamTrack);
        return {
          ...prev,
          [key]: new MediaStream(tracks),
        };
      });
    };

    const removeRemoteTrack = (track, publication, remoteParticipant) => {
      const parsed = parseLiveKitParticipant(remoteParticipant);
      if (parsed.id == null) {
        return;
      }
      const key = String(parsed.id);
      const isScreen =
        publication.source === Track.Source.ScreenShare ||
        publication.source === Track.Source.ScreenShareAudio;
      const targetSetter = isScreen ? setRemoteScreenStreams : setRemoteStreams;

      targetSetter((prev) => {
        const existing = prev[key];
        if (!existing) {
          return prev;
        }
        const remaining = existing.getTracks().filter((t) => t.id !== track.mediaStreamTrack.id);
        const next = { ...prev };
        if (remaining.length === 0) {
          delete next[key];
        } else {
          next[key] = new MediaStream(remaining);
        }
        return next;
      });
    };

    room
      .on(RoomEvent.ParticipantConnected, (remoteParticipant) => {
        callbacksRef.current.onParticipantJoin?.(parseLiveKitParticipant(remoteParticipant));
      })
      .on(RoomEvent.ParticipantDisconnected, (remoteParticipant) => {
        const parsed = parseLiveKitParticipant(remoteParticipant);
        if (parsed.id != null) {
          const key = String(parsed.id);
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
          setRemoteScreenStreams((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
          setPeerQualities((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
        callbacksRef.current.onParticipantLeave?.(parsed);
      })
      .on(RoomEvent.TrackSubscribed, addRemoteTrack)
      .on(RoomEvent.TrackUnsubscribed, removeRemoteTrack)
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (
          pub?.source === Track.Source.ScreenShare &&
          lkPublishedRef.current.screenTracks.some((t) => t === pub.track)
        ) {
          stopScreenShare();
        }
      })
      .on(RoomEvent.DataReceived, (payload, participant) => {
        try {
          const decoded = new TextDecoder().decode(payload);
          const parsed = JSON.parse(decoded);
          callbacksRef.current.onDataReceived?.(
            parsed,
            participant ? parseLiveKitParticipant(participant) : null
          );
        } catch {
          // Ignore malformed LiveKit data packets.
        }
      })
      .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        const parsed = parseLiveKitParticipant(participant);
        if (parsed.id == null) {
          return;
        }
        const key = String(parsed.id);
        setPeerQualities((prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            level: mapLiveKitQuality(quality),
          },
        }));
      });

    const connectAndPublish = async () => {
      try {
        const connectPromise = room.connect(livekitUrl, livekitToken);
        lkConnectPromiseRef.current = connectPromise;
        await connectPromise;
        if (cancelled) {
          room.disconnect();
          return;
        }

        room.remoteParticipants.forEach((rp) => {
          callbacksRef.current.onParticipantJoin?.(parseLiveKitParticipant(rp));
          rp.trackPublications.forEach((pub) => {
            if (pub.isSubscribed && pub.track) {
              addRemoteTrack(pub.track, pub, rp);
            }
          });
        });

        const stream = localStreamRef.current;
        const audioTrack = stream?.getAudioTracks()?.[0];
        const videoTrack = stream?.getVideoTracks()?.[0];

        if (audioTrack && !lkPublishedRef.current.audio) {
          const lkAudio = new LocalAudioTrack(audioTrack, undefined, true);
          if (!micEnabledRef.current) {
            await lkAudio.mute().catch(() => {});
          }
          await room.localParticipant.publishTrack(lkAudio, {
            source: Track.Source.Microphone,
          });
          lkPublishedRef.current.audio = lkAudio;
        }
        if (videoTrack && !lkPublishedRef.current.video) {
          const lkVideo = new LocalVideoTrack(videoTrack, undefined, true);
          if (!cameraEnabledRef.current) {
            await lkVideo.mute().catch(() => {});
          }
          await room.localParticipant.publishTrack(lkVideo, {
            source: Track.Source.Camera,
          });
          lkPublishedRef.current.video = lkVideo;
        }
      } catch (err) {
        console.warn('LiveKit connection/publish failed:', err);
      }
    };

    connectAndPublish();

    const statsTimer = setInterval(async () => {
      if (!lkRoomRef.current) {
        return;
      }
      const updates = {};
      const entries = Array.from(lkRoomRef.current.remoteParticipants.values());
      await Promise.all(
        entries.map(async (rp) => {
          const parsed = parseLiveKitParticipant(rp);
          if (parsed.id == null) {
            return;
          }
          const key = String(parsed.id);
          let metrics = { rttMs: null, jitterMs: null, packetsLost: null };
          for (const pub of rp.trackPublications.values()) {
            if (pub.track) {
              try {
                const report = await pub.track.getRTCStatsReport();
                const extracted = await extractRtcMetrics(report);
                metrics = {
                  rttMs: extracted.rttMs ?? metrics.rttMs,
                  jitterMs: extracted.jitterMs ?? metrics.jitterMs,
                  packetsLost: extracted.packetsLost ?? metrics.packetsLost,
                };
              } catch {
                // Ignore closed track stats.
              }
            }
          }
          updates[key] = {
            level: mapLiveKitQuality(rp.connectionQuality),
            ...metrics,
          };
        })
      );
      if (Object.keys(updates).length > 0) {
        setPeerQualities((prev) => ({ ...prev, ...updates }));
      }
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(statsTimer);
      disconnect();
    };
  }, [enabled, livekitToken, livekitUrl, disconnect]);

  // Replace local tracks dynamically when device selection changes.
  useEffect(() => {
    const room = lkRoomRef.current;
    if (!enabled || !room?.localParticipant || room.state !== ConnectionState.Connected || !localStream) {
      return;
    }
    const audioTrack = localStream.getAudioTracks()[0] || null;
    const videoTrack = localStream.getVideoTracks()[0] || null;

    const syncTracks = async () => {
      if (audioTrack) {
        if (lkPublishedRef.current.audio) {
          await lkPublishedRef.current.audio.replaceTrack(audioTrack).catch(() => {});
          if (micEnabledRef.current) {
            await lkPublishedRef.current.audio.unmute().catch(() => {});
          } else {
            await lkPublishedRef.current.audio.mute().catch(() => {});
          }
        } else {
          const lkAudio = new LocalAudioTrack(audioTrack, undefined, true);
          if (!micEnabledRef.current) {
            await lkAudio.mute().catch(() => {});
          }
          try {
            await room.localParticipant.publishTrack(lkAudio, {
              source: Track.Source.Microphone,
            });
            lkPublishedRef.current.audio = lkAudio;
          } catch {
            // Room may be reconnecting; connectAndPublish handles initial publish.
          }
        }
      }
      if (videoTrack) {
        if (lkPublishedRef.current.video) {
          await lkPublishedRef.current.video.replaceTrack(videoTrack).catch(() => {});
          if (cameraEnabledRef.current) {
            await lkPublishedRef.current.video.unmute().catch(() => {});
          } else {
            await lkPublishedRef.current.video.mute().catch(() => {});
          }
        } else {
          const lkVideo = new LocalVideoTrack(videoTrack, undefined, true);
          if (!cameraEnabledRef.current) {
            await lkVideo.mute().catch(() => {});
          }
          try {
            await room.localParticipant.publishTrack(lkVideo, {
              source: Track.Source.Camera,
            });
            lkPublishedRef.current.video = lkVideo;
          } catch {
            // Room may be reconnecting; connectAndPublish handles initial publish.
          }
        }
      }
    };
    syncTracks();
  }, [enabled, localStream]);

  useEffect(() => {
    if (!enabled || !lkPublishedRef.current.audio) {
      return;
    }
    if (micEnabled) {
      lkPublishedRef.current.audio.unmute().catch(() => {});
    } else {
      lkPublishedRef.current.audio.mute().catch(() => {});
    }
  }, [enabled, micEnabled]);

  useEffect(() => {
    if (!enabled || !lkPublishedRef.current.video) {
      return;
    }
    if (cameraEnabled) {
      lkPublishedRef.current.video.unmute().catch(() => {});
    } else {
      lkPublishedRef.current.video.mute().catch(() => {});
    }
  }, [enabled, cameraEnabled]);

  return {
    remoteStreams,
    remoteScreenStreams,
    peerQualities,
    isScreenSharing,
    screenStream,
    startScreenShare,
    stopScreenShare,
    disconnect,
  };
}
