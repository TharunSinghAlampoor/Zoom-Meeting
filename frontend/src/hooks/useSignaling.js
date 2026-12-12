import { Client } from '@stomp/stompjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import SockJS from 'sockjs-client';
import { WS_URL } from '../api/client';

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

function safeParseJson(body) {
  if (!body) {
    return null;
  }
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

/**
 * Manages the STOMP-over-SockJS connection for a meeting room, handling
 * exponential backoff reconnection (1s -> 2s -> 4s ... max 30s), waiting room
 * admission transitions, room subscriptions, and outgoing signaling commands.
 */
export function useSignaling({
  code,
  mainCode = null,
  joinToken,
  participantId,
  displayName,
  role,
  admitted,
  onConnectedAndJoined,
  onParticipants,
  onPeers,
  onSignal,
  onChatMessage,
  onRoomEvent,
  onPollEvent,
  onHostAction,
  onAdmitted,
  onDenied,
  onError,
}) {
  const [connectionStatus, setConnectionStatus] = useState('Disconnected');

  const clientRef = useRef(null);
  const subscriptionsRef = useRef([]);
  const roomSubsActiveRef = useRef(false);
  const admittedRef = useRef(Boolean(admitted));
  const resolvedMainCode = mainCode || code;
  const resolvedRoomRef = useRef(resolvedMainCode);
  resolvedRoomRef.current = resolvedMainCode;
  const roleRef = useRef(role);
  const intentionalCloseRef = useRef(false);
  const backoffAttemptRef = useRef(0);
  const reconnectTimerRef = useRef(null);
  const connectingLockRef = useRef(false);
  const hasJoinedRoomOnceRef = useRef(false);

  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;
  roleRef.current = role;

  const callbacksRef = useRef({});
  callbacksRef.current = {
    onConnectedAndJoined,
    onParticipants,
    onPeers,
    onSignal,
    onChatMessage,
    onRoomEvent,
    onPollEvent,
    onHostAction,
    onAdmitted,
    onDenied,
    onError,
  };

  useEffect(() => {
    admittedRef.current = Boolean(admitted);
  }, [admitted]);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const clearSubscriptions = useCallback(() => {
    subscriptionsRef.current.forEach((sub) => {
      try {
        sub.unsubscribe();
      } catch {
        // Ignore already-closed subscriptions.
      }
    });
    subscriptionsRef.current = [];
    roomSubsActiveRef.current = false;
  }, []);

  const activateRoomSubscriptions = useCallback(
    (client) => {
      if (!client?.connected || roomSubsActiveRef.current) {
        return;
      }
      roomSubsActiveRef.current = true;

      subscriptionsRef.current.push(
        client.subscribe('/user/queue/peers', (frame) => {
          const peers = safeParseJson(frame.body);
          if (Array.isArray(peers)) {
            callbacksRef.current.onPeers?.(peers);
          }
        }),
        client.subscribe(`/topic/room/${code}/participants`, (frame) => {
          const list = safeParseJson(frame.body);
          if (Array.isArray(list)) {
            callbacksRef.current.onParticipants?.(list);
          }
        }),
        client.subscribe('/user/queue/signal', (frame) => {
          const signal = safeParseJson(frame.body);
          if (signal) {
            callbacksRef.current.onSignal?.(signal);
          }
        }),
        client.subscribe(`/topic/room/${code}/chat`, (frame) => {
          const msg = safeParseJson(frame.body);
          if (msg) {
            callbacksRef.current.onChatMessage?.(msg, false);
          }
        }),
        client.subscribe(`/topic/room/${resolvedMainCode}/poll`, (frame) => {
          const event = safeParseJson(frame.body);
          if (event) {
            callbacksRef.current.onPollEvent?.(event);
          }
        })
      );

      const wasReconnect = hasJoinedRoomOnceRef.current;
      hasJoinedRoomOnceRef.current = true;
      client.publish({
        destination: `/app/room/${code}/join`,
        body: JSON.stringify({
          displayName: displayNameRef.current || undefined,
          role: roleRef.current || undefined,
        }),
      });
      callbacksRef.current.onConnectedAndJoined?.({ reconnected: wasReconnect });
    },
    [code, resolvedMainCode]
  );

  useEffect(() => {
    if (!code || !joinToken) {
      setConnectionStatus('Disconnected');
      return undefined;
    }

    intentionalCloseRef.current = false;
    backoffAttemptRef.current = 0;

    const handleAdmitSignal = (client, event) => {
      if (!admittedRef.current) {
        admittedRef.current = true;
        const swappedToken = event?.joinToken && event.joinToken !== joinToken;
        callbacksRef.current.onAdmitted?.(event);
        if (!swappedToken) {
          activateRoomSubscriptions(client);
        }
      }
    };

    const scheduleReconnect = () => {
      if (intentionalCloseRef.current || reconnectTimerRef.current) {
        return;
      }
      setConnectionStatus('Reconnecting...');
      const delay = Math.min(
        INITIAL_BACKOFF_MS * Math.pow(2, backoffAttemptRef.current),
        MAX_BACKOFF_MS
      );
      backoffAttemptRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (intentionalCloseRef.current || connectingLockRef.current) {
        return;
      }
      connectingLockRef.current = true;
      clearSubscriptions();

      if (clientRef.current) {
        try {
          clientRef.current.deactivate();
        } catch {
          // Ignore old client cleanup errors.
        }
      }

      const client = new Client({
        webSocketFactory: () => new SockJS(WS_URL),
        connectHeaders: {
          Authorization: `Bearer ${joinToken}`,
        },
        reconnectDelay: 0,
        heartbeatIncoming: 10000,
        heartbeatOutgoing: 10000,
        debug: () => {},
      });

      client.onConnect = () => {
        connectingLockRef.current = false;
        backoffAttemptRef.current = 0;
        clearReconnectTimer();
        setConnectionStatus('Connected');

        subscriptionsRef.current.push(
          client.subscribe(`/topic/room/${code}`, (frame) => {
            const event = safeParseJson(frame.body);
            if (!event) {
              return;
            }
            if (
              event.type === 'ADMIT' &&
              Number(event.targetParticipantId) === Number(participantId)
            ) {
              handleAdmitSignal(client, event);
              return;
            }
            if (
              event.type === 'DENY' &&
              Number(event.targetParticipantId) === Number(participantId)
            ) {
              intentionalCloseRef.current = true;
              callbacksRef.current.onDenied?.(event);
              client.deactivate();
              return;
            }
            callbacksRef.current.onRoomEvent?.(event);
          }),
          client.subscribe('/user/queue/chat', (frame) => {
            const msg = safeParseJson(frame.body);
            if (!msg) {
              return;
            }
            if (msg.type === 'ADMITTED') {
              handleAdmitSignal(client, msg);
              return;
            }
            if (msg.type === 'DENIED') {
              intentionalCloseRef.current = true;
              callbacksRef.current.onDenied?.(msg);
              client.deactivate();
              return;
            }
            if (admittedRef.current) {
              callbacksRef.current.onChatMessage?.(msg, true);
            }
          }),
          client.subscribe('/user/queue/host-action', (frame) => {
            const event = safeParseJson(frame.body);
            if (!event) {
              return;
            }
            if (event.type === 'ADMIT' || event.type === 'ADMITTED') {
              handleAdmitSignal(client, event);
              return;
            }
            if (event.type === 'DENY' || event.type === 'DENIED') {
              intentionalCloseRef.current = true;
              callbacksRef.current.onDenied?.(event);
              client.deactivate();
              return;
            }
            callbacksRef.current.onHostAction?.(event);
          }),
          client.subscribe('/user/queue/errors', (frame) => {
            const err = safeParseJson(frame.body);
            callbacksRef.current.onError?.(err?.message || 'Signaling error');
          })
        );

        if (admittedRef.current) {
          activateRoomSubscriptions(client);
        }
      };

      client.onStompError = (frame) => {
        connectingLockRef.current = false;
        const msg = frame?.headers?.message || '';
        if (msg.toLowerCase().includes('no longer active')) {
          intentionalCloseRef.current = true;
          setConnectionStatus('Disconnected');
          callbacksRef.current.onError?.(msg);
          return;
        }
        scheduleReconnect();
      };

      client.onWebSocketClose = () => {
        connectingLockRef.current = false;
        clearSubscriptions();
        if (!intentionalCloseRef.current) {
          scheduleReconnect();
        } else {
          setConnectionStatus('Disconnected');
        }
      };

      client.onWebSocketError = () => {
        connectingLockRef.current = false;
      };

      clientRef.current = client;
      client.activate();
    };

    const handleOffline = () => {
      if (!intentionalCloseRef.current) {
        setConnectionStatus('Reconnecting...');
        try {
          clientRef.current?.deactivate();
        } catch {
          // Ignore deactivate error when offline.
        }
      }
    };

    const handleOnline = () => {
      if (!intentionalCloseRef.current) {
        clearReconnectTimer();
        connectingLockRef.current = false;
        backoffAttemptRef.current = 0;
        connect();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    connect();

    return () => {
      intentionalCloseRef.current = true;
      connectingLockRef.current = false;
      clearReconnectTimer();
      clearSubscriptions();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      const activeClient = clientRef.current;
      clientRef.current = null;
      if (activeClient) {
        try {
          activeClient.deactivate();
        } catch {
          // Ignore deactivation errors on unmount.
        }
      }
      setConnectionStatus('Disconnected');
    };
  }, [code, joinToken, participantId, activateRoomSubscriptions, clearReconnectTimer, clearSubscriptions]);

  const publishJson = useCallback((destination, payload) => {
    const client = clientRef.current;
    if (!client?.connected) {
      return false;
    }
    client.publish({
      destination,
      body: payload === undefined ? '' : JSON.stringify(payload),
    });
    return true;
  }, []);

  const sendSignal = useCallback(
    ({ type, targetId, data }) =>
      publishJson(`/app/room/${code}/signal`, {
        type,
        targetId,
        fromId: participantId,
        data,
      }),
    [code, participantId, publishJson]
  );

  const sendChat = useCallback(
    ({ content, recipientId = null }) =>
      publishJson(`/app/room/${code}/chat`, { content, recipientId }),
    [code, publishJson]
  );

  const sendReaction = useCallback(
    (emoji) => publishJson(`/app/room/${code}/reaction`, { emoji }),
    [code, publishJson]
  );

  const sendCaption = useCallback(
    (text, isFinal = true) =>
      publishJson(`/app/room/${code}/caption`, { text, isFinal }),
    [code, publishJson]
  );

  const sendRaiseHand = useCallback(
    (raised) => publishJson(`/app/room/${code}/raise-hand`, { raised }),
    [code, publishJson]
  );

  const sendMediaState = useCallback(
    ({ micEnabled = null, cameraEnabled = null, screenSharing = null }) =>
      publishJson(`/app/room/${code}/media-state`, {
        micEnabled,
        cameraEnabled,
        screenSharing,
      }),
    [code, publishJson]
  );

  const sendHostAction = useCallback(
    ({ type, targetParticipantId = null, targetId = null, locked = null }) => {
      const resolvedTarget = targetParticipantId ?? targetId;
      return publishJson(`/app/room/${code}/host-action`, {
        type,
        targetId: resolvedTarget,
        targetParticipantId: resolvedTarget,
        locked,
      });
    },
    [code, publishJson]
  );

  const sendBreakoutAction = useCallback(
    ({ type, message = null, durationMinutes = null }) =>
      publishJson(`/app/room/${resolvedRoomRef.current}/breakout`, {
        type,
        message,
        durationMinutes,
      }),
    [publishJson]
  );

  const leaveRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    clearReconnectTimer();
    const client = clientRef.current;
    if (client?.connected && admittedRef.current) {
      try {
        client.publish({ destination: `/app/room/${code}/leave`, body: '' });
      } catch {
        // Ignore publish failure when leaving.
      }
    }
    clearSubscriptions();
    if (client) {
      try {
        client.deactivate();
      } catch {
        // Ignore close failure.
      }
    }
    clientRef.current = null;
    setConnectionStatus('Disconnected');
  }, [code, clearReconnectTimer, clearSubscriptions]);

  return {
    connectionStatus,
    sendSignal,
    sendChat,
    sendReaction,
    sendCaption,
    sendRaiseHand,
    sendMediaState,
    sendHostAction,
    sendBreakoutAction,
    leaveRoom,
  };
}
