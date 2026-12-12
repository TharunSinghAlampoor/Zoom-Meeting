import { useCallback, useMemo } from 'react';
import { useLiveKit } from './useLiveKit';
import { useWebRTC } from './useWebRTC';

const MESH_SOFT_LIMIT = 4;

/**
 * Selects Mesh WebRTC (useWebRTC.js fallback) or LiveKit SFU (useLiveKit.js) based on server mediaMode.
 * Suppresses the >4 participants mesh warning whenever SFU mode is active.
 */
export function useMediaEngine({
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
  const envMode = (import.meta.env.VITE_MEDIA_MODE || '').trim().toLowerCase();
  const resolvedLiveKitUrl = (livekitUrl || import.meta.env.VITE_LIVEKIT_URL || '').trim();
  const isSfu =
    (mediaMode === 'sfu' || ((mediaMode === 'auto' || envMode === 'sfu') && Boolean(livekitToken))) &&
    Boolean(livekitToken) &&
    Boolean(resolvedLiveKitUrl);

  const livekit = useLiveKit({
    enabled: isSfu,
    livekitToken: isSfu ? livekitToken : null,
    livekitUrl: resolvedLiveKitUrl,
    localStream,
    micEnabled,
    cameraEnabled,
    onParticipantJoin: onLiveKitParticipantJoin,
    onParticipantLeave: onLiveKitParticipantLeave,
    onDataReceived: onLiveKitDataReceived,
  });

  const mesh = useWebRTC({
    mediaMode: 'mesh',
    livekitToken: null,
    livekitUrl: null,
    myParticipantId,
    localStream,
    micEnabled,
    cameraEnabled,
    participants: isSfu ? [] : participants,
    sendSignal: isSfu ? undefined : sendSignal,
    onForceCameraDisabled,
  });

  const closeAllPeers = useCallback(() => {
    mesh.closeAllPeers();
    livekit.disconnect();
  }, [mesh, livekit]);

  const resetMeshPeers = useCallback(() => {
    mesh.closeAllPeers();
  }, [mesh]);

  const meshWarning = useMemo(
    () => !isSfu && (participants?.length || 0) > MESH_SOFT_LIMIT,
    [isSfu, participants]
  );

  return {
    activeMode: isSfu ? 'sfu' : 'mesh',
    remoteStreams: isSfu ? livekit.remoteStreams : mesh.remoteStreams,
    remoteScreenStreams: isSfu ? livekit.remoteScreenStreams : mesh.remoteScreenStreams,
    peerQualities: isSfu ? livekit.peerQualities : mesh.peerQualities,
    isScreenSharing: isSfu ? livekit.isScreenSharing : mesh.isScreenSharing,
    screenStream: isSfu ? livekit.screenStream : mesh.screenStream,
    meshWarning,
    isCameraForceDisabled: isSfu ? false : mesh.isCameraForceDisabled,
    syncPeers: mesh.syncPeers,
    recreatePeer: mesh.recreatePeer,
    handleSignal: mesh.handleSignal,
    startScreenShare: isSfu ? livekit.startScreenShare : mesh.startScreenShare,
    stopScreenShare: isSfu ? livekit.stopScreenShare : mesh.stopScreenShare,
    resetMeshPeers,
    closeAllPeers,
  };
}
