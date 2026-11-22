'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient, type PubSubClient, type RealtimeChannel } from '@ably/pubsub-device';

interface PlaybackUpdate {
  playbackTime: number;
  isPlaying: boolean;
  serverTimestamp?: number; // Authoritative server timestamp (milliseconds since epoch), from Ably's own message envelope
}

interface ReactionUpdate {
  emoji: string;
  userId: string;
}

interface SkipUpdate {
  streamId: string;
  votes: string[]; // List of user IDs who voted
  threshold: number;
}

interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  content: string;
  createdAt: string;
  user?: { id: string; email: string };
}

interface UseRoomAblyOptions {
  roomId: string | null;
  isCreator: boolean;
  hostUserId?: string | null;
  onPlaybackUpdate?: (data: PlaybackUpdate) => void;
  onStreamChange?: (streamId: string) => void;
  onReaction?: (data: ReactionUpdate) => void;
  onSkipUpdate?: (data: SkipUpdate) => void;
  onChatMessage?: (data: { message: ChatMessage }) => void;
  onChatDelete?: (data: { messageId: string }) => void;
  onRoomLock?: (data: { isLocked: boolean }) => void;
  onRoomMembers?: (data: { action: string; userId: string; newHostId?: string }) => void;
  onMemberMute?: (data: { userId: string; isMuted: boolean }) => void;
  onMemberVoice?: (data: { userId: string; isVoiceAllowed: boolean }) => void;
  onMemberKick?: (data: { userId: string }) => void;
  onMemberBan?: (data: { userId: string }) => void;
  onHostPresenceLeave?: (data: { clientId: string }) => void;
}

export const useRoomAbly = ({
  roomId,
  isCreator,
  hostUserId,
  onPlaybackUpdate,
  onStreamChange,
  onReaction,
  onSkipUpdate,
  onChatMessage,
  onChatDelete,
  onRoomLock,
  onRoomMembers,
  onMemberMute,
  onMemberVoice,
  onMemberKick,
  onMemberBan,
  onHostPresenceLeave,
}: UseRoomAblyOptions) => {
  const ablyRef = useRef<PubSubClient | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  // CRITICAL FIX: Store callbacks in refs to prevent useEffect from re-running
  // when callbacks are recreated (which happens on every render)
  const onPlaybackUpdateRef = useRef(onPlaybackUpdate);
  const onStreamChangeRef = useRef(onStreamChange);
  const onReactionRef = useRef(onReaction);
  const onSkipUpdateRef = useRef(onSkipUpdate);
  const onChatMessageRef = useRef(onChatMessage);
  const onChatDeleteRef = useRef(onChatDelete);
  const onRoomLockRef = useRef(onRoomLock);
  const onRoomMembersRef = useRef(onRoomMembers);
  const onMemberMuteRef = useRef(onMemberMute);
  const onMemberVoiceRef = useRef(onMemberVoice);
  const onMemberKickRef = useRef(onMemberKick);
  const onMemberBanRef = useRef(onMemberBan);
  const onHostPresenceLeaveRef = useRef(onHostPresenceLeave);
  const hostUserIdRef = useRef(hostUserId);

  // Update refs when callbacks change (without triggering useEffect)

  useEffect(() => {
    onPlaybackUpdateRef.current = onPlaybackUpdate;
    onStreamChangeRef.current = onStreamChange;
    onReactionRef.current = onReaction;
    onSkipUpdateRef.current = onSkipUpdate;
    onChatMessageRef.current = onChatMessage;
    onChatDeleteRef.current = onChatDelete;
    onRoomLockRef.current = onRoomLock;
    onRoomMembersRef.current = onRoomMembers;
    onMemberMuteRef.current = onMemberMute;
    onMemberVoiceRef.current = onMemberVoice;
    onMemberKickRef.current = onMemberKick;
    onMemberBanRef.current = onMemberBan;
    onHostPresenceLeaveRef.current = onHostPresenceLeave;
    hostUserIdRef.current = hostUserId;
  }, [onPlaybackUpdate, onStreamChange, onReaction, onSkipUpdate, onChatMessage, onChatDelete, onRoomLock, onRoomMembers, onMemberMute, onMemberVoice, onMemberKick, onMemberBan, onHostPresenceLeave, hostUserId]);

  // Initialize Ably connection
  useEffect(() => {
    // Only run on client side
    if (typeof window === 'undefined') {
      return;
    }

    if (!roomId) {
      return;
    }

    // Never ship the account-wide Ably key to the browser: each client
    // fetches a short-lived token scoped to only this room's channel.
    const ably = createClient({
      authCallback: async (_tokenParams, callback) => {
        try {
          const res = await fetch(`/api/rooms/${roomId}/ably-token`, {
            method: 'POST',
            credentials: 'include',
          });
          if (!res.ok) {
            throw new Error(`Failed to fetch Ably token (${res.status})`);
          }
          const body = await res.json();
          const tokenRequest = body.data || body;
          callback(null, tokenRequest);
        } catch (err) {
          callback(err instanceof Error ? err.message : String(err), null);
        }
      },
    });

    const channel = ably.channels.get(`room:${roomId}`);

    // CRITICAL FIX: Set refs immediately to prevent race conditions
    // This ensures channelRef.current is available even if publishPlaybackUpdate
    // is called before the connection is fully established
    ablyRef.current = ably;
    channelRef.current = channel;

    // Connection events
    ably.connection.on('connected', () => {
      setIsConnected(true);
    });

    ably.connection.on('disconnected', () => {
      setIsConnected(false);
    });

    ably.connection.on('failed', () => {
      console.error('Ably connection failed');
      setIsConnected(false);
    });

    channel.subscribe('playback:update', (message) => {
      const data = message.data as PlaybackUpdate;

      // RAVE-STYLE: Use Ably's message.timestamp directly as authoritative server time
      // No conversion needed - server timestamps are the source of truth
      // message.timestamp is in milliseconds since epoch (server time)
      const serverTimestamp = message.timestamp || Date.now();

      const updateData: PlaybackUpdate = {
        ...data,
        serverTimestamp, // Authoritative server timestamp
      };
      if (!isCreator && onPlaybackUpdateRef.current) {
        onPlaybackUpdateRef.current(updateData);
      }
    });

    // Subscribe to stream changes
    channel.subscribe('stream:change', (message) => {
      const data = message.data as { streamId: string };
      if (onStreamChangeRef.current) {
        onStreamChangeRef.current(data.streamId);
      }
    });

    // Subscribe to reactions
    channel.subscribe('reaction', (message) => {
      const data = message.data as ReactionUpdate;
      if (onReactionRef.current) {
        onReactionRef.current(data);
      }
    });

    // Subscribe to skip votes
    channel.subscribe('skip:update', (message) => {
      const data = message.data as SkipUpdate;
      if (onSkipUpdateRef.current) {
        onSkipUpdateRef.current(data);
      }
    });

    channel.subscribe('chat:message', (message) => {
      onChatMessageRef.current?.(message.data as { message: ChatMessage });
    });
    channel.subscribe('chat:delete', (message) => {
      onChatDeleteRef.current?.(message.data as { messageId: string });
    });
    channel.subscribe('room:lock', (message) => {
      onRoomLockRef.current?.(message.data as { isLocked: boolean });
    });
    channel.subscribe('room:members', (message) => {
      onRoomMembersRef.current?.(message.data as { action: string; userId: string; newHostId?: string });
    });
    channel.subscribe('member:mute', (message) => {
      onMemberMuteRef.current?.(message.data as { userId: string; isMuted: boolean });
    });
    channel.subscribe('member:voice', (message) => {
      onMemberVoiceRef.current?.(message.data as { userId: string; isVoiceAllowed: boolean });
    });
    channel.subscribe('member:kick', (message) => {
      onMemberKickRef.current?.(message.data as { userId: string });
    });
    channel.subscribe('member:ban', (message) => {
      onMemberBanRef.current?.(message.data as { userId: string });
    });

    const onPresenceLeave = (member: { clientId?: string }) => {
      const clientId = member?.clientId;
      if (!clientId) return;
      if (hostUserIdRef.current && clientId === hostUserIdRef.current) {
        onHostPresenceLeaveRef.current?.({ clientId });
      }
    };

    try {
      channel.presence.subscribe('leave', onPresenceLeave);
    } catch (e) {
      console.error('Failed to subscribe to Ably presence:', e);
    }

    const enterPresence = () => {
      try {
        const enter = channel.presence?.enter;
        if (typeof enter === 'function') {
          const maybePromise = enter.call(channel.presence, { role: isCreator ? 'host' : 'member' });
          if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
            void (maybePromise as Promise<void>).catch(() => {});
          }
        }
      } catch {
        // ignore presence enter errors
      }
    };

    enterPresence();
    ably.connection.on('connected', enterPresence);

    return () => {
      try {
        ably.connection.off('connected', enterPresence);
      } catch {}
      ablyRef.current = null;
      channelRef.current = null;

      try {
        channel.unsubscribe();
      } catch {}

      try {
        channel.presence.unsubscribe('leave', onPresenceLeave);
      } catch {}

      try {
        ably.connection?.off();
      } catch {}

      try {
        const close = (ably as { close?: () => unknown }).close;
        if (typeof close === 'function') {
          void Promise.resolve()
            .then(() => {
              try { return close.call(ably); } catch { return; }
            })
            .catch(() => {
              // ignore close errors (e.g. connection already closed)
            });
        }
      } catch {
        // ignore cleanup errors
      }
    };
  }, [roomId, isCreator]); // CRITICAL FIX: Removed callbacks from dependencies to prevent constant re-runs

  // Clients only hold a subscribe-scoped Ably token (see
  // /api/rooms/[id]/ably-token) - all publishing is done server-side by the
  // API routes that validate the request (playback, play, skip, reaction),
  // so a client can't forge a creator-only event by calling the SDK directly.

  return {
    isConnected,
  };
};


