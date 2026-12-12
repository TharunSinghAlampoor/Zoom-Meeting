import {
  ConnectionQuality,
  ConnectionState,
  LocalAudioTrack,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const MESH_SOFT_LIMIT = 4;

function buildIceServers() {
  const servers = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrl = import.meta.env.VITE_TURN_URL;
  if (turnUrl && turnUrl.trim()) {
    const turnEntry = { urls: turnUrl.trim() };
    if (import.meta.env.VITE_TURN_USERNAME) {
      turnEntry.username = import.meta.env.VITE_TURN_USERNAME;
    }
    if (import.meta.env.VITE_TURN_CREDENTIAL) {
      turnEntry.credential = import.meta.env.VITE_TURN_CREDENTIAL;
    }
    servers.push(turnEntry);
  }
  return servers;
}

function classifyRtt(rttMs, connState) {
  if (connState === 'failed' || connState === 'disconnected') {
    return 'poor';
  }
  if (typeof rttMs !== 'number') {
    return connState === 'connected' ? 'good' : 'unknown';
  }
  if (rttMs < 150) {
    return 'good';
  }
  if (rttMs < 350) {
    return 'fair';
  }
  return 'poor';
}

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
 * Unified WebRTC media hook supporting both 4-peer full mesh (perfect negotiation)
 * and LiveKit SFU mode (50+ peers). Keeps identical UI state contracts across modes.
 */
export function useWebRTC({
  mediaMode = 'mesh',
  livekitToken = null,
  livekitUrl = null,
  myParticipantId,
  localStream,
  micEnabled,
  cameraEnabled,
  participants,
  sendSignal,
  onForceCameraDisabled,
  onLiveKitParticipantJoin,
  onLiveKitParticipantLeave,
  onLiveKitDataReceived,
}) {
  const isSfu = mediaMode === 'sfu' && Boolean(livekitToken);
  const resolvedLiveKitUrl = (livekitUrl || import.meta.env.VITE_LIVEKIT_URL || '').trim();

  const [remoteStreams, setRemoteStreams] = useState({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState({});
  const [peerQualities, setPeerQualities] = useState({});
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState(null);

  const peersRef = useRef(new Map());
  const localStreamRef = useRef(localStream);
  const screenStreamRef = useRef(null);
  const sendSignalRef = useRef(sendSignal);
  const forceCamDisabledRef = useRef(false);

  // LiveKit refs
  const lkRoomRef = useRef(null);
  const lkPublishedRef = useRef({ audio: null, video: null, screenTracks: [] });
  const micEnabledRef = useRef(micEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  const lkCallbacksRef = useRef({});
  micEnabledRef.current = micEnabled;
  cameraEnabledRef.current = cameraEnabled;
  lkCallbacksRef.current = {
    onLiveKitParticipantJoin,
    onLiveKitParticipantLeave,
    onLiveKitDataReceived,
  };

  localStreamRef.current = localStream;
  sendSignalRef.current = sendSignal;

  const sortedParticipants = useMemo(
    () => [...(participants || [])].sort((a, b) => Number(a.id) - Number(b.id)),
    [participants]
  );

  const meshWarning = !isSfu && sortedParticipants.length > MESH_SOFT_LIMIT;
  const myIndex = sortedParticipants.findIndex(
    (p) => Number(p.id) === Number(myParticipantId)
  );
  const isCameraForceDisabled =
    !isSfu && sortedParticipants.length > MESH_SOFT_LIMIT && myIndex >= MESH_SOFT_LIMIT;

  const replaceMeshVideoTrack = useCallback(async (newVideoTrack) => {
    const tasks = [];
    for (const peer of peersRef.current.values()) {
      const videoSender = peer.videoSender;
      if (videoSender) {
        if (newVideoTrack) {
          const transceiver = peer.pc.getTransceivers().find((t) => t.sender === videoSender);
          if (
            transceiver &&
            (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')
          ) {
            transceiver.direction = 'sendrecv';
          }
        }
        tasks.push(videoSender.replaceTrack(newVideoTrack || null).catch(() => {}));
      } else if (newVideoTrack) {
        try {
          peer.videoSender = peer.pc.addTrack(
            newVideoTrack,
            screenStreamRef.current || localStreamRef.current || new MediaStream([newVideoTrack])
          );
        } catch {
          // Ignore closed peer connection.
        }
      }
    }
    await Promise.all(tasks);
  }, []);

  const stopScreenShare = useCallback(async () => {
    if (isSfu && lkRoomRef.current) {
      const { screenTracks } = lkPublishedRef.current;
      lkPublishedRef.current.screenTracks = [];
      setScreenStream(null);
      setIsScreenSharing(false);
      for (const lkTrack of screenTracks) {
        if (lkTrack?.mediaStreamTrack) {
          lkTrack.mediaStreamTrack.onended = null;
        }
        if (lkRoomRef.current.state === ConnectionState.Connected) {
          try {
            await lkRoomRef.current.localParticipant.unpublishTrack(lkTrack);
          } catch {
            // Ignore unpublish failures on disconnect.
          }
        }
        lkTrack.stop();
      }
      return;
    }

    const activeScreen = screenStreamRef.current;
    if (activeScreen) {
      activeScreen.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
    }
    setScreenStream(null);
    setIsScreenSharing(false);

    const cameraTrack = !forceCamDisabledRef.current
      ? localStreamRef.current?.getVideoTracks()?.[0] || null
      : null;
    if (cameraTrack) {
      cameraTrack.enabled = Boolean(cameraEnabled);
    }
    await replaceMeshVideoTrack(cameraTrack);
  }, [isSfu, cameraEnabled, replaceMeshVideoTrack]);

  const startScreenShare = useCallback(async () => {
    if (forceCamDisabledRef.current) {
      throw new Error('Camera and screen share are disabled for 5th+ participants in mesh mode.');
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Screen sharing is not supported in this browser.');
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
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    }

    const screenVideoTrack = displayStream.getVideoTracks()[0];
    if (!screenVideoTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new Error('No screen video track was selected.');
    }

    if (isSfu && lkRoomRef.current) {
      if (lkRoomRef.current.state !== ConnectionState.Connected) {
        displayStream.getTracks().forEach((t) => t.stop());
        throw new Error('LiveKit room is not connected yet.');
      }
      const published = [];
      const lkVideo = new LocalVideoTrack(screenVideoTrack, undefined, false);
      lkVideo.source = Track.Source.ScreenShare;
      await lkRoomRef.current.localParticipant.publishTrack(lkVideo, {
        source: Track.Source.ScreenShare,
      });
      published.push(lkVideo);

      const screenAudioTrack = displayStream.getAudioTracks()[0];
      if (screenAudioTrack) {
        try {
          const lkAudio = new LocalAudioTrack(screenAudioTrack, undefined, false);
          lkAudio.source = Track.Source.ScreenShareAudio;
          await lkRoomRef.current.localParticipant.publishTrack(lkAudio, {
            source: Track.Source.ScreenShareAudio,
          });
          published.push(lkAudio);
        } catch {
          screenAudioTrack.stop();
        }
      }

      screenVideoTrack.onended = () => {
        stopScreenShare();
      };
      lkPublishedRef.current.screenTracks = published;
      setScreenStream(new MediaStream([screenVideoTrack]));
      setIsScreenSharing(true);
      return;
    }

    screenVideoTrack.onended = () => {
      stopScreenShare();
    };

    screenStreamRef.current = displayStream;
    setScreenStream(displayStream);
    setIsScreenSharing(true);
    await replaceMeshVideoTrack(screenVideoTrack);
  }, [isSfu, replaceMeshVideoTrack, stopScreenShare]);

  useEffect(() => {
    const wasDisabled = forceCamDisabledRef.current;
    forceCamDisabledRef.current = isCameraForceDisabled;

    if (isCameraForceDisabled && !wasDisabled) {
      if (screenStreamRef.current) {
        stopScreenShare();
      }
      localStreamRef.current?.getVideoTracks().forEach((track) => {
        track.enabled = false;
      });
      replaceMeshVideoTrack(null);
      onForceCameraDisabled?.();
    }
  }, [isCameraForceDisabled, onForceCameraDisabled, replaceMeshVideoTrack, stopScreenShare]);

  const closePeer = useCallback((remoteId) => {
    const key = String(remoteId);
    const peer = peersRef.current.get(key);
    if (!peer) {
      return;
    }
    peersRef.current.delete(key);
    try {
      peer.pc.onnegotiationneeded = null;
      peer.pc.onicecandidate = null;
      peer.pc.ontrack = null;
      peer.pc.onconnectionstatechange = null;
      peer.pc.close();
    } catch {
      // Ignore close errors.
    }
    setRemoteStreams((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setPeerQualities((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const disconnectLiveKit = useCallback(() => {
    const room = lkRoomRef.current;
    lkRoomRef.current = null;
    lkPublishedRef.current.screenTracks.forEach((t) => t.stop());
    lkPublishedRef.current = { audio: null, video: null, screenTracks: [] };
    if (room) {
      try {
        room.disconnect();
      } catch {
        // Ignore room disconnect errors.
      }
      setRemoteStreams({});
      setRemoteScreenStreams({});
      setPeerQualities({});
    }
  }, []);

  const closeAllPeers = useCallback(() => {
    const keys = Array.from(peersRef.current.keys());
    keys.forEach((id) => closePeer(id));
    disconnectLiveKit();
  }, [closePeer, disconnectLiveKit]);

  // --- SFU (LiveKit) Room Lifecycle ---
  useEffect(() => {
    if (!isSfu || !livekitToken || !resolvedLiveKitUrl) {
      disconnectLiveKit();
      return undefined;
    }

    // Close mesh peer connections when operating in SFU mode.
    Array.from(peersRef.current.keys()).forEach((id) => closePeer(id));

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
      const isScreen = publication.source === Track.Source.ScreenShare;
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
      const isScreen = publication.source === Track.Source.ScreenShare;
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
        lkCallbacksRef.current.onLiveKitParticipantJoin?.(parseLiveKitParticipant(remoteParticipant));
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
        lkCallbacksRef.current.onLiveKitParticipantLeave?.(parsed);
      })
      .on(RoomEvent.TrackSubscribed, addRemoteTrack)
      .on(RoomEvent.TrackUnsubscribed, removeRemoteTrack)
      .on(RoomEvent.DataReceived, (payload, participant) => {
        try {
          const decoded = new TextDecoder().decode(payload);
          const parsed = JSON.parse(decoded);
          lkCallbacksRef.current.onLiveKitDataReceived?.(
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
        await room.connect(resolvedLiveKitUrl, livekitToken);
        if (cancelled) {
          room.disconnect();
          return;
        }

        // Sync any participants who already connected to LiveKit before us.
        room.remoteParticipants.forEach((rp) => {
          lkCallbacksRef.current.onLiveKitParticipantJoin?.(parseLiveKitParticipant(rp));
        });

        const stream = localStreamRef.current;
        const audioTrack = stream?.getAudioTracks()?.[0];
        const videoTrack = stream?.getVideoTracks()?.[0];

        if (audioTrack) {
          const lkAudio = new LocalAudioTrack(audioTrack, undefined, false);
          if (!micEnabledRef.current) {
            await lkAudio.mute().catch(() => {});
          }
          await room.localParticipant.publishTrack(lkAudio, {
            source: Track.Source.Microphone,
          });
          lkPublishedRef.current.audio = lkAudio;
        }
        if (videoTrack) {
          const lkVideo = new LocalVideoTrack(videoTrack, undefined, false);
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
      disconnectLiveKit();
    };
  }, [isSfu, livekitToken, resolvedLiveKitUrl, closePeer, disconnectLiveKit]);

  // --- Mesh RTCPeerConnection Creation & Perfect Negotiation ---
  const createPeerEntry = useCallback(
    (remoteId) => {
      const key = String(remoteId);
      if (peersRef.current.has(key)) {
        return peersRef.current.get(key);
      }

      // Lower participantId is impolite and initiates offers on collision.
      const polite = Number(myParticipantId) > Number(remoteId);
      const pc = new RTCPeerConnection({ iceServers: buildIceServers() });

      const peer = {
        remoteId: Number(remoteId),
        polite,
        pc,
        createdAt: Date.now(),
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingCandidates: [],
        signalChain: Promise.resolve(),
        audioSender: null,
        videoSender: null,
        remoteStream: new MediaStream(),
      };

      const stream = localStreamRef.current;
      const audioTrack = stream?.getAudioTracks()?.[0] || null;
      const activeVideoTrack = screenStreamRef.current?.getVideoTracks()?.[0]
        || (!forceCamDisabledRef.current ? stream?.getVideoTracks()?.[0] || null : null);

      if (audioTrack) {
        peer.audioSender = pc.addTrack(audioTrack, stream);
      } else {
        const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
        peer.audioSender = audioTransceiver.sender;
      }

      if (activeVideoTrack) {
        peer.videoSender = pc.addTrack(
          activeVideoTrack,
          screenStreamRef.current || stream
        );
      } else {
        const videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        peer.videoSender = videoTransceiver.sender;
      }

      pc.ontrack = (event) => {
        const track = event.track;
        const incomingStream = event.streams?.[0];
        if (incomingStream) {
          incomingStream.getTracks().forEach((st) => {
            if (!peer.remoteStream.getTracks().some((t) => t.id === st.id)) {
              peer.remoteStream.addTrack(st);
            }
          });
        }
        if (!peer.remoteStream.getTracks().some((t) => t.id === track.id)) {
          peer.remoteStream.addTrack(track);
        }

        const updatedStream = new MediaStream(peer.remoteStream.getTracks());
        setRemoteStreams((prev) => ({
          ...prev,
          [key]: updatedStream,
        }));
      };

      pc.onicecandidate = ({ candidate }) => {
        if (!candidate) {
          return;
        }
        sendSignalRef.current?.({
          type: 'ice-candidate',
          targetId: Number(remoteId),
          data: candidate.toJSON(),
        });
      };

      pc.onnegotiationneeded = async () => {
        if (peer.makingOffer || pc.signalingState !== 'stable') {
          return;
        }
        // Let the impolite peer (lower participantId) send the initial offer on new connections
        // to avoid synchronous offer collisions + rollback hangs on initial setup.
        if (peer.polite && !pc.currentRemoteDescription) {
          return;
        }
        try {
          peer.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            sendSignalRef.current?.({
              type: 'offer',
              targetId: Number(remoteId),
              data: {
                type: pc.localDescription.type,
                sdp: pc.localDescription.sdp,
              },
            });
          }
        } catch (err) {
          console.warn('Negotiation error:', err);
        } finally {
          peer.makingOffer = false;
        }
      };

      pc.onconnectionstatechange = () => {
        setPeerQualities((prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            level: classifyRtt(prev[key]?.rttMs, pc.connectionState),
          },
        }));
      };

      peersRef.current.set(key, peer);
      return peer;
    },
    [myParticipantId]
  );

  const syncPeers = useCallback(
    (peerList) => {
      if (isSfu || !myParticipantId) {
        return;
      }
      const remoteIds = new Set(
        (peerList || [])
          .map((p) => String(typeof p === 'object' ? p.id : p))
          .filter((id) => id && id !== String(myParticipantId))
      );

      for (const existingId of Array.from(peersRef.current.keys())) {
        if (!remoteIds.has(existingId)) {
          closePeer(existingId);
        }
      }

      remoteIds.forEach((remoteId) => {
        const peer = createPeerEntry(remoteId);
        if (!peer.polite && peer.pc.signalingState === 'stable' && !peer.pc.currentLocalDescription) {
          peer.pc.onnegotiationneeded?.();
        }
      });
    },
    [isSfu, closePeer, createPeerEntry, myParticipantId]
  );

  const recreatePeer = useCallback(
    (remoteId) => {
      if (isSfu || !myParticipantId || !remoteId || Number(remoteId) === Number(myParticipantId)) {
        return;
      }
      const key = String(remoteId);
      const existing = peersRef.current.get(key);
      // Skip tearing down a brand-new peer connection created milliseconds earlier by onParticipants.
      if (
        existing &&
        existing.pc.connectionState === 'new' &&
        existing.pc.currentRemoteDescription == null &&
        Date.now() - existing.createdAt < 2500
      ) {
        return;
      }
      closePeer(remoteId);
      const peer = createPeerEntry(remoteId);
      if (!peer.polite && peer.pc.signalingState === 'stable' && !peer.pc.currentLocalDescription) {
        peer.pc.onnegotiationneeded?.();
      }
    },
    [isSfu, closePeer, createPeerEntry, myParticipantId]
  );

  const flushPendingCandidates = async (peer) => {
    while (peer.pendingCandidates.length > 0) {
      const candidateData = peer.pendingCandidates.shift();
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidateData));
      } catch {
        // Ignore stale ICE candidates.
      }
    }
  };

  const handleSignal = useCallback(
    async (signal) => {
      if (isSfu || !signal?.fromId || !signal?.type || !signal?.data) {
        return;
      }
      let peer = createPeerEntry(signal.fromId);
      if (
        signal.type === 'offer' &&
        (peer.pc.connectionState === 'failed' ||
          peer.pc.connectionState === 'closed' ||
          peer.pc.iceConnectionState === 'failed')
      ) {
        closePeer(signal.fromId);
        peer = createPeerEntry(signal.fromId);
      }

      const targetPeer = peer;
      const runSerialized = async () => {
        const { pc } = targetPeer;
        if (pc.signalingState === 'closed') {
          return;
        }
        try {
          if (signal.type === 'offer') {
            const readyForOffer =
              !targetPeer.makingOffer &&
              (pc.signalingState === 'stable' || targetPeer.isSettingRemoteAnswerPending);
            const offerCollision = !readyForOffer;
            targetPeer.ignoreOffer = !targetPeer.polite && offerCollision;
            if (targetPeer.ignoreOffer) {
              return;
            }

            targetPeer.isSettingRemoteAnswerPending = false;
            await pc.setRemoteDescription(new RTCSessionDescription(signal.data));
            await flushPendingCandidates(targetPeer);
            await pc.setLocalDescription();
            if (pc.localDescription) {
              sendSignalRef.current?.({
                type: 'answer',
                targetId: Number(signal.fromId),
                data: {
                  type: pc.localDescription.type,
                  sdp: pc.localDescription.sdp,
                },
              });
            }
          } else if (signal.type === 'answer') {
            targetPeer.isSettingRemoteAnswerPending = true;
            await pc.setRemoteDescription(new RTCSessionDescription(signal.data));
            targetPeer.isSettingRemoteAnswerPending = false;
            await flushPendingCandidates(targetPeer);
          } else if (signal.type === 'ice-candidate') {
            if (!pc.remoteDescription) {
              targetPeer.pendingCandidates.push(signal.data);
            } else {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(signal.data));
              } catch (err) {
                if (!targetPeer.ignoreOffer) {
                  console.warn('Failed to add ICE candidate:', err);
                }
              }
            }
          }
        } catch (err) {
          targetPeer.isSettingRemoteAnswerPending = false;
          console.warn('WebRTC signal handling error:', err);
        }
      };

      targetPeer.signalChain = targetPeer.signalChain.then(runSerialized, runSerialized);
      await targetPeer.signalChain;
    },
    [isSfu, closePeer, createPeerEntry]
  );

  // Propagate device changes when localStream updates.
  useEffect(() => {
    if (!localStream) {
      return;
    }
    const audioTrack = localStream.getAudioTracks()[0] || null;
    const videoTrack = screenStreamRef.current?.getVideoTracks()?.[0]
      || (!forceCamDisabledRef.current ? localStream.getVideoTracks()[0] || null : null);

    if (isSfu && lkRoomRef.current?.localParticipant) {
      const cameraTrack = !forceCamDisabledRef.current
        ? localStream.getVideoTracks()[0] || null
        : null;
      const syncLiveKitTracks = async () => {
        if (lkPublishedRef.current.audio && audioTrack) {
          await lkPublishedRef.current.audio.replaceTrack(audioTrack).catch(() => {});
        }
        if (lkPublishedRef.current.video && cameraTrack) {
          await lkPublishedRef.current.video.replaceTrack(cameraTrack).catch(() => {});
        }
      };
      syncLiveKitTracks();
      return;
    }

    for (const peer of peersRef.current.values()) {
      if (audioTrack) {
        if (peer.audioSender && peer.audioSender.track !== audioTrack) {
          const transceiver = peer.pc.getTransceivers().find((t) => t.sender === peer.audioSender);
          if (transceiver && transceiver.direction === 'recvonly') {
            transceiver.direction = 'sendrecv';
          }
          peer.audioSender.replaceTrack(audioTrack).catch(() => {});
        } else if (!peer.audioSender) {
          peer.audioSender = peer.pc.addTrack(audioTrack, localStream);
        }
      }
      if (videoTrack) {
        if (peer.videoSender && peer.videoSender.track !== videoTrack) {
          const transceiver = peer.pc.getTransceivers().find((t) => t.sender === peer.videoSender);
          if (transceiver && transceiver.direction === 'recvonly') {
            transceiver.direction = 'sendrecv';
          }
          peer.videoSender.replaceTrack(videoTrack).catch(() => {});
        } else if (!peer.videoSender) {
          peer.videoSender = peer.pc.addTrack(videoTrack, screenStreamRef.current || localStream);
        }
      }
    }
  }, [isSfu, localStream]);

  // Sync mute state cleanly to LiveKit published track state when toggled.
  useEffect(() => {
    if (!isSfu) {
      return;
    }
    const lkAudio = lkPublishedRef.current.audio;
    if (lkAudio) {
      if (micEnabled) {
        lkAudio.unmute().catch(() => {});
      } else {
        lkAudio.mute().catch(() => {});
      }
    }
  }, [isSfu, micEnabled]);

  useEffect(() => {
    if (!isSfu) {
      return;
    }
    const lkVideo = lkPublishedRef.current.video;
    if (lkVideo) {
      if (cameraEnabled) {
        lkVideo.unmute().catch(() => {});
      } else {
        lkVideo.mute().catch(() => {});
      }
    }
  }, [isSfu, cameraEnabled]);

  // Poll RTCPeerConnection.getStats() in mesh mode every 3 seconds.
  useEffect(() => {
    if (isSfu) {
      return undefined;
    }
    const interval = setInterval(async () => {
      const entries = Array.from(peersRef.current.entries());
      if (entries.length === 0) {
        return;
      }

      const updates = {};
      await Promise.all(
        entries.map(async ([key, peer]) => {
          try {
            const stats = await peer.pc.getStats();
            const metrics = await extractRtcMetrics(stats);
            updates[key] = {
              level: classifyRtt(metrics.rttMs, peer.pc.connectionState),
              ...metrics,
            };
          } catch {
            // Ignore closed peer stats.
          }
        })
      );

      if (Object.keys(updates).length > 0) {
        setPeerQualities((prev) => ({ ...prev, ...updates }));
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [isSfu]);

  useEffect(() => {
    return () => {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      closeAllPeers();
    };
  }, [closeAllPeers]);

  return {
    activeMode: isSfu ? 'sfu' : 'mesh',
    remoteStreams,
    remoteScreenStreams,
    peerQualities,
    isScreenSharing,
    screenStream,
    meshWarning,
    isCameraForceDisabled,
    syncPeers,
    recreatePeer,
    handleSignal,
    startScreenShare,
    stopScreenShare,
    closeAllPeers,
  };
}
