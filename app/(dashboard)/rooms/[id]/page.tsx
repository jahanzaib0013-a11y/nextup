'use client';

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import Image from 'next/image';
import { useSession } from 'next-auth/react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { Appbar, useToast } from '@/src/components';
import { ThumbsUp, Loader2, Plus, Users, LogOut, Search, X, Play, Link2, Crown, Eye, Send, Lock, Unlock, MicOff, Mic, Ban, Trash2, MessageSquare, Calendar, Bell, BellOff, Copy, Volume2, Volume1, VolumeX, SkipForward, Clock, ImagePlus, Pencil, CreditCard, Smartphone, QrCode } from 'lucide-react';
import { motion } from 'framer-motion';
import type { YouTubePlayer } from '@/src/types';
import { PlayerState, type YouTubeVideo } from '@/src/types/youtube';
import { useRoomAbly } from '@/src/hooks';
import { getApiErrorMessage } from '@/src/lib/utils';
import FloatingReactions from '@/src/components/rooms/FloatingReactions';
import RoomVoicePanel, { RoomVoicePanelUI, VoiceChatMicButton, RoomCameraOverlay } from '@/src/components/features/RoomVoicePanel';
import { loadYouTubeAPI, getPlayerStateName } from '@/src/lib/youtube/youtube-api.utils';
import {
  subscribeToDebugInfo,
  generateDiagnosticReport
} from '@/src/lib/youtube/youtube-debug.utils';
import { SYNC_INTERVALS, LATENCY_SMOOTHING_ALPHA } from '@/src/constants/rooms';
import {
  decideDriftCorrection,
  decidePlayStateCorrection,
  smoothLatency,
  computeJitter,
  getJitterAdjustedThresholds,
  shouldForceCorrectionAfterBuffering,
  INITIAL_DRIFT_SYNC_STATE,
  type DriftSyncState,
} from '@/src/features/rooms/utils/playbackSync.utils';
interface RoomStream {
  id: string;
  streamId: string;
  customThumbnail?: string | null;
  stream: {
    id: string;
    title: string;
    url: string;
    extractedId: string;
    bigImg: string;
    smallImg: string;
    type: string;
  };
  addedBy: {
    id: string;
  };
  upvoteCount: number;
  upvotes: Array<{ id: string; userId: string }>;
}

interface Room {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  isLocked?: boolean;
  isPaid?: boolean;
  priceAmount?: number | null;
  currency?: string | null;
  accessGranted?: boolean;
  requiresPurchase?: boolean;
  purchaseStatus?: "NONE" | "PENDING" | "COMPLETED" | "FAILED" | "CANCELLED";
  creator: {
    id: string;
    email?: string;
    image?: string | null;
  };
  members: Array<{
    id: string;
    userId: string;
    user: {
      id: string;
      email?: string;
      image?: string | null;
    };
    role: string;
    isMuted?: boolean;
    isVoiceAllowed?: boolean;
  }>;
  streams: RoomStream[];
  currentStream: {
    id: string;
    customThumbnail?: string | null;
    stream: {
      id: string;
      title: string;
      url: string;
      extractedId: string;
      bigImg: string;
      smallImg: string;
    };
  } | null;
  _count: {
    members: number;
    streams: number;
    followers?: number;
  };
  playbackTime: number | null;
  isPlaying: boolean;
  lastSyncTime: string | null;
  lastHostSeenAt?: string | null;
  isFollowedByMe?: boolean;
  followersCount?: number;
  events?: Array<{
    id: string;
    title: string;
    description?: string | null;
    scheduledAt: string;
    videoUrl?: string | null;
    videoTitle?: string | null;
    videoExtractedId?: string | null;
    videoThumbnail?: string | null;
    createdBy?: { id: string; email?: string; image?: string | null };
  }>;
}

interface ChatMessage {
  id: string;
  roomId?: string;
  userId: string;
  content: string;
  createdAt: string;
  user?: { id: string; email?: string; image?: string | null };
}

function UserAvatar({
  name,
  image,
  size = 32,
  className = '',
}: {
  name?: string | null;
  image?: string | null;
  size?: number;
  className?: string;
}) {
  const [imgError, setImgError] = useState(false);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const showImage = !!image && !imgError;

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden bg-gradient-to-br from-brand/80 to-brand-dark text-brand-ink font-semibold shrink-0 ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.42)) }}
      title={name || 'User'}
      aria-label={name || 'User'}
    >
      {showImage ? (
        <img
          src={image as string}
          alt={name || 'User'}
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
          referrerPolicy="no-referrer"
        />
      ) : (
        initial
      )}
    </span>
  );
}

// YouTube types are imported from shared types file

export default function RoomPage() {
  const { data: session, status } = useSession();
  const { addToast } = useToast();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const roomId = params?.id as string;
  const premiereEventId = searchParams.get('event');
  const [premiereNow, setPremiereNow] = useState(Date.now());

  useEffect(() => {
    if (status === 'unauthenticated' && roomId) {
      router.replace(`/login?callbackUrl=${encodeURIComponent(`/rooms/${roomId}${premiereEventId ? `?event=${encodeURIComponent(premiereEventId)}` : ''}`)}`);
    }
  }, [status, roomId, router, premiereEventId]);

  useEffect(() => {
    if (!premiereEventId) return;
    setPremiereNow(Date.now());
    const t = setInterval(() => setPremiereNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [premiereEventId]);

  const purchaseHandledRef = useRef<string | null>(null);
  const fetchRoomRef = useRef<(() => Promise<Room | null>) | null>(null);
  useEffect(() => {
    const purchase = searchParams.get('purchase');
    if (!purchase || !roomId) return;
    const key = `${roomId}:${purchase}`;
    if (purchaseHandledRef.current === key) return;
    purchaseHandledRef.current = key;
    if (purchase === 'success') addToast('Payment successful. Room access unlocked.', 'success');
    else if (purchase === 'failed') addToast('Payment was not completed.', 'error');
    else if (purchase === 'return') addToast('Returned from payment. Checking access...', 'info');
    void fetchRoomRef.current?.();
    router.replace(`/rooms/${roomId}${premiereEventId ? `?event=${encodeURIComponent(premiereEventId)}` : ''}`);
  }, [searchParams, roomId, router, premiereEventId, addToast]);

  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [paymentIntent, setPaymentIntent] = useState<'CYBERSOURCE' | 'RAAST'>('CYBERSOURCE');
  const [raastUnavailable, setRaastUnavailable] = useState(false);
  const [upvotedStreams, setUpvotedStreams] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!userId || !room?.requiresPurchase || room.accessGranted) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/payments/safepay/capabilities', { credentials: 'include' });
        if (!res.ok) return;
        const payload = await res.json().catch(() => ({}));
        const capabilities = (payload?.data ?? payload)?.capabilities as Record<string, unknown> | undefined;
        if (active && capabilities?.RAAST === false) setRaastUnavailable(true);
      } catch {
        // Keep the option visible; the purchase route returns a clear error if selected.
      }
    })();
    return () => { active = false; };
  }, [userId, room?.requiresPurchase, room?.accessGranted]);
  const [isUpvoting, setIsUpvoting] = useState<string | null>(null);
  const [showAddStream, setShowAddStream] = useState(false);
  const [showInviteOptions, setShowInviteOptions] = useState(false);
  const [showEventsPanel, setShowEventsPanel] = useState(false);
  const [showPeoplePanel, setShowPeoplePanel] = useState(false);
  const eventsPanelContainerRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{
    id: string;
    title: string;
    url: string;
    thumbnail: string;
    channelTitle: string;
  }>>([]);
  const [reactions, setReactions] = useState<Array<{ id: string; emoji: string; x: number }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isAddingStream, setIsAddingStream] = useState(false);
  const [addStreamThumbnail, setAddStreamThumbnail] = useState('');
  const [isUploadingAddStreamThumbnail, setIsUploadingAddStreamThumbnail] = useState(false);
  const [skipInfo, setSkipInfo] = useState<{ streamId: string | null, votes: string[], threshold: number }>({
    streamId: null,
    votes: [],
    threshold: 0
  });
  const [isVotingToSkip, setIsVotingToSkip] = useState(false);
  const [recommendedVideos, setRecommendedVideos] = useState<YouTubeVideo[]>([]);
  const [isLoadingRecommended, setIsLoadingRecommended] = useState(false);
  const [isNearEnd, setIsNearEnd] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldStickChatToBottomRef = useRef(true);
  const [isClaimingHost, setIsClaimingHost] = useState(false);
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);
  const [isCreatingEvent, setIsCreatingEvent] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventScheduledAt, setEventScheduledAt] = useState('');
  const [eventVideoStreamId, setEventVideoStreamId] = useState('');
  const [eventVideoSearchQuery, setEventVideoSearchQuery] = useState('');
  const [eventVideoSearchResults, setEventVideoSearchResults] = useState<Array<{ id: string; title: string; url: string; thumbnail: string; channelTitle: string }>>([]);
  const [isSearchingEventVideo, setIsSearchingEventVideo] = useState(false);
  const [eventSelectedVideo, setEventSelectedVideo] = useState<{ id: string; title: string; url: string; thumbnail: string; channelTitle: string } | null>(null);
  const [eventCustomThumbnail, setEventCustomThumbnail] = useState('');
  const [isUploadingEventThumbnail, setIsUploadingEventThumbnail] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);

  // YouTube Player API ref (replaces iframe ref)
  const playerRef = useRef<YouTubePlayer | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [debugReport, setDebugReport] = useState<string>('');
  const [localVolume, setLocalVolume] = useState(100);
  const [isLocalMuted, setIsLocalMuted] = useState(false);

  // Debug subscription
  useEffect(() => {
    // Only subscribe if we're hitting errors or issues
    if (playerError || !playerReady) {
      const updateReport = () => setDebugReport(generateDiagnosticReport());
      const unsubscribe = subscribeToDebugInfo(updateReport);
      return unsubscribe;
    }
  }, [playerError, playerReady]);

  const lastSyncRef = useRef<{ time: number; timestamp: number; isPlaying: boolean } | null>(null);
  const isSyncingRef = useRef(false);
  const lastUpdateTimeRef = useRef<number>(0);


  // Store latest playback data from Ably messages to avoid stale state
  const latestPlaybackDataRef = useRef<{ playbackTime: number; isPlaying: boolean; timestamp: number; serverTimestamp?: number } | null>(null);

  // Member-side drift-correction state (see src/features/rooms/utils/playbackSync.utils.ts).
  // Bundled in one ref since these always travel and get read/written together.
  const memberSyncRef = useRef<{
    driftState: DriftSyncState;
    smoothedLatency: number | null;
    recentLatencySamples: number[];
    lastLocalPlayStateChangeAt: number | null;
    bufferingStartedAt: number | null;
  }>({
    driftState: INITIAL_DRIFT_SYNC_STATE,
    smoothedLatency: null,
    recentLatencySamples: [],
    lastLocalPlayStateChangeAt: null,
    bufferingStartedAt: null,
  });
  const hasConnectedOnceRef = useRef(false);
  const autoJoinedRoomIdRef = useRef<string | null>(null);
  const fetchMessagesRef = useRef<(() => Promise<void> | void) | null>(null);
  const autoClaimHostRef = useRef<((opts?: { silent?: boolean }) => Promise<void>) | null>(null);
  const autoClaimInFlightRef = useRef(false);
  const recommendedVideosRef = useRef<YouTubeVideo[]>([]);
  const autoPlayRecommendationInFlightRef = useRef(false);
  const roomStateRef = useRef<Room | null>(null);

  // Determine if user is creator or member
  roomStateRef.current = room;
  const isRoomCreator = useMemo(() => room?.creator.id === userId, [room?.creator.id, userId]);
  const isRoomMember = useMemo(() => room?.members.some((m) => m.userId === userId) || false, [room?.members, userId]);
  const canSpeakInVoice = useMemo(() => isRoomCreator || !!room?.members.some((m) => m.userId === userId && (m as any).isVoiceAllowed), [isRoomCreator, room?.members, userId]);
  const premiereEvent = useMemo(
    () => (premiereEventId ? room?.events?.find((e) => e.id === premiereEventId) || null : null),
    [premiereEventId, room?.events]
  );
  const premiereTarget = premiereEvent ? new Date(premiereEvent.scheduledAt).getTime() : 0;
  const premiereWaiting = !!premiereEvent && premiereTarget > premiereNow;

  // Dev-only console logging for the player lifecycle; never hits the network.
  const serverLog = useCallback((msg: string) => {
    if (process.env.NODE_ENV !== 'development') return;
    console.log(`[SyncDebug] ${msg}`);
  }, []);

  // Initialize YouTube Player API
  useEffect(() => {
    // The player div only renders once the viewer has room access (see the
    // isRoomMember || isRoomCreator check around the JSX below). Running
    // this before that would target a DOM node that doesn't exist yet, and
    // since extractedId wouldn't change afterward, the player would never
    // get created at all once access is granted a moment later.
    if (!room?.currentStream || !(isRoomMember || isRoomCreator)) return;

    let player: YouTubePlayer | null = null;
    let mounted = true;

    const initPlayer = async () => {
      try {
        serverLog('Loading YouTube API...');
        const YT = await loadYouTubeAPI();

        if (!mounted) return;

        serverLog('YouTube API loaded, creating player...');

        // Create player (mount into a non-React-managed node to avoid DOM reconciliation conflicts)
        const container = playerContainerRef.current;
        if (!container) {
          throw new Error('Player container not found');
        }
        container.innerHTML = '';
        const mount = document.createElement('div');
        mount.id = 'youtube-player';
        mount.className = 'w-full h-full';
        container.appendChild(mount);

        player = new YT.Player(mount, {
          videoId: room.currentStream!.stream.extractedId,
          playerVars: {
            autoplay: 1,
            controls: isRoomCreator ? 1 : 0,
            disablekb: isRoomCreator ? 0 : 1,
            enablejsapi: 1,
            origin: window.location.origin,
            rel: 0, // Don't show related videos from other channels
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: (event) => {
              if (!mounted) return;
              serverLog('Player ready!');
              playerRef.current = event.target;
              try {
                const v = typeof event.target.getVolume === 'function' ? event.target.getVolume() : 100;
                const m = typeof event.target.isMuted === 'function' ? event.target.isMuted() : false;
                setLocalVolume(typeof v === 'number' ? v : 100);
                setIsLocalMuted(!!m);
              } catch {
                // ignore local volume read errors
              }
              setPlayerReady(true);
              setPlayerError(null);
            },
            onStateChange: (event) => {
              if (!mounted) return;
              const stateName = getPlayerStateName(event.data);
              serverLog(`Player state changed: ${stateName} (${event.data})`);

              const now = Date.now();
              const sync = memberSyncRef.current;

              // Marks when the local play/pause state last changed.
              if (event.data === PlayerState.PLAYING || event.data === PlayerState.PAUSED) {
                sync.lastLocalPlayStateChangeAt = now;

                // Guests must not control play/pause; enforce host-authoritative state.
                if (!isRoomCreator && latestPlaybackDataRef.current && applyAuthoritativePlaybackRef.current) {
                  applyAuthoritativePlaybackRef.current(
                    {
                      playbackTime: latestPlaybackDataRef.current.playbackTime,
                      isPlaying: latestPlaybackDataRef.current.isPlaying,
                      serverTimestamp: latestPlaybackDataRef.current.serverTimestamp,
                    },
                    { forceImmediate: true }
                  );
                }
              }

              // Track buffering duration here, right on the state-change
              // event, rather than only polling for it inside
              // applyAuthoritativePlayback - this lets a long stall trigger
              // a catch-up correction the instant playback resumes, instead
              // of waiting for the next broadcast tick.
              if (event.data === PlayerState.BUFFERING) {
                if (sync.bufferingStartedAt === null) {
                  sync.bufferingStartedAt = now;
                }
              } else if (event.data === PlayerState.PLAYING) {
                const wasLongStall = shouldForceCorrectionAfterBuffering(sync.bufferingStartedAt, now);
                sync.bufferingStartedAt = null;
                if (wasLongStall && latestPlaybackDataRef.current && applyAuthoritativePlaybackRef.current) {
                  applyAuthoritativePlaybackRef.current(
                    {
                      playbackTime: latestPlaybackDataRef.current.playbackTime,
                      isPlaying: latestPlaybackDataRef.current.isPlaying,
                      serverTimestamp: latestPlaybackDataRef.current.serverTimestamp,
                    },
                    { forceImmediate: true }
                  );
                }
              } else if (event.data === PlayerState.ENDED) {
                playNextStreamRef.current();
              }
            },
            onError: (event) => {
              if (!mounted) return;
              const errorMsg = `Player error: ${event.data}`;
              serverLog(errorMsg);
              setPlayerError(errorMsg);
            }
          }
        });
            } catch (error) {
        if (!mounted) return;
        const errorMsg = `Failed to initialize YouTube player: ${error}`;
        serverLog(errorMsg);
        setPlayerError(errorMsg);
      }
    };

    initPlayer();

    return () => {
      mounted = false;
      serverLog('Cleaning up player...');
      if (player) {
        try {
          player.destroy();
        } catch (err) {
          console.error('Error destroying player:', err);
        }
      }
      if (playerContainerRef.current) {
        playerContainerRef.current.innerHTML = '';
      }
      playerRef.current = null;
      setPlayerReady(false);
    };
  }, [room?.currentStream?.stream.extractedId, serverLog, isRoomMember, isRoomCreator]);

  // Ref for handlePlayStream to avoid circular dependency
  const handlePlayStreamRef = useRef<((streamId: string) => Promise<void>) | null>(null);
  const playNextStreamRef = useRef<() => void>(() => {});

  // Applies an authoritative playback snapshot (from an Ably broadcast, or a
  // REST refetch after reconnecting) to the local player. See
  // src/features/rooms/utils/playbackSync.utils.ts for the correction rules.
  const applyAuthoritativePlayback = useCallback((
    data: { playbackTime: number; isPlaying: boolean; serverTimestamp?: number },
    opts?: { forceImmediate?: boolean }
  ) => {
    if (isRoomCreator || !playerRef.current || !playerReady) return;

    try {
      const now = Date.now();
      const player = playerRef.current;
      const sync = memberSyncRef.current;
      const forceImmediate = opts?.forceImmediate ?? false;

      let actualTime = 0;
      try {
        actualTime = player.getCurrentTime();
      } catch (err) {
        console.warn('[Sync] Could not get current time:', err);
        actualTime = latestPlaybackDataRef.current?.playbackTime || 0;
      }

      const currentState = player.getPlayerState();

      // Smooth the one-way latency estimate instead of trusting one
      // message's timestamp, so a single slow/fast message doesn't inject
      // its noise straight into the correction target. Also keep a short
      // rolling window of raw samples to estimate jitter.
      const rawLatency = data.serverTimestamp ? now - data.serverTimestamp : 0;
      sync.smoothedLatency = smoothLatency(sync.smoothedLatency, rawLatency, LATENCY_SMOOTHING_ALPHA);
      sync.recentLatencySamples = [...sync.recentLatencySamples, rawLatency].slice(-5);
      const jitter = computeJitter(sync.recentLatencySamples);
      const { softSyncEnter, maxRate } = getJitterAdjustedThresholds(jitter);

      const targetTime = data.isPlaying
        ? data.playbackTime + sync.smoothedLatency / 1000
        : data.playbackTime;

      const driftResult = decideDriftCorrection({
        actualTime,
        playerState: currentState,
        targetTime,
        now,
        state: sync.driftState,
        forceImmediate,
        softSyncEnter,
        maxRate,
      });
      sync.driftState = driftResult.nextState;

      if (driftResult.correction.type === 'seek') {
        player.seekTo(driftResult.correction.time, true);
        player.setPlaybackRate(1.0);
      } else if (driftResult.correction.type === 'rate') {
        player.setPlaybackRate(driftResult.correction.rate);
      } else if (player.getPlaybackRate() !== 1.0) {
        // No active correction: make sure a previous nudge isn't still in
        // effect. Tied to the next real decision instead of a wall-clock
        // timer, so there's no race between a timer reverting the rate and
        // a fresh correction being computed at the same moment.
        player.setPlaybackRate(1.0);
      }

      const playStateCorrection = decidePlayStateCorrection({
        playerState: currentState,
        targetIsPlaying: data.isPlaying,
        now,
        // Guests must always follow host play/pause; ignore local hold window.
        lastLocalStateChangeAt: null,
      });
      if (playStateCorrection.type === 'play') {
        player.playVideo();
      } else if (playStateCorrection.type === 'pause') {
        player.pauseVideo();
      }

      latestPlaybackDataRef.current = {
        playbackTime: data.playbackTime,
        isPlaying: data.isPlaying,
        timestamp: now,
        serverTimestamp: data.serverTimestamp,
      };

      setRoom(prev => prev ? ({
        ...prev,
        playbackTime: data.playbackTime,
        isPlaying: data.isPlaying,
      }) : null);
    } catch (error) {
      console.error('[Sync] Error handling playback update:', error);
    }
  }, [isRoomCreator, playerReady]);

  const applyAuthoritativePlaybackRef = useRef(applyAuthoritativePlayback);
  useEffect(() => {
    applyAuthoritativePlaybackRef.current = applyAuthoritativePlayback;
  }, [applyAuthoritativePlayback]);

  // Ably real-time hook
  const { isConnected } = useRoomAbly({
    roomId: room?.requiresPurchase && !room?.accessGranted ? null : roomId,
    isCreator: isRoomCreator || false,
    hostUserId: room?.creator.id ?? null,
    onSkipUpdate: (data) => {
      setSkipInfo(data);
      // If it's for current stream, it will be handled by stream:change or just wait for DB sync
    },
    onReaction: (data) => {
      setReactions(prev => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          emoji: data.emoji,
          x: 10 + Math.random() * 80 // random horizontal position 10% to 90%
        }
      ]);
    },
    onPlaybackUpdate: (data) => {
      applyAuthoritativePlayback(data);
    },
    onStreamChange: () => {
      // The server already saved the change; just reload. Calling /play here
      // would re-broadcast stream:change to every client in an endless loop.
      fetchRoom();
    },
    onChatMessage: (data) => {
      if (data?.message) setMessages(prev => prev.some(m => m.id === data.message.id) ? prev : [...prev, data.message]);
    },
    onChatDelete: (data) => {
      if (data?.messageId) setMessages(prev => prev.filter(m => m.id !== data.messageId));
    },
    onRoomLock: (data) => {
      if (typeof data?.isLocked === 'boolean') setRoom(prev => prev ? { ...prev, isLocked: data.isLocked } : prev);
    },
    onRoomMembers: (data) => {
      if (data?.newHostId) {
        if (data.newHostId === userId) {
          addToast('You are now the host of this room', 'info');
        } else {
          addToast('Host changed', 'info');
        }
      }
      fetchRoom();
    },
    onMemberMute: (data) => {
      if (!data?.userId) return;
      setRoom(prev => prev ? { ...prev, members: prev.members.map(m => m.userId === data.userId ? { ...m, isMuted: data.isMuted } : m) } : prev);
    },
    onMemberVoice: (data) => {
      if (!data?.userId) return;
      setRoom(prev => prev ? { ...prev, members: prev.members.map(m => m.userId === data.userId ? { ...m, isVoiceAllowed: data.isVoiceAllowed } : m) } : prev);
    },
    onMemberKick: (data) => {
      if (data?.userId === userId) { addToast('You were removed from the room', 'info'); router.push('/rooms'); } else { fetchRoom(); }
    },
    onMemberBan: (data) => {
      if (data?.userId === userId) { addToast('You were banned from this room', 'info'); router.push('/rooms'); } else { fetchRoom(); }
    },
    onHostPresenceLeave: (data) => {
      // Use the ref rather than the `room` closure so a presence event that
      // arrives before a re-render still sees the current membership state.
      const currentRoom = roomStateRef.current;
      const currentHostId = currentRoom?.creator.id;
      if (!roomId || !userId || !currentHostId) return;
      if (!currentRoom?.members.some((m) => m.userId === userId)) return;
      if (data.clientId !== currentHostId || currentHostId === userId) return;
      void (async () => {
        // Host presence leave can be transient during refresh/reconnect. Wait and recheck
        // before attempting takeover so a quick host reload doesn't transfer ownership.
        await new Promise((resolve) => setTimeout(resolve, 8000));
        const latest = await fetchRoom();
        if (!latest || !userId) return;
        if (!latest.members.some((m) => m.userId === userId)) return;
        if (latest.creator.id === userId) return;
        const hostStillMember = latest.members.some((m) => m.userId === latest.creator.id);
        const lastSeen = latest.lastHostSeenAt || latest.lastSyncTime || null;
        const inactiveForMs = lastSeen ? Date.now() - new Date(lastSeen).getTime() : 0;
        const hostInactive = !!lastSeen && inactiveForMs >= 90_000;
        if (!hostStillMember || hostInactive) {
          await autoClaimHostRef.current?.({ silent: true });
        }
      })();
    },
  });



  // Fetch room function (defined early for use in useEffects)
  const fetchRoom = useCallback(async (): Promise<Room | null> => {
    if (!roomId) return null;
    try {
      const response = await fetch(`/api/rooms/${roomId}`, {
        credentials: 'include',
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (response.status === 404) {
          setError('Room not found');
        } else {
          throw new Error(getApiErrorMessage(response, errData, 'Failed to fetch room'));
        }
        return null;
      }

      const data = await response.json();
      // Keep this ref in sync immediately so membership-dependent handlers
      // (host claim, presence leave) never act on a stale snapshot.
      roomStateRef.current = data;
      setRoom(data);
      serverLog(`Room Loaded: ${data.id} | Creator: ${data.creator.id} | MyId: ${userId} | isCreator: ${data.creator.id === userId}`);
      setError(null);
      return data;
    } catch (error) {
      console.error('Error fetching room:', error);
      if (!room) {
        setError('Failed to load room. Please try again.');
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [roomId, userId, serverLog]); // DO NOT include room here, it causes infinite loops
  fetchRoomRef.current = fetchRoom;

  // Get user ID
  useEffect(() => {
    if (session?.user?.email) {
      fetchUserId();
    }
  }, [session]);

  // NOTE: Using direct YouTube iframe embed instead of IFrame Player API
  // The API was failing to load due to environmental blocking (extensions, firewall, etc.)
  // Direct iframe is simpler and more reliable across different environments

  // Fetch room data
  useEffect(() => {
    if (roomId) {
      fetchRoom();
    }
  }, [roomId, fetchRoom]);

  // Auto-select most upvoted stream if no current stream is set (host can still manually pick/play)
  useEffect(() => {
    if (!room || !userId) return;
    const isHost = room.creator.id === userId;
    if (!isHost || room.streams.length === 0) return;
    if (room.currentStream) return;

    const sorted = [...room.streams].sort((a, b) => b.upvoteCount - a.upvoteCount);
    const top = sorted[0];
    if (top && handlePlayStreamRef.current) {
      handlePlayStreamRef.current(top.streamId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id, room?.currentStream?.id, room?.streams?.length, userId, room?.creator?.id]);

  // Track upvoted streams
  useEffect(() => {
    if (room && userId) {
      const upvoted = new Set<string>();
      room.streams.forEach((rs) => {
        const userUpvoted = rs.upvotes?.some((u) => u.userId === userId);
        if (userUpvoted) {
          upvoted.add(rs.streamId);
        }
      });
      setUpvotedStreams(upvoted);
    }
  }, [room, userId]);

  // Reset skip votes when stream changes
  useEffect(() => {
    const currentStreamId = room?.currentStream?.stream.id || null;
    if (currentStreamId !== skipInfo.streamId) {
      setSkipInfo({
        streamId: currentStreamId,
        votes: [],
        threshold: 0
      });
    }
  }, [room?.currentStream?.id, skipInfo.streamId]);

  // Fetch recommended videos based on current stream
  useEffect(() => {
    const currentVideoId = room?.currentStream?.stream.extractedId;
    if (!currentVideoId) {
      setRecommendedVideos([]);
      return;
    }

    const fetchRecommended = async () => {
      try {
        setIsLoadingRecommended(true);
        const response = await fetch(`/api/youtube/related?videoId=${currentVideoId}`);
        if (response.ok) {
          const data = await response.json();
          const result = data.data || data;
          setRecommendedVideos(result.videos || []);
        }
            } catch (error) {
        console.error('Error fetching recommended videos:', error);
      } finally {
        setIsLoadingRecommended(false);
      }
    };

    fetchRecommended();
  }, [room?.currentStream?.stream.extractedId]);

  useEffect(() => {
    recommendedVideosRef.current = recommendedVideos;
  }, [recommendedVideos]);

  useEffect(() => {
    setIsNearEnd(false);
  }, [room?.currentStream?.stream?.id]);

  useEffect(() => {
    if (!room?.currentStream?.stream?.id) {
      setIsNearEnd(false);
      return;
    }
    const checkNearEnd = () => {
      const p = playerRef.current;
      if (!p || typeof p.getDuration !== 'function' || typeof p.getCurrentTime !== 'function') return;
      try {
        const duration = p.getDuration?.() || 0;
        const current = p.getCurrentTime?.() || 0;
        if (!duration || !Number.isFinite(duration) || !Number.isFinite(current)) return;
        const remaining = duration - current;
        setIsNearEnd(remaining <= 20 && remaining >= 0);
      } catch {
        // ignore
      }
    };
    checkNearEnd();
    const t = setInterval(checkNearEnd, 5000);
    return () => clearInterval(t);
  }, [room?.currentStream?.stream?.id, playerReady]);

  // Update playback state (creator only) - no debouncing when playing for ultra-tight sync
  const updatePlaybackState = async (playbackTime: number, isPlaying: boolean, immediate = false) => {
    const isRoomCreatorCheck = room?.creator.id === userId;

    if (!roomId || !isRoomCreatorCheck) {
      return;
    }

    // No debouncing when playing - send updates every frame for ultra-tight sync
    const now = performance.now();

    // Throttle updates:
    // - Immediate if requested
    // - CREATOR_BROADCAST interval if playing (2s)
    // - 1s if paused
    const throttleInterval = isPlaying ? SYNC_INTERVALS.CREATOR_BROADCAST : 1000;
    if (!immediate && (now - lastUpdateTimeRef.current) < throttleInterval) {
      return;
    }
    lastUpdateTimeRef.current = now;

    // The server persists playback state and relays it to the room's Ably
    // channel in the same request, so there's nothing to publish here.
    try {// Fire and forget DB update - don't wait for response
      fetch(`/api/rooms/${roomId}/playback`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ playbackTime, isPlaying }),
      }).then((response) => {
        if (!response.ok) {
          console.error('Failed to update playback state in DB');
        } else {
          // Update last sync ref on success. scheduleSync() (the creator
          // broadcast loop) reads this timestamp against Date.now(), so it
          // must be recorded on that same basis - not the performance.now()
          // `now` used above for the fetch throttle, which is a different
          // clock (ms since navigation start, not epoch ms) and was making
          // the loop's drift calculation compare across two incompatible
          // time bases.
          lastSyncRef.current = { time: playbackTime, timestamp: Date.now(), isPlaying };
        }
      }).catch((error) => {
        console.error('Error updating playback state in DB:', error);
      });
    } catch (error) {
      console.error('Error updating playback state:', error);
    }
  };

  // Catch up immediately after a reconnect or the tab coming back to the
  // foreground, instead of waiting out the normal cadence (up to
  // CREATOR_BROADCAST) for the next tick to notice. Browsers throttle/suspend
  // requestAnimationFrame (the creator's broadcast loop) in background tabs,
  // and Ably's own retry/resume only guarantees delivery of messages sent
  // *after* reconnecting - a gap while disconnected is otherwise invisible
  // until the next scheduled broadcast. See docs/SYNC_RESEARCH.md §3.
  const catchUpNow = useCallback(async () => {
    if (!roomId) return;
    void fetchMessagesRef.current?.();
    if (isRoomCreator) {
      if (playerRef.current) {
        try {
          const player = playerRef.current;
          updatePlaybackState(player.getCurrentTime(), player.getPlayerState() === PlayerState.PLAYING, true);
        } catch (error) {
          console.error('[Sync] Error forcing catch-up broadcast:', error);
        }
      }
      void fetchRoom();
      return;
    }
    const fresh = await fetchRoom();
    if (fresh) {
      applyAuthoritativePlayback(
        { playbackTime: fresh.playbackTime ?? 0, isPlaying: fresh.isPlaying },
        { forceImmediate: true }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isRoomCreator, fetchRoom, applyAuthoritativePlayback]);

  // Reconnect catch-up: only on a *resume* (isConnected flips true again
  // after having connected before), not the very first connect on mount.
  useEffect(() => {
    if (isConnected) {
      if (hasConnectedOnceRef.current) {
        catchUpNow();
      }
      hasConnectedOnceRef.current = true;
    }
  }, [isConnected, catchUpNow]);

  // Page Visibility catch-up: a backgrounded tab may have stopped
  // broadcasting/correcting at its normal cadence without anything noticing.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        catchUpNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [catchUpNow]);

  // Creator sends playback state updates
  useEffect(() => {
    if (!roomId) return; // Silent return if no room

    if (!roomId || !room?.currentStream || !isRoomCreator || !playerReady || !playerRef.current) {
      return;
    }

    let animationFrameId: number | null = null;
    let lastUpdateTime = 0;

    const scheduleSync = () => {
      if (!isSyncingRef.current && playerRef.current) {
        try {
          const now = Date.now();
          const player = playerRef.current;

          // Get current state directly from player
          const currentTime = player.getCurrentTime();
          const playerState = player.getPlayerState();
          const isPlaying = playerState === PlayerState.PLAYING;

          // Detect seeks or state changes
          const timeSinceLastUpdate = now - lastUpdateTime;

          // Calculate projected time from last sync to detect manual seeks
          let timeDrift = 0;
          if (lastSyncRef.current) {
            const timeSinceSync = (now - lastSyncRef.current.timestamp) / 1000;
            const projectedTime = lastSyncRef.current.time + (lastSyncRef.current.isPlaying ? timeSinceSync : 0);
            timeDrift = Math.abs(currentTime - projectedTime);
          }

          const shouldUpdate =
            (isPlaying !== lastSyncRef.current?.isPlaying) ||
            !lastSyncRef.current ||
            (timeSinceLastUpdate >= SYNC_INTERVALS.CREATOR_BROADCAST) ||
            (timeDrift > 1.5); // Broadcast immediately if time jumps significantly (Seek)

          if (shouldUpdate) {
            updatePlaybackState(currentTime, isPlaying, false);
            lastSyncRef.current = { time: currentTime, timestamp: now, isPlaying };
            lastUpdateTime = now;
          }
        } catch (error) {
          console.error('[Sync] Error syncing playback state:', error);
        }
      }

      // Schedule next frame
      animationFrameId = requestAnimationFrame(scheduleSync);
    };

    // Start the sync loop
    animationFrameId = requestAnimationFrame(scheduleSync);

    return () => {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [roomId, room?.currentStream?.id, room?.creator.id, userId, isRoomCreator, playerReady]);



  const fetchUserId = async () => {
    try {
      const response = await fetch('/api/user', {
        credentials: 'include',
      });
      if (response.ok) {
        const user = await response.json();
        setUserId(user.id);
      }
    } catch (error) {
      console.error('Error fetching user ID:', error);
    }
  };

  const handleJoin = async () => {
    if (!roomId) return;

    try {
      setIsJoining(true);
      const response = await fetch(`/api/rooms/${roomId}/join`, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok) {
        fetchRoom();
      } else {
        const data = await response.json().catch(() => ({}));
        setError(getApiErrorMessage(response, data, 'Failed to join room'));
      }
    } catch (error) {
      console.error('Error joining room:', error);
      setError('Failed to join room. Please try again.');
    } finally {
      setIsJoining(false);
    }
  };

  const handlePurchaseAccess = async (intent: 'CYBERSOURCE' | 'RAAST' = paymentIntent) => {
    if (!roomId) return;
    try {
      setIsPurchasing(true);
      const res = await fetch(`/api/rooms/${roomId}/purchase`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent }),
      });
      const data = await res.json().catch(() => ({}));
      const result = data?.data || data;
      if (!res.ok) {
        const message = getApiErrorMessage(res, data, 'Failed to start payment');
        if (intent === 'RAAST' && /raast is not enabled/i.test(message)) {
          setRaastUnavailable(true);
          setPaymentIntent('CYBERSOURCE');
        }
        throw new Error(message);
      }
      if (result?.alreadyPurchased) {
        addToast('You already have access to this room.', 'success');
        await fetchRoom();
        return;
      }
      if (result?.checkoutUrl) {
        window.location.href = result.checkoutUrl;
        return;
      }
      throw new Error('Checkout URL missing');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to start payment', 'error');
    } finally {
      setIsPurchasing(false);
    }
  };

  // Clicking into a room (from the browse list, an invite link, etc.) is
  // already an unambiguous "I want to join" signal - don't make a logged-in
  // visitor click Join Room again once they've landed here. Guarded by a ref
  // (not just isRoomMember) so a failed join attempt doesn't retry in a loop.
  useEffect(() => {
    if (!roomId || !userId || !room || isRoomMember || isJoining) return;
    if (room.requiresPurchase && !room.accessGranted) return;
    if (autoJoinedRoomIdRef.current === roomId) return;
    autoJoinedRoomIdRef.current = roomId;
    handleJoin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, userId, room, isRoomMember, isJoining]);

  const handleLeave = async () => {
    if (!roomId) return;

    try {
      setIsLeaving(true);
      const response = await fetch(`/api/rooms/${roomId}/leave`, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok) {
        router.push('/rooms');
      } else {
        const data = await response.json().catch(() => ({}));
        addToast(getApiErrorMessage(response, data, 'Failed to leave room'), 'error');
      }
    } catch (error) {
      console.error('Error leaving room:', error);
      addToast('Failed to leave room. Please try again.', 'error');
    } finally {
      setIsLeaving(false);
    }
  };

  const displayName = (email?: string) => email ? email.split('@')[0] : 'User';
  const avatarName = (email?: string) => displayName(email);

  const fetchMessages = useCallback(async () => {
    if (!roomId || !(isRoomMember || isRoomCreator)) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/messages`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const result = data.data || data;
        setMessages(result.messages || []);
      }
    } catch (e) {
      console.error('Error fetching messages:', e);
    }
  }, [roomId, isRoomMember, isRoomCreator]);

  useEffect(() => {
    fetchMessagesRef.current = fetchMessages;
  }, [fetchMessages]);

  useEffect(() => {
    if (roomId && (isRoomMember || isRoomCreator)) fetchMessages();
  }, [roomId, isRoomMember, isRoomCreator, fetchMessages]);

  useEffect(() => {
    if (shouldStickChatToBottomRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages]);

  const handleChatScroll = () => {
    const el = chatContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickChatToBottomRef.current = distanceFromBottom < 80;
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = chatInput.trim();
    if (!content || !roomId || isSendingChat) return;
    try {
      setIsSendingChat(true);
      const res = await fetch(`/api/rooms/${roomId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setChatInput('');
        const result = data.data || data;
        if (result.message) setMessages(prev => prev.some(m => m.id === result.message.id) ? prev : [...prev, result.message]);
      } else {
        addToast(getApiErrorMessage(res, data, 'Failed to send message'), 'error');
      }
    } catch (err) {
      console.error('Error sending chat:', err);
      addToast('Failed to send message. Please try again.', 'error');
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!roomId) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/messages/${messageId}`, { method: 'DELETE', credentials: 'include' });
      if (res.ok) {
        setMessages(prev => prev.filter(m => m.id !== messageId));
      } else {
        const data = await res.json().catch(() => ({}));
        addToast(getApiErrorMessage(res, data, 'Failed to delete message'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to delete message. Please try again.', 'error');
    }
  };

  const handleToggleLock = async () => {
    if (!roomId) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/lock`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ isLocked: !room?.isLocked }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const result = data.data || data;
        setRoom(prev => prev ? { ...prev, isLocked: result.isLocked } : prev);
        addToast(result.isLocked ? 'Room locked' : 'Room unlocked', 'success');
      } else {
        addToast(getApiErrorMessage(res, data, 'Failed to update room lock'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to update room lock. Please try again.', 'error');
    }
  };

  const handleKick = async (targetUserId: string) => {
    if (!roomId) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/members/${targetUserId}`, { method: 'DELETE', credentials: 'include' });
      if (res.ok) {
        fetchRoom();
        addToast('User removed from room', 'success');
      } else {
        const data = await res.json().catch(() => ({}));
        addToast(getApiErrorMessage(res, data, 'Failed to remove user'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to remove user. Please try again.', 'error');
    }
  };

  const handleBan = async (targetUserId: string) => {
    if (!roomId) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/bans/${targetUserId}`, { method: 'POST', credentials: 'include' });
      if (res.ok) {
        fetchRoom();
        addToast('User banned from room', 'success');
      } else {
        const data = await res.json().catch(() => ({}));
        addToast(getApiErrorMessage(res, data, 'Failed to ban user'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to ban user. Please try again.', 'error');
    }
  };

  const handleVoicePermission = async (targetUserId: string) => {
    if (!roomId) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/members/${targetUserId}/voice`, { method: 'PUT', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const result = data.data || data;
        setRoom(prev => prev ? { ...prev, members: prev.members.map(m => m.userId === result.userId ? { ...m, isVoiceAllowed: result.isVoiceAllowed } : m) } : prev);
      } else {
        addToast(getApiErrorMessage(res, data, 'Failed to update voice permission'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to update voice permission. Please try again.', 'error');
    }
  };

  const handleClaimHost = async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    if (!roomId || autoClaimInFlightRef.current) return;
    // Auto-claim can be triggered by presence events or the inactivity timer
    // before a viewer has joined. The API requires membership, so never call it
    // for someone who is not in the room.
    if (!roomStateRef.current?.members.some((m) => m.userId === userId)) return;
    try {
      autoClaimInFlightRef.current = true;
      setIsClaimingHost(true);
      const res = await fetch(`/api/rooms/${roomId}/host/claim`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const result = data.data || data;
        if (result.transferred || result.newHostId === userId) {
          addToast('You are now the host', 'success');
        } else if (!silent) {
          addToast(result.reason === 'already-host' ? 'You are already the host' : 'Host claim processed', 'info');
        }
        await fetchRoom();
      } else {
        const msg = getApiErrorMessage(res, data, 'Failed to claim host');
        if (!silent || !/still active/i.test(String(msg))) {
          addToast(msg, 'error');
        }
      }
    } catch (e) {
      console.error(e);
      if (!silent) addToast('Failed to claim host. Please try again.', 'error');
    } finally {
      autoClaimInFlightRef.current = false;
      setIsClaimingHost(false);
    }
  };

  useEffect(() => {
    autoClaimHostRef.current = handleClaimHost;
  });

  const handleToggleFollow = async () => {
    if (!roomId || !userId || isTogglingFollow) return;
    try {
      setIsTogglingFollow(true);
      const isFollowed = !!room?.isFollowedByMe;
      const res = await fetch(`/api/rooms/${roomId}/follow`, {
        method: isFollowed ? 'DELETE' : 'POST',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const result = data.data || data;
        setRoom((prev) => prev ? { ...prev, isFollowedByMe: !!result.isFollowed, followersCount: result.followersCount ?? prev.followersCount } : prev);
        addToast(result.isFollowed ? 'Room followed. You will see upcoming events as reminders.' : 'Room unfollowed.', 'success');
      } else {
        addToast(getApiErrorMessage(res, data, 'Failed to update follow'), 'error');
      }
    } catch (e) {
      console.error(e);
      addToast('Failed to update follow. Please try again.', 'error');
    } finally {
      setIsTogglingFollow(false);
    }
  };

  useEffect(() => {
    if (!showEventsPanel) return;
    const q = eventVideoSearchQuery.trim();
    if (!q) {
      setEventVideoSearchResults([]);
      setIsSearchingEventVideo(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        setIsSearchingEventVideo(true);
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`, { credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const result = data.data || data;
          setEventVideoSearchResults(Array.isArray(result?.videos) ? result.videos : []);
        } else {
          setEventVideoSearchResults([]);
        }
      } catch {
        setEventVideoSearchResults([]);
      } finally {
        setIsSearchingEventVideo(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [eventVideoSearchQuery, showEventsPanel]);

  useEffect(() => {
    if (!showEventsPanel) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const el = eventsPanelContainerRef.current;
      if (el && !el.contains(e.target as Node)) {
        setShowEventsPanel(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [showEventsPanel]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !isRoomCreator || isCreatingEvent) return;
    const title = eventTitle.trim();
    if (!title || !eventScheduledAt) {
      addToast('Event title and time are required', 'error');
      return;
    }
    try {
      setIsCreatingEvent(true);
      const scheduledAt = new Date(eventScheduledAt).toISOString();
      const selectedStream = eventVideoStreamId ? room?.streams.find((s) => s.streamId === eventVideoStreamId) : null;
      const payload: any = { title, description: eventDescription.trim() || undefined, scheduledAt };
      if (eventSelectedVideo) {
        payload.videoUrl = eventSelectedVideo.url;
        payload.videoTitle = eventSelectedVideo.title;
        payload.videoExtractedId = eventSelectedVideo.id;
        payload.videoThumbnail = eventSelectedVideo.thumbnail || undefined;
      } else if (selectedStream) {
        payload.videoUrl = selectedStream.stream.url;
        payload.videoTitle = selectedStream.stream.title;
        payload.videoExtractedId = selectedStream.stream.extractedId;
        payload.videoThumbnail = selectedStream.customThumbnail || selectedStream.stream.smallImg || selectedStream.stream.bigImg || undefined;
      }
      if (eventCustomThumbnail) payload.videoThumbnail = eventCustomThumbnail;
      const isEditing = !!editingEventId;
      const url = isEditing ? `/api/rooms/${roomId}/events/${editingEventId}` : `/api/rooms/${roomId}/events`;
      const method = isEditing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEventTitle('');
        setEventDescription('');
        setEventScheduledAt('');
        setEventVideoStreamId('');
        setEventSelectedVideo(null);
        setEventVideoSearchQuery('');
        setEventVideoSearchResults([]);
        setEventCustomThumbnail('');
        setEditingEventId(null);
        addToast(isEditing ? 'Event updated' : 'Event scheduled', 'success');
        await fetchRoom();
      } else {
        addToast(getApiErrorMessage(res, data, isEditing ? 'Failed to update event' : 'Failed to schedule event'), 'error');
      }
    } catch (err) {
      console.error(err);
      addToast('Failed to schedule event. Please try again.', 'error');
    } finally {
      setIsCreatingEvent(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!roomId || !isRoomCreator) return;
    try {
      const res = await fetch(`/api/rooms/${roomId}/events/${eventId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (editingEventId === eventId) {
          setEditingEventId(null);
          setEventTitle(''); setEventDescription(''); setEventScheduledAt(''); setEventVideoStreamId(''); setEventSelectedVideo(null); setEventCustomThumbnail('');
        }
        addToast('Event removed', 'success');
        await fetchRoom();
      } else {
        addToast(getApiErrorMessage(res, data, 'Failed to remove event'), 'error');
      }
    } catch (err) {
      console.error(err);
      addToast('Failed to remove event. Please try again.', 'error');
    }
  };

  useEffect(() => {
    // Viewers who never joined must not attempt to claim host; the API
    // rejects them and the timer would keep logging the same 403.
    if (!roomId || !userId || isRoomCreator || !isRoomMember) return;

    const HOST_INACTIVE_MS = 90_000;
    const CHECK_INTERVAL_MS = 12_000;

    const checkAndClaim = async () => {
      if (autoClaimInFlightRef.current) return;
      const latest = await fetchRoom();
      if (!latest || !userId || latest.creator.id === userId) return;
      if (!latest.members.some((m) => m.userId === userId)) return;
      const hostStillMember = latest.members.some((m) => m.userId === latest.creator.id);
      const lastSeen = latest.lastHostSeenAt || latest.lastSyncTime || null;
      // Do not treat missing heartbeat/sync timestamps as infinite inactivity while the host
      // is still a member. This prevents host stealing on refresh/load before heartbeat arrives.
      const inactiveForMs = lastSeen ? Date.now() - new Date(lastSeen).getTime() : 0;
      const hostInactive = !!lastSeen && inactiveForMs >= HOST_INACTIVE_MS;
      if (!hostStillMember || hostInactive) {
        await autoClaimHostRef.current?.({ silent: true });
      }
    };

    const interval = setInterval(() => { void checkAndClaim(); }, CHECK_INTERVAL_MS);
    const timeout = setTimeout(() => { void checkAndClaim(); }, 15_000);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [roomId, userId, isRoomCreator, isRoomMember, fetchRoom]);

  useEffect(() => {
    if (!roomId || !isRoomCreator) return;

    const sendHeartbeat = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        await fetch(`/api/rooms/${roomId}/host/heartbeat`, {
          method: 'POST',
          credentials: 'include',
        });
      } catch {
        // best-effort heartbeat
      }
    };

    void sendHeartbeat();
    const interval = setInterval(() => { void sendHeartbeat(); }, 12_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void sendHeartbeat();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [roomId, isRoomCreator]);

  useEffect(() => {
    if (!roomId || !isRoomCreator) return;

    const stopOnClose = () => {
      try {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (nav?.type === 'reload') return;
        const current = roomStateRef.current;
        if (!current?.currentStream) return;
        const url = `/api/rooms/${roomId}/host/stop-on-close`;
        if (navigator.sendBeacon) {
          navigator.sendBeacon(url);
        } else {
          void fetch(url, { method: 'POST', credentials: 'include', keepalive: true });
        }
      } catch {
        // best-effort
      }
    };

    const onPageHide = (e: PageTransitionEvent) => {
      if (e.persisted) return;
      stopOnClose();
    };

    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [roomId, isRoomCreator]);

  const sendReaction = (emoji: string) => {
    if (!userId || !roomId) return;
    fetch(`/api/rooms/${roomId}/reaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ emoji }),
    }).catch((error) => console.error('Error sending reaction:', error));
    setReactions(prev => [...prev, { id: `${Date.now()}-${Math.random()}`, emoji, x: 10 + Math.random() * 80 }]);
  };

  const handleLocalVolumeChange = (value: number) => {
    const next = Math.max(0, Math.min(100, Math.round(value)));
    setLocalVolume(next);
    const player = playerRef.current;
    if (!player) return;
    try {
      if (typeof player.setVolume === 'function') player.setVolume(next);
      if (next > 0 && isLocalMuted && typeof player.unMute === 'function') {
        player.unMute();
        setIsLocalMuted(false);
      }
    } catch (err) {
      console.warn('[Player] Failed to set local volume', err);
    }
  };

  const toggleLocalMute = () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      const muted = typeof player.isMuted === 'function' ? player.isMuted() : isLocalMuted;
      if (muted) {
        if (typeof player.unMute === 'function') player.unMute();
        setIsLocalMuted(false);
      } else {
        if (typeof player.mute === 'function') player.mute();
        setIsLocalMuted(true);
      }
    } catch (err) {
      console.warn('[Player] Failed to toggle local mute', err);
      setIsLocalMuted((m) => !m);
    }
  };

  const fetchSearchResults = useCallback(async (q: string) => {
    const query = q.trim();
    if (!query) {
      setSearchResults([]);
      return;
    }
    try {
      setIsSearching(true);
      const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`, {
        credentials: 'include',
      });
      if (response.ok) {
        const data = await response.json();
        setSearchResults(data.videos || []);
      } else {
        const data = await response.json().catch(() => ({}));
        addToast(getApiErrorMessage(response, data, 'Failed to search videos'), 'error');
      }
    } catch (error) {
      console.error('Error searching YouTube:', error);
      addToast('Failed to search videos. Please try again.', 'error');
    } finally {
      setIsSearching(false);
    }
  }, [addToast]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchSearchResults(searchQuery);
  };

  // Live YouTube suggestions as user types in queue search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      fetchSearchResults(q);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, fetchSearchResults]);

  const uploadCustomThumbnail = async (file: File, onDone: (url: string) => void, setBusy: (v: boolean) => void) => {
    try {
      setBusy(true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads/thumbnail', { method: 'POST', credentials: 'include', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(getApiErrorMessage(res, data, 'Failed to upload thumbnail'));
      const url = data?.data?.url || data?.url;
      if (typeof url !== 'string' || !url) throw new Error('Invalid upload response');
      onDone(url);
      addToast('Thumbnail uploaded', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to upload thumbnail', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddStream = async (video: {
    id: string;
    title: string;
    url: string;
    thumbnail: string;
    channelTitle: string;
  }) => {
    if (!roomId) return;

    try {
      setIsAddingStream(true);
      const response = await fetch(`/api/rooms/${roomId}/streams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          url: video.url,
          title: video.title,
          ...(addStreamThumbnail ? { customThumbnail: addStreamThumbnail } : {}),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const result = data.data || data;
        // The API returns RoomStream with stream.id, we need stream.id for handlePlayStream
        const addedStreamId = result.stream?.id || result.streamId;

        setSearchQuery('');
        setSearchResults([]);
        setShowAddStream(false);

        // Auto-vote for the newly added stream (single-vote rule moves vote here)
        if (addedStreamId) {
          try {
            await fetch(`/api/rooms/${roomId}/streams/${addedStreamId}/upvote`, {
              method: 'POST',
              credentials: 'include',
            });
            setUpvotedStreams(new Set([addedStreamId]));
          } catch {}
        }

        // Refresh room data
        await fetchRoom();

        // If there's no current stream, host can auto-start the newly added stream
        if (addedStreamId && !room?.currentStream && isRoomCreator && handlePlayStreamRef.current) {
          // Wait a bit for the room to update, then set as current
          setTimeout(() => {
            try {
              handlePlayStreamRef.current?.(addedStreamId);
            } catch (error) {
              console.error('Error setting stream as current:', error);
            }
          }, 500);
        }
      } else {
        const data = await response.json().catch(() => ({}));
        const msg = data?.error?.message || data?.error || data?.message || '';
        const code = data?.error?.code || data?.code;
        if (code === 'ALREADY_EXISTS' || /already in room/i.test(String(msg))) {
          // Already in queue: vote for it instead of duplicating
          const existing = room?.streams.find((rs) => rs.stream.extractedId === video.id || rs.stream.id === video.id);
          if (existing) {
            if (!upvotedStreams.has(existing.streamId)) {
              await handleUpvote(existing.streamId);
            } else {
              await fetchRoom();
            }
          } else {
            await fetchRoom();
          }
          setSearchQuery('');
          setSearchResults([]);
          setShowAddStream(false);
        } else {
          addToast(msg || 'Failed to add stream', 'error');
        }
      }
    } catch (error) {
      console.error('Error adding stream:', error);
      addToast('Failed to add stream. Please try again.', 'error');
    } finally {
      setIsAddingStream(false);
    }
  };

  const handleRecommendUpvote = async (video: YouTubeVideo) => {
    if (!roomId || !userId || isAddingStream) return;

    try {
      setIsAddingStream(true);

      // Check if video is already in the room
      const existingRoomStream = room?.streams.find(rs => rs.stream.extractedId === video.id);

      if (existingRoomStream) {
        // Ensure it's voted (single-vote rule moves vote here)
        if (!upvotedStreams.has(existingRoomStream.streamId)) {
          await handleUpvote(existingRoomStream.streamId);
        } else {
          await fetchRoom();
        }
      } else {
        // Add it, then vote for it
        const response = await fetch(`/api/rooms/${roomId}/streams`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ url: video.url, title: video.title }),
        });

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const result = data.data || data;
          const addedStreamId = result.stream?.id || result.streamId;
          if (addedStreamId) {
            try {
              await fetch(`/api/rooms/${roomId}/streams/${addedStreamId}/upvote`, {
                method: 'POST',
                credentials: 'include',
              });
            } catch {}
          }
          await fetchRoom();
        } else {
          const data = await response.json().catch(() => ({}));
          const msg = data?.error?.message || data?.error || data?.message || '';
          const code = data?.error?.code || data?.code;
          if (code === 'ALREADY_EXISTS' || /already in room/i.test(String(msg))) {
            const existing = room?.streams.find((rs) => rs.stream.extractedId === video.id || rs.stream.id === video.id);
            if (existing && !upvotedStreams.has(existing.streamId)) {
              await handleUpvote(existing.streamId);
            } else {
              await fetchRoom();
            }
          } else {
            addToast(msg || 'Failed to add recommended video', 'error');
          }
        }
      }
    } catch (error) {
      console.error('Error handling recommended upvote:', error);
      addToast('Failed to update recommendation. Please try again.', 'error');
    } finally {
      setIsAddingStream(false);
    }
  };

  const handleUpvote = async (streamId: string) => {
    if (!userId || !roomId || isUpvoting) return;

    const previousUpvotedStreams = new Set(upvotedStreams);
    const isUpvoted = previousUpvotedStreams.has(streamId);

    try {
      setIsUpvoting(streamId);
      const endpoint = isUpvoted
        ? `/api/rooms/${roomId}/streams/${streamId}/downvote`
        : `/api/rooms/${roomId}/streams/${streamId}/upvote`;

      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok) {
        if (isUpvoted) {
          const newUpvotedStreams = new Set(previousUpvotedStreams);
          newUpvotedStreams.delete(streamId);
          setUpvotedStreams(newUpvotedStreams);
        } else {
          // Single-vote rule: move vote to this stream only
          setUpvotedStreams(new Set([streamId]));
        }
        fetchRoom();
      } else {
        setUpvotedStreams(previousUpvotedStreams);
        const data = await response.json().catch(() => ({}));
        addToast(getApiErrorMessage(response, data, 'Failed to update vote'), 'error');
        fetchRoom();
      }
    } catch (error) {
      console.error('Error upvoting:', error);
      setUpvotedStreams(previousUpvotedStreams);
      addToast('Failed to update vote. Please try again.', 'error');
    } finally {
      setIsUpvoting(null);
    }
  };

  const handlePlayStream = useCallback(async (streamId: string) => {
    if (!roomId) {
      return;
    }

    try {
      const response = await fetch(`/api/rooms/${roomId}/streams/${streamId}/play`, {
        method: 'PUT',
        credentials: 'include',
      });
      if (response.ok) {
        // Server relays the stream change over Ably after persisting it.
        fetchRoom();
      } else {
        const data = await response.json().catch(() => ({}));
        addToast(getApiErrorMessage(response, data, 'Failed to play stream'), 'error');
      }
    } catch (error) {
      console.error('Error playing stream:', error);
      addToast('Failed to play stream. Please try again.', 'error');
    }
  }, [roomId, fetchRoom, addToast]);

  const handleManualPlay = useCallback(async (streamId: string) => {
    if (!roomId || !room) return;
    const previousStreamId = room.currentStream?.stream.id || null;

    await handlePlayStream(streamId);

    if (previousStreamId && previousStreamId !== streamId) {
      try {
        const res = await fetch(`/api/rooms/${roomId}/streams/${previousStreamId}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        if (res.ok) {
          await fetchRoom();
        }
      } catch (error) {
        console.error('Error removing previous stream from queue:', error);
      }
    }
  }, [roomId, room, handlePlayStream, fetchRoom]);

  const handleSkipVote = async () => {
    if (!room?.currentStream || !userId || isVotingToSkip) return;

    try {
      setIsVotingToSkip(true);
      const streamId = room.currentStream.stream.id;
      const response = await fetch(`/api/rooms/${roomId}/streams/${streamId}/skip`, {
        method: 'POST',
        credentials: 'include',
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const result = data.data || data;

        // Update local state immediately; the server has already relayed
        // this vote (and any resulting stream change) to the room's channel.
        setSkipInfo({
          streamId,
          votes: result.votes || [],
          threshold: result.threshold || 0
        });

        if (result.shouldSkip) {
          fetchRoom();
        }
      } else {
        addToast(getApiErrorMessage(response, data, 'Failed to vote to skip'), 'error');
      }
    } catch (error) {
      console.error('Error voting to skip:', error);
      addToast('Failed to vote to skip. Please try again.', 'error');
    } finally {
      setIsVotingToSkip(false);
    }
  };

  // Update ref when handlePlayStream is defined
  useEffect(() => {
    handlePlayStreamRef.current = handlePlayStream;
  }, [handlePlayStream]);

  const playNextStream = useCallback(async () => {
    if (!roomId) return;
    const latestRoom = await fetchRoom();
    const sourceRoom = latestRoom || room;
    const endedStreamId = sourceRoom?.currentStream?.stream.id || null;
    if (!endedStreamId) return;

    try {
      const res = await fetch(`/api/rooms/${roomId}/streams/${endedStreamId}/advance`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const result = data?.data || data;
        const nextStreamId = result?.nextStreamId ?? null;
        const advanced = !!result?.advanced;
        const recs = recommendedVideosRef.current || [];
        await fetchRoom();

        // If queue is empty, host auto-plays from recommendations
        const currentIsHost = !!(userId && sourceRoom?.creator?.id === userId);
        if (advanced && !nextStreamId && currentIsHost && !autoPlayRecommendationInFlightRef.current) {
          const currentExtractedId = sourceRoom?.currentStream?.stream?.extractedId;
          const candidate = recs.find((v) => v.id && v.id !== currentExtractedId);
          if (candidate) {
            autoPlayRecommendationInFlightRef.current = true;
            try {
              const carryThumbnail = sourceRoom?.currentStream?.customThumbnail || undefined;
              const addRes = await fetch(`/api/rooms/${roomId}/streams`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                  url: candidate.url,
                  title: candidate.title,
                  ...(carryThumbnail ? { customThumbnail: carryThumbnail } : {}),
                }),
              });
              const addData = await addRes.json().catch(() => ({}));
              if (addRes.ok) {
                const addResult = addData?.data || addData;
                const addedStreamId = addResult?.stream?.id || addResult?.streamId;
                if (addedStreamId) {
                  await fetch(`/api/rooms/${roomId}/streams/${addedStreamId}/play`, {
                    method: 'PUT',
                    credentials: 'include',
                  }).catch(() => null);
                }
              }
              await fetchRoom();
            } finally {
              autoPlayRecommendationInFlightRef.current = false;
            }
          }
        }
      }
    } catch (error) {
      console.error('Error advancing to next stream:', error);
    }
  }, [room, roomId, fetchRoom, userId]);

  useEffect(() => {
    playNextStreamRef.current = () => { void playNextStream(); };
  }, [playNextStream]);


  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 no-scrollbar">
        <Appbar />
        <div className="flex items-center justify-center py-32">
          <Loader2 className="text-brand animate-spin" size={48} />
        </div>
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="min-h-screen bg-gray-50 no-scrollbar">
        <Appbar />
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 flex items-center justify-center min-h-[60vh]">
          <div className="bg-red-50 border border-red-300 rounded-xl p-6 text-center max-w-md w-full">
            <p className="text-red-700">{error}</p>
            <button
              onClick={() => router.push('/rooms')}
              className="mt-4 px-6 py-2 bg-brand text-brand-ink rounded-full hover:bg-brand-dark"
            >
              Back to Rooms
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!room) return null;

  if (room.requiresPurchase && !room.accessGranted) {
    return (
      <div className="min-h-screen bg-gray-50 no-scrollbar">
        <Appbar />
        <div className="max-w-2xl mx-auto px-4 py-16">
          <div className="bg-white border border-gray-200 rounded-2xl p-8 shadow-sm text-center">
            <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4">
              <Lock size={28} />
            </div>
            <h1 className="text-3xl font-bold text-brand-ink mb-2">{room.name}</h1>
            {room.description && <p className="text-gray-600 mb-4">{room.description}</p>}
            <p className="text-gray-700 mb-2">This is a paid room. One-time access is required to join.</p>
            <p className="text-2xl font-bold text-gray-900 mb-6">
              {room.currency || 'PKR'} {room.priceAmount ?? 0}
            </p>
            {!userId ? (
              <a href={`/login?callbackUrl=${encodeURIComponent(`/rooms/${roomId}`)}`} className="inline-flex items-center justify-center px-6 py-3 bg-brand hover:bg-brand-dark text-brand-ink rounded-full font-semibold">
                Sign in to purchase
              </a>
            ) : (
              <div className="space-y-4 text-left">
                <div role="radiogroup" aria-label="Payment method" className="space-y-2">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={paymentIntent === 'CYBERSOURCE'}
                    onClick={() => setPaymentIntent('CYBERSOURCE')}
                    className={`w-full min-h-[44px] flex items-start gap-3 rounded-xl border p-3 transition focus:outline-none focus:ring-2 focus:ring-brand ${
                      paymentIntent === 'CYBERSOURCE' ? 'border-brand bg-brand/5' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <CreditCard size={20} className="mt-0.5 text-brand shrink-0" aria-hidden="true" />
                    <span>
                      <span className="block font-semibold text-gray-900">Card, Google Pay & local wallets</span>
                      <span className="block text-xs text-gray-600">Visa, Mastercard, Google Pay and wallets enabled on your Safepay account.</span>
                    </span>
                  </button>

                  {!raastUnavailable && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paymentIntent === 'RAAST'}
                      onClick={() => setPaymentIntent('RAAST')}
                      className={`w-full min-h-[44px] flex items-start gap-3 rounded-xl border p-3 transition focus:outline-none focus:ring-2 focus:ring-brand ${
                        paymentIntent === 'RAAST' ? 'border-brand bg-brand/5' : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <QrCode size={20} className="mt-0.5 text-brand shrink-0" aria-hidden="true" />
                      <span>
                        <span className="block font-semibold text-gray-900 flex items-center gap-1.5">
                          Raast / bank app <Smartphone size={14} aria-hidden="true" />
                        </span>
                        <span className="block text-xs text-gray-600">Pay by QR or Request to Pay, if enabled for this Safepay account.</span>
                      </span>
                    </button>
                  )}
                </div>

                {raastUnavailable && (
                  <p className="text-sm text-gray-600">Raast is not enabled on this Safepay account. Card and wallet payments are still available.</p>
                )}

                <button
                  onClick={() => void handlePurchaseAccess()}
                  disabled={isPurchasing}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 bg-brand hover:bg-brand-dark text-brand-ink rounded-full font-semibold disabled:opacity-50"
                >
                  {isPurchasing ? <Loader2 size={18} className="animate-spin" /> : null}
                  {isPurchasing ? 'Redirecting to payment...' : 'Pay & Unlock Room'}
                </button>
              </div>
            )}
            {room.purchaseStatus === 'PENDING' && (
              <p className="text-sm text-amber-700 mt-4">A payment is pending. If you already paid, wait a moment and refresh.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // While a logged-in non-member is being auto-joined (see the effect above),
  // show the same spinner as the initial load instead of flashing the
  // "you're not a member yet" view - clicking a room card should feel like
  // landing straight in the room, not like landing on an interstitial page.
  // Guests (no userId) skip this: they never auto-join, so they should still
  // see the normal "sign in to join" messaging immediately.
  if (userId && !isRoomMember && !error) {
    return (
      <div className="min-h-screen bg-gray-50 no-scrollbar">
        <Appbar />
        <div className="flex items-center justify-center py-32">
          <Loader2 className="text-brand animate-spin" size={48} />
        </div>
      </div>
    );
  }

  // Sort streams by upvote count
  const sortedStreams = room.streams ? [...room.streams].sort((a, b) => b.upvoteCount - a.upvoteCount) : [];

  return (
    <RoomVoicePanel roomId={roomId} enabled={!!(isRoomMember || isRoomCreator)} canSpeak={canSpeakInVoice}>
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-brand/5">

      {/* Connection status indicator */}
      {isConnected ? (
        <div className="fixed top-4 right-4 bg-green-500 text-white px-3 py-1 rounded-full text-sm z-50 flex items-center gap-2">
          <span className="size-2 bg-white rounded-full animate-pulse"></span>
          Connected
        </div>
      ) : (
        <div className="fixed top-4 right-4 bg-yellow-500 text-white px-3 py-1 rounded-full text-sm z-50 flex items-center gap-2">
          <span className="size-2 bg-white rounded-full"></span>
          Connecting...
        </div>
      )}

      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h1 className="text-4xl sm:text-5xl font-bold text-brand-ink mb-2">
                {room.name}
              </h1>
              {room.description && (
                <p className="text-gray-600">{room.description}</p>
              )}
              <div className="flex items-center gap-4 mt-2 text-sm text-gray-600">
                <span className="flex items-center gap-1">
                  <Users size={16} />
                  {room._count.members} members
                </span>
                <span>{room._count.streams} streams</span>
                {room.isPaid && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">
                    <Lock size={12} />
                    Paid {room.currency || 'PKR'} {room.priceAmount ?? 0}
                  </span>
                )}
                {isRoomMember && (
                  isRoomCreator ? (
                    <span
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold"
                      title="You created this room and control what plays"
                    >
                      <Crown size={14} />
                      You&apos;re hosting
                    </span>
                  ) : (
                    <span
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-xs font-semibold"
                      title="The host controls playback; vote to skip if you want to change the track"
                    >
                      <Eye size={14} />
                      Watching as a guest
                    </span>
                  )
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {!isRoomMember ? (
                <button
                  onClick={handleJoin}
                  disabled={isJoining || !session}
                  title={!session ? 'Sign in to join this room' : undefined}
                  className="px-6 py-2 bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 font-semibold"
                >
                  {isJoining ? (
                    <>
                      <Loader2 className="animate-spin" size={16} />
                      Joining...
                    </>
                  ) : (
                    'Join Room'
                  )}
                </button>
              ) : (
                <>
                  <div className="relative">
                    <button
                      onClick={() => setShowInviteOptions((v) => !v)}
                      className="p-2.5 bg-white border border-gray-300 text-gray-900 rounded-full hover:bg-gray-50 transition-all inline-flex items-center justify-center"
                      title="Invite options"
                      aria-label="Invite options"
                      aria-expanded={showInviteOptions}
                    >
                      <Link2 size={18} />
                    </button>
                    {showInviteOptions && (
                      <div className="absolute right-0 mt-2 w-72 rounded-xl border border-gray-200 bg-white shadow-lg p-3 z-30">
                        <p className="text-xs font-semibold text-gray-700 mb-2">Invite to room</p>
                        <div className="space-y-2">
                          <div className="rounded-lg border border-gray-200 p-2.5">
                            <p className="text-[11px] uppercase tracking-wide text-gray-500 mb-1">Invite link</p>
                            <div className="flex items-center gap-2">
                              <p className="text-xs text-gray-700 truncate flex-1">{typeof window !== 'undefined' ? `${window.location.origin}/rooms/${roomId}` : `/rooms/${roomId}`}</p>
                              <button
                                onClick={() => {
                                  const roomUrl = `${window.location.origin}/rooms/${roomId}`;
                                  navigator.clipboard.writeText(roomUrl).then(() => {
                                    addToast('Invite link copied!', 'success');
                                    setShowInviteOptions(false);
                                  }).catch(() => addToast('Failed to copy link', 'error'));
                                }}
                                className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-300 hover:bg-gray-50"
                                title="Copy invite link"
                                aria-label="Copy invite link"
                              >
                                <Copy size={14} />
                              </button>
                            </div>
                          </div>
                          <div className="rounded-lg border border-gray-200 p-2.5">
                            <p className="text-[11px] uppercase tracking-wide text-gray-500 mb-1">Room code</p>
                            <div className="flex items-center gap-2">
                              <p className="text-xs text-gray-800 font-mono truncate flex-1">{roomId}</p>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(roomId || '').then(() => {
                                    addToast('Room code copied!', 'success');
                                    setShowInviteOptions(false);
                                  }).catch(() => addToast('Failed to copy room code', 'error'));
                                }}
                                className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-300 hover:bg-gray-50"
                                title="Copy room code"
                                aria-label="Copy room code"
                              >
                                <Copy size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  {isRoomMember && (
                    <button
                      onClick={() => setShowAddStream(true)}
                      className="px-4 py-2 bg-brand text-brand-ink rounded-full hover:bg-brand-dark transition-all flex items-center gap-2 font-semibold"
                    >
                      <Plus size={16} />
                      Add Stream
                    </button>
                  )}
                  <button
                    onClick={handleLeave}
                    disabled={isLeaving}
                    className="px-4 py-2 bg-white border border-gray-300 text-gray-900 rounded-full hover:bg-gray-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 font-semibold"
                    title={isRoomCreator ? "Leave room (host role will transfer to another member)" : "Leave room"}
                  >
                    <LogOut size={16} />
                    Leave
                  </button>
                </>
              )}
            </div>
          </div>
        </motion.div>

        {error && (
          <div className="mb-4 bg-red-50 border border-red-300 rounded-lg p-4">
            <p className="text-red-700 text-sm">{error}</p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
          <div className="min-w-0">
        {/* Premiere Waiting Section */}
        {premiereWaiting && premiereEvent && (() => {
          const diff = Math.max(0, premiereTarget - premiereNow);
          const totalSeconds = Math.floor(diff / 1000);
          const days = Math.floor(totalSeconds / 86400);
          const hours = Math.floor((totalSeconds % 86400) / 3600);
          const minutes = Math.floor((totalSeconds % 3600) / 60);
          const seconds = totalSeconds % 60;
          const thumb = premiereEvent.videoThumbnail || (premiereEvent.videoExtractedId ? `https://i.ytimg.com/vi/${premiereEvent.videoExtractedId}/hqdefault.jpg` : null);
          return (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
              <div className="bg-slate-950 border border-gray-200 rounded-xl overflow-hidden">
                <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                  {thumb ? (
                    <Image src={thumb} alt={premiereEvent.videoTitle || premiereEvent.title} fill sizes="(max-width: 1024px) 100vw, 70vw" className="object-cover scale-105 blur-[3px] brightness-[0.55]" />
                  ) : (
                    <div className="absolute inset-0 bg-slate-900" />
                  )}
                  <div className="absolute inset-0 bg-black/25" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-slate-950/30" />
                  <div className="absolute top-4 left-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/45 border border-white/15 text-xs font-medium text-white">
                    <Clock size={14} />
                    Premieres in
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white font-semibold shadow-lg">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-brand text-brand-ink">
                        <Play size={14} className="ml-0.5" />
                      </span>
                      Premiere
                    </div>
                  </div>
                  <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 text-white">
                    <p className="text-xs sm:text-sm text-white/75 mb-2">{room.name}</p>
                    <h3 className="text-xl sm:text-3xl font-bold leading-tight mb-2">{premiereEvent.title}</h3>
                    {premiereEvent.videoTitle && <p className="text-sm text-white/80 line-clamp-1 mb-4">{premiereEvent.videoTitle}</p>}
                    <div className="flex flex-wrap items-end gap-3 sm:gap-4">
                      {[
                        { label: 'Days', value: days },
                        { label: 'Hours', value: hours },
                        { label: 'Min', value: minutes },
                        { label: 'Sec', value: seconds },
                      ].map((item) => (
                        <div key={item.label} className="min-w-[72px] sm:min-w-[84px] px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-center">
                          <div className="text-2xl sm:text-3xl font-bold tabular-nums">{String(item.value).padStart(2, '0')}</div>
                          <div className="text-[11px] uppercase tracking-wider text-white/70">{item.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })()}

        {/* Player Section */}
        {!premiereWaiting && room.currentStream && (isRoomMember || isRoomCreator) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 max-w-5xl mx-auto"
          >
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-lg">
              {/* YouTube Player Container */}
              <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                {playerError ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-gray-900 z-10">
                    <div className="text-center p-6 max-w-2xl">
                      <p className="text-red-400 mb-2 font-bold text-lg">Player Error</p>
                      <p className="text-gray-300 mb-4">{playerError}</p>

                      <button
                        onClick={() => window.location.reload()}
                        className="bg-brand hover:bg-brand-dark text-brand-ink px-4 py-2 rounded-md mb-4 transition-colors"
                      >
                        Reload Page
                      </button>

                      {/* Diagnostic Info */}
                      <details className="text-left bg-gray-950 p-4 rounded-lg border border-gray-800 text-xs overflow-auto max-h-60 w-full">
                        <summary className="cursor-pointer text-gray-400 font-mono mb-2 hover:text-white">
                          Show Diagnostic Report
                        </summary>
                        <pre className="text-gray-500 whitespace-pre-wrap font-mono">
                          {debugReport || 'Loading diagnostics...'}
                        </pre>
                      </details>
                    </div>
                  </div>
                ) : !playerReady ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
                    <div className="text-center">
                      <Loader2 className="text-brand animate-spin mx-auto mb-2" size={32} />
                      <p className="text-gray-400 text-sm">Loading player...</p>
                    </div>
                  </div>
                ) : null}
                {/* Mount point for YT.Player (kept outside React reconciliation) */}
                <div
                  ref={playerContainerRef}
                  className="absolute top-0 left-0 w-full h-full"
                />
                {!isRoomCreator && (
                  <div
                    className="absolute inset-0 z-10 pointer-events-none"
                    aria-hidden="true"
                    title="Playback is controlled by the host"
                  />
                )}

                {/* Floating Reactions Overlay */}
                <FloatingReactions
                  reactions={reactions}
                  onComplete={(id) => setReactions(prev => prev.filter(r => r.id !== id))}
                />

                <RoomCameraOverlay />
              </div>

              <div className="p-6 flex justify-between items-start gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <h2 className="text-xl font-bold text-gray-900">
                      {room.currentStream.stream.title}
                    </h2>

                  </div>
                  {playerReady && (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-green-600 text-sm flex items-center gap-2">
                        <span className="size-2 bg-green-600 rounded-full animate-pulse"></span>
                        Player Ready
                      </p>
                      <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1.5" title="Volume (only for you)">
                        <button
                          type="button"
                          onClick={toggleLocalMute}
                          className="text-gray-700 hover:text-gray-900 transition-colors"
                          aria-label={isLocalMuted || localVolume === 0 ? 'Unmute' : 'Mute'}
                          title={isLocalMuted || localVolume === 0 ? 'Unmute (only for you)' : 'Mute (only for you)'}
                        >
                          {isLocalMuted || localVolume === 0 ? <VolumeX size={16} /> : localVolume < 50 ? <Volume1 size={16} /> : <Volume2 size={16} />}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={isLocalMuted ? 0 : localVolume}
                          onChange={(e) => handleLocalVolumeChange(Number(e.target.value))}
                          className="w-24 sm:w-28 accent-brand cursor-pointer"
                          aria-label="Volume (only for you)"
                        />
                        <span className="text-[11px] text-gray-600 w-8 text-right tabular-nums">{isLocalMuted ? 0 : localVolume}%</span>
                      </div>
                    </div>
                  )}
                </div>

                {isRoomMember && (
                  <div className="shrink-0">
                    <button
                      onClick={handleSkipVote}
                      disabled={isVotingToSkip}
                      title={
                        skipInfo.votes.includes(userId || '')
                          ? `You voted to skip (${skipInfo.votes.length}/${skipInfo.threshold} needed)`
                          : `Vote to skip (${skipInfo.votes.length}/${skipInfo.threshold} needed)`
                      }
                      aria-label={
                        skipInfo.votes.includes(userId || '')
                          ? `Remove skip vote. ${skipInfo.votes.length} of ${skipInfo.threshold} votes needed`
                          : `Vote to skip. ${skipInfo.votes.length} of ${skipInfo.threshold} votes needed`
                      }
                      className={`group relative inline-flex items-center gap-2 rounded-full border px-3 py-2 transition-all font-medium ${
                        skipInfo.votes.includes(userId || '')
                          ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                      } disabled:opacity-60 disabled:cursor-not-allowed`}
                    >
                      <span className={`inline-flex items-center justify-center rounded-full ${skipInfo.votes.includes(userId || '') ? 'text-red-600' : 'text-gray-700 group-hover:text-gray-900'}`}>
                        {isVotingToSkip ? <Loader2 size={16} className="animate-spin" /> : <SkipForward size={16} />}
                      </span>
                      <span className="text-xs tabular-nums">
                        {skipInfo.votes.length}/{skipInfo.threshold || 0}
                      </span>
                      {skipInfo.threshold > 0 && (
                        <span className="absolute left-3 right-3 -bottom-1 h-1 rounded-full bg-gray-100 overflow-hidden">
                          <motion.span
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(100, (skipInfo.votes.length / skipInfo.threshold) * 100)}%` }}
                            className={`block h-full ${skipInfo.votes.includes(userId || '') ? 'bg-red-500' : 'bg-gray-400'}`}
                          />
                        </span>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {isRoomMember && (
                <div className="px-6 pb-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
                  <span className="text-xs font-medium text-gray-500 mr-1">React</span>
                  {['❤️', '🔥', '👏', '😂', '😮', '💀'].map((emoji) => (
                    <button
                      key={emoji}
                      aria-label={`React with ${emoji}`}
                      onClick={() => sendReaction(emoji)}
                      className="text-xl hover:scale-125 transition-transform p-1 rounded-full hover:bg-gray-100"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {(isRoomMember || isRoomCreator || sortedStreams.length > 0 || recommendedVideos.length > 0) && (
                <div className="border-t border-gray-200 p-4">
                  {(() => {
                    const showSearchResults = false;
                    const showRecommended = recommendedVideos.length > 0 && (sortedStreams.length === 0 || isNearEnd);
                    return (
                      <>
                        <div className="flex items-center justify-between gap-3 mb-3">
                          <h3 className="text-sm font-semibold text-gray-700">
                            {sortedStreams.length > 0 ? 'Queue' : 'Recommended'}
                          </h3>
                          {(isRoomMember || isRoomCreator) && (
                            <form onSubmit={handleSearch} className="flex items-center gap-2">
                              <div className="relative">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                                <input
                                  type="text"
                                  value={searchQuery}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setSearchQuery(v);
                                    if (!v.trim()) {
                                      setSearchResults([]);
                                      setShowAddStream(false);
                                    } else {
                                      setShowAddStream(true);
                                    }
                                  }}
                                  placeholder="Add to queue..."
                                  className="w-44 sm:w-56 pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-300 rounded-full text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/20"
                                />
                              </div>
                              <button
                                type="submit"
                                disabled={isSearching || !searchQuery.trim()}
                                aria-label="Search"
                                className="px-2.5 py-1.5 bg-brand text-brand-ink rounded-full hover:bg-brand-dark disabled:opacity-50"
                              >
                                {isSearching ? <Loader2 className="animate-spin" size={14} /> : <Search size={14} />}
                              </button>
                            </form>
                          )}
                        </div>

                        <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                          {showSearchResults
                            ? searchResults.map((video) => {
                                const inQueue = sortedStreams.find((rs) => rs.stream.extractedId === video.id);
                                const voted = inQueue ? upvotedStreams.has(inQueue.streamId) : false;
                                const upvoteCount = inQueue ? inQueue.upvoteCount : 0;
                                return (
                                  <button
                                    key={video.id}
                                    type="button"
                                    onClick={() => inQueue ? handleUpvote(inQueue.streamId) : handleAddStream(video)}
                                    disabled={isAddingStream || (!!inQueue && isUpvoting === inQueue.streamId)}
                                    className={`flex-shrink-0 w-48 text-left rounded-xl border p-2.5 shadow-sm transition-all disabled:opacity-50 ${
                                      voted ? 'border-brand/50 bg-brand/5' : 'border-gray-200 bg-white hover:border-brand/30'
                                    }`}
                                    title={voted ? 'Click to remove your vote' : 'Click to vote'}
                                    aria-label={voted ? 'Remove vote' : 'Vote'}
                                  >
                                    <div className="relative aspect-video rounded-lg overflow-hidden mb-2 border border-gray-200">
                                      <Image
                                        src={video.thumbnail?.startsWith('//') ? `https:${video.thumbnail}` : (video.thumbnail || '/placeholder.png')}
                                        alt={video.title}
                                        fill
                                        sizes="192px"
                                        className="object-cover"
                                      />
                                      {inQueue && (
                                        <span className="absolute top-1.5 left-1.5 bg-black/70 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                                          In queue
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs font-semibold text-gray-900 line-clamp-2 min-h-[2rem]">{video.title}</p>
                                    <p className="text-[10px] text-gray-600 mt-1 line-clamp-1">{video.channelTitle}</p>
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                      <span className="text-[10px] text-gray-500">{inQueue ? 'In queue' : 'Tap to add & vote'}</span>
                                      <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold ${voted ? 'text-brand-strong' : 'text-gray-700'}`}>
                                        <ThumbsUp size={12} className={voted ? 'fill-brand text-brand' : ''} />
                                        {upvoteCount}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })
                            : sortedStreams.length > 0
                              ? sortedStreams.map((roomStream, index) => {
                                  const isCurrent = room.currentStream?.stream.id === roomStream.stream.id;
                                  const voterMembers = (roomStream.upvotes || [])
                                    .map((u) => room.members.find((m) => m.userId === u.userId))
                                    .filter((m): m is NonNullable<typeof m> => m != null);
                                  const voted = upvotedStreams.has(roomStream.streamId);
                                  return (
                                    <button
                                      key={roomStream.id}
                                      type="button"
                                      onClick={() => handleUpvote(roomStream.streamId)}
                                      disabled={isUpvoting === roomStream.streamId || !userId}
                                      className={`flex-shrink-0 w-52 text-left rounded-xl border p-2.5 shadow-sm transition-all disabled:opacity-50 ${
                                        isCurrent ? 'border-green-400 bg-green-50/60' : voted ? 'border-brand/50 bg-brand/5' : 'border-gray-200 bg-white hover:border-brand/30'
                                      }`}
                                      aria-label={voted ? 'Remove vote' : 'Vote'}
                                      title={voted ? 'Click to remove your vote' : 'Click to vote'}
                                    >
                                      <div className="relative aspect-video rounded-lg overflow-hidden mb-2 border border-gray-200">
                                        <Image
                                          src={roomStream.customThumbnail || roomStream.stream.bigImg || roomStream.stream.smallImg || `https://img.youtube.com/vi/${roomStream.stream.extractedId}/hqdefault.jpg`}
                                          alt={roomStream.stream.title}
                                          fill
                                          sizes="208px"
                                          className="object-cover"
                                        />
                                        <span className="absolute top-1.5 left-1.5 bg-black/70 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                                          {isCurrent ? 'Now Playing' : `#${index + 1} Up Next`}
                                        </span>
                                        {isRoomCreator && !isCurrent && (
                                          <span
                                            role="button"
                                            tabIndex={0}
                                            onClick={(e) => { e.stopPropagation(); handlePlayStream(roomStream.streamId); }}
                                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); handlePlayStream(roomStream.streamId); } }}
                                            className="absolute inset-0 flex items-center justify-center bg-black/20 hover:bg-black/35 transition-colors"
                                            aria-label="Play this video now"
                                          >
                                            <Play size={18} className="ml-0.5" />
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs font-semibold text-gray-900 line-clamp-2 min-h-[2rem]">{roomStream.stream.title}</p>
                                      <div className="mt-2 flex items-center justify-between gap-2">
                                        <div className="flex items-center min-w-0">
                                          <div className="flex -space-x-2">
                                            {voterMembers.slice(0, 4).map((m) => (
                                              <UserAvatar
                                                key={m.userId}
                                                name={displayName(m.user?.email)}
                                                image={m.user?.image}
                                                size={28}
                                                className="border-2 border-white shadow-sm"
                                              />
                                            ))}
                                            {voterMembers.length > 4 && (
                                              <span className="inline-flex items-center justify-center size-7 rounded-full bg-gray-200 text-gray-700 text-[10px] font-bold border-2 border-white">
                                                +{voterMembers.length - 4}
                                              </span>
                                            )}
                                            {voterMembers.length === 0 && (
                                              <span className="text-[10px] text-gray-400 pl-1">No votes yet</span>
                                            )}
                                          </div>
                                        </div>
                                        <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold ${voted ? 'text-brand-strong' : 'text-gray-700'}`}>
                                          {roomStream.upvoteCount} {roomStream.upvoteCount === 1 ? 'vote' : 'votes'}
                                        </span>
                                      </div>
                                    </button>
                                  );
                                })
                              : recommendedVideos.map((video) => {
                                  const inQueue = sortedStreams.find((rs) => rs.stream.extractedId === video.id);
                                  const voted = inQueue ? upvotedStreams.has(inQueue.streamId) : false;
                                  const upvoteCount = inQueue ? inQueue.upvoteCount : 0;
                                  return (
                                    <button
                                      key={video.id}
                                      type="button"
                                      onClick={() => inQueue ? handleUpvote(inQueue.streamId) : handleRecommendUpvote(video)}
                                      disabled={isAddingStream || (!!inQueue && isUpvoting === inQueue.streamId)}
                                      className={`flex-shrink-0 w-48 text-left rounded-xl border p-2.5 shadow-sm transition-all disabled:opacity-50 ${
                                        voted ? 'border-brand/50 bg-brand/5' : 'border-gray-200 bg-white hover:border-brand/30'
                                      }`}
                                      title={voted ? 'Click to remove your vote' : 'Click to vote'}
                                      aria-label={voted ? 'Remove vote' : 'Vote'}
                                    >
                                      <div className="relative aspect-video rounded-lg overflow-hidden mb-2 border border-gray-200">
                                        <Image
                                          src={video.thumbnail?.startsWith('//') ? `https:${video.thumbnail}` : (video.thumbnail || '/placeholder.png')}
                                          alt={video.title}
                                          fill
                                          sizes="192px"
                                          className="object-cover"
                                        />
                                        {inQueue && (
                                          <span className="absolute top-1.5 left-1.5 bg-black/70 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                                            In queue
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs font-semibold text-gray-900 line-clamp-2 min-h-[2rem]">{video.title}</p>
                                      <p className="text-[10px] text-gray-600 mt-1 line-clamp-1">{video.channelTitle}</p>
                                      <div className="mt-2 flex items-center justify-between gap-2">
                                        <span className="text-[10px] text-gray-500">{inQueue ? 'In queue' : 'Tap to add & vote'}</span>
                                        <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold ${voted ? 'text-brand-strong' : 'text-gray-700'}`}>
                                          <ThumbsUp size={12} className={voted ? 'fill-brand text-brand' : ''} />
                                          {upvoteCount}
                                        </span>
                                      </div>
                                    </button>
                                  );
                                })}
                        </div>

                        {showRecommended && sortedStreams.length > 0 && (
                          <>
                            <h3 className="text-sm font-semibold text-gray-700 mt-4 mb-3">Recommended next</h3>
                            <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                              {recommendedVideos.map((video) => {
                                const inQueue = sortedStreams.find((rs) => rs.stream.extractedId === video.id);
                                const voted = inQueue ? upvotedStreams.has(inQueue.streamId) : false;
                                const upvoteCount = inQueue ? inQueue.upvoteCount : 0;
                                return (
                                  <button
                                    key={`rec-${video.id}`}
                                    type="button"
                                    onClick={() => inQueue ? handleUpvote(inQueue.streamId) : handleRecommendUpvote(video)}
                                    disabled={isAddingStream || (!!inQueue && isUpvoting === inQueue.streamId)}
                                    className={`flex-shrink-0 w-48 text-left rounded-xl border p-2.5 shadow-sm transition-all disabled:opacity-50 ${
                                      voted ? 'border-brand/50 bg-brand/5' : 'border-gray-200 bg-white hover:border-brand/30'
                                    }`}
                                    title={voted ? 'Click to remove your vote' : 'Click to add & vote'}
                                    aria-label={voted ? 'Remove vote' : 'Vote'}
                                  >
                                    <div className="relative aspect-video rounded-lg overflow-hidden mb-2 border border-gray-200">
                                      <Image
                                        src={video.thumbnail?.startsWith('//') ? `https:${video.thumbnail}` : (video.thumbnail || '/placeholder.png')}
                                        alt={video.title}
                                        fill
                                        sizes="192px"
                                        className="object-cover"
                                      />
                                      {inQueue && (
                                        <span className="absolute top-1.5 left-1.5 bg-black/70 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                                          In queue
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs font-semibold text-gray-900 line-clamp-2 min-h-[2rem]">{video.title}</p>
                                    <p className="text-[10px] text-gray-600 mt-1 line-clamp-1">{video.channelTitle}</p>
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                      <span className="text-[10px] text-gray-500">{inQueue ? 'In queue' : 'Tap to add & vote'}</span>
                                      <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold ${voted ? 'text-brand-strong' : 'text-gray-700'}`}>
                                        <ThumbsUp size={12} className={voted ? 'fill-brand text-brand' : ''} />
                                        {upvoteCount}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </>
                    );
                  })()}
              </div>
              )}
            </div>
          </motion.div>
        )}

        {showAddStream && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 sm:p-6"
            onClick={() => {
              setShowAddStream(false);
              setSearchQuery('');
              setSearchResults([]);
            }}
          >
            <motion.div
              initial={{ scale: 0.97, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 max-w-5xl w-full max-h-[88vh] overflow-hidden flex flex-col shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-xl sm:text-2xl font-bold text-gray-900">Search videos</h3>
                  <p className="text-sm text-gray-500">Type to find and add to queue</p>
                </div>
                <button
                  onClick={() => {
                    setShowAddStream(false);
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  aria-label="Close search"
                  className="text-gray-500 hover:text-gray-900 p-2 -m-2 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  <X size={22} />
                </button>
              </div>

              <form onSubmit={handleSearch} className="mb-4">
                <div className="relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSearchQuery(v);
                      if (!v.trim()) {
                        setSearchResults([]);
                        setShowAddStream(false);
                      } else {
                        setShowAddStream(true);
                      }
                    }}
                    placeholder="Search YouTube videos..."
                    className="w-full pl-10 pr-12 py-3 bg-gray-50 border border-gray-300 rounded-xl text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400">
                    {isSearching ? <Loader2 className="animate-spin" size={18} /> : <Search size={18} />}
                  </div>
                </div>
              </form>

              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <label className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${isUploadingAddStreamThumbnail || isAddingStream ? 'opacity-50 pointer-events-none' : 'bg-white border-gray-200 text-gray-700 hover:border-brand/40 hover:text-brand-strong'}`}>
                  {isUploadingAddStreamThumbnail ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
                  {addStreamThumbnail ? 'Change custom thumbnail' : 'Custom thumbnail for next add'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    disabled={isAddingStream || isUploadingAddStreamThumbnail}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void uploadCustomThumbnail(f, setAddStreamThumbnail, setIsUploadingAddStreamThumbnail);
                    }}
                  />
                </label>
                {addStreamThumbnail && (
                  <>
                    <div className="relative w-14 aspect-video rounded border border-gray-200 overflow-hidden bg-gray-100">
                      <Image src={addStreamThumbnail} alt="Custom thumbnail" fill sizes="56px" className="object-cover" />
                    </div>
                    <button type="button" onClick={() => setAddStreamThumbnail('')} className="text-gray-500 hover:text-gray-800">Remove</button>
                  </>
                )}
              </div>

              <div className="flex-1 overflow-y-auto pr-1">
                {isSearching && searchResults.length === 0 ? (
                  <div className="h-64 flex flex-col items-center justify-center text-gray-500 gap-3">
                    <Loader2 className="animate-spin text-brand" size={28} />
                    <p className="text-sm">Searching...</p>
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                    {searchResults.map((video) => {
                      const inQueue = sortedStreams.find((rs) => rs.stream.extractedId === video.id);
                      const voted = inQueue ? upvotedStreams.has(inQueue.streamId) : false;
                      const upvoteCount = inQueue ? inQueue.upvoteCount : 0;
                      return (
                        <button
                          key={video.id}
                          type="button"
                          onClick={() => inQueue ? handleUpvote(inQueue.streamId) : handleAddStream(video)}
                          disabled={isAddingStream || (!!inQueue && isUpvoting === inQueue.streamId)}
                          className={`text-left rounded-xl border p-2.5 sm:p-3 shadow-sm transition-all hover:shadow-md disabled:opacity-50 ${
                            voted ? 'border-brand/50 bg-brand/5' : 'border-gray-200 bg-white hover:border-brand/30'
                          }`}
                          title={voted ? 'Click to remove your vote' : 'Click to add & vote'}
                        >
                          <div className="relative aspect-video rounded-lg overflow-hidden mb-2.5 border border-gray-200 bg-gray-100">
                            <Image
                              src={video.thumbnail?.startsWith('//') ? `https:${video.thumbnail}` : (video.thumbnail || '/placeholder.png')}
                              alt={video.title}
                              fill
                              sizes="(max-width: 640px) 50vw, 33vw"
                              className="object-cover"
                            />
                            {inQueue && (
                              <span className="absolute top-1.5 left-1.5 bg-black/70 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                                In queue
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-semibold text-gray-900 line-clamp-2 min-h-[2.5rem]">{video.title}</p>
                          <p className="text-[11px] sm:text-xs text-gray-600 mt-1 line-clamp-1">{video.channelTitle}</p>
                          <div className="mt-2.5 flex items-center justify-between gap-2">
                            <span className="text-[10px] sm:text-xs text-gray-500">{inQueue ? (voted ? 'Voted' : 'Tap to vote') : 'Add & vote'}</span>
                            <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold ${voted ? 'text-brand-strong' : 'text-gray-700'}`}>
                              <ThumbsUp size={12} className={voted ? 'fill-brand text-brand' : ''} />
                              {upvoteCount}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : searchQuery.trim() ? (
                  <div className="h-64 flex flex-col items-center justify-center text-gray-500 gap-2 text-center px-4">
                    <Search size={28} className="text-gray-300" />
                    <p className="text-sm">No results found. Try another search.</p>
                  </div>
                ) : (
                  <div className="h-64 flex flex-col items-center justify-center text-gray-500 gap-2 text-center px-4">
                    <Search size={28} className="text-gray-300" />
                    <p className="text-sm">Start typing to search YouTube</p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}


          </div>
          {(isRoomMember || isRoomCreator) && (
            <div className="space-y-4">
              <div className="flex justify-end gap-2">
                <div className="relative" ref={eventsPanelContainerRef}>
                  <button
                    onClick={() => setShowEventsPanel((v) => !v)}
                    className={`relative inline-flex items-center justify-center w-11 h-11 rounded-full border shadow-sm transition-colors ${
                      room.isFollowedByMe || (room.events && room.events.length > 0)
                        ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                        : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                    title="Events & reminders"
                    aria-label="Events & reminders"
                    aria-expanded={showEventsPanel}
                  >
                    <Bell size={18} className={room.isFollowedByMe ? 'fill-amber-200' : ''} />
                    {(room.events?.length ?? 0) > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-brand-ink text-[10px] font-semibold flex items-center justify-center border border-white">
                        {room.events?.length ?? 0}
                      </span>
                    )}
                  </button>

                  {showEventsPanel && (
                    <div className="absolute right-0 mt-2 w-[24rem] sm:w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white shadow-xl p-4 z-30">
                      <div className="flex items-center justify-between mb-3 gap-2">
                        <div>
                          <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Calendar size={16} /> Events & reminders</h3>
                          <p className="text-[11px] text-gray-500 mt-0.5">{room.events?.length ?? 0} upcoming</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {userId && (
                            <button
                              onClick={handleToggleFollow}
                              disabled={isTogglingFollow}
                              className={`text-xs px-2.5 py-1.5 rounded-full border flex items-center gap-1 disabled:opacity-50 ${room.isFollowedByMe ? 'bg-brand/10 border-brand/30 text-brand-strong' : 'border-gray-300 hover:bg-gray-50 text-gray-700'}`}
                              title={room.isFollowedByMe ? 'Unfollow room reminders' : 'Follow room for reminders'}
                            >
                              {room.isFollowedByMe ? <BellOff size={13} /> : <Bell size={13} />}
                              {isTogglingFollow ? '...' : (room.isFollowedByMe ? 'Following' : 'Follow')}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-gray-500 mb-3">Follow this room to get upcoming watch events in dashboard reminders.</p>

                      {isRoomCreator && (
                        <form onSubmit={handleCreateEvent} className="mb-3 space-y-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
                          <input
                            value={eventTitle}
                            onChange={(e) => setEventTitle(e.target.value)}
                            placeholder="Event title"
                            maxLength={120}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-brand"
                          />
                          <input
                            type="datetime-local"
                            value={eventScheduledAt}
                            onChange={(e) => setEventScheduledAt(e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-brand"
                          />
                          <div className="rounded-lg border border-gray-200 bg-white p-2.5">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <p className="text-xs font-medium text-gray-700">Video (optional)</p>
                              {(eventVideoStreamId || eventSelectedVideo) && (
                                <button
                                  type="button"
                                  onClick={() => { setEventVideoStreamId(''); setEventSelectedVideo(null); setEventCustomThumbnail(''); }}
                                  className="text-[11px] text-gray-500 hover:text-gray-800"
                                >
                                  Clear
                                </button>
                              )}
                            </div>

                            {(eventSelectedVideo || eventVideoStreamId) ? (() => {
                              const selected = eventSelectedVideo
                                ? { title: eventSelectedVideo.title, thumb: eventSelectedVideo.thumbnail }
                                : (() => {
                                    const rs = room.streams.find((r) => r.streamId === eventVideoStreamId);
                                    const s = rs?.stream;
                                    return s ? { title: s.title || s.extractedId, thumb: rs?.customThumbnail || s.smallImg || s.bigImg || '/placeholder.png' } : null;
                                  })();
                              if (!selected) return <p className="text-xs text-gray-500 mb-2">Selected video not found.</p>;
                              const displayThumb = eventCustomThumbnail || selected.thumb;
                              return (
                                <div className="mb-2 p-2 rounded-lg bg-brand/5 border border-brand/20">
                                  <div className="flex items-center gap-2.5">
                                    <div className="relative w-16 aspect-video rounded-md overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                                      <Image src={displayThumb?.startsWith('//') ? `https:${displayThumb}` : (displayThumb || '/placeholder.png')} alt={selected.title || 'Selected video'} fill sizes="64px" className="object-cover" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-medium text-gray-900 line-clamp-2">{selected.title}</p>
                                      <p className="text-[11px] text-brand-strong mt-0.5">{eventCustomThumbnail ? 'Custom thumbnail selected' : 'Selected for event'}</p>
                                    </div>
                                  </div>
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <label className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors ${isUploadingEventThumbnail ? 'opacity-50 pointer-events-none' : 'bg-white border-gray-200 text-gray-700 hover:border-brand/40'}`}>
                                      {isUploadingEventThumbnail ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
                                      {eventCustomThumbnail ? 'Change thumbnail' : 'Upload custom thumbnail'}
                                      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" disabled={isUploadingEventThumbnail}
                                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadCustomThumbnail(f, setEventCustomThumbnail, setIsUploadingEventThumbnail); }} />
                                    </label>
                                    {eventCustomThumbnail && <button type="button" onClick={() => setEventCustomThumbnail('')} className="text-[11px] text-gray-500 hover:text-gray-800">Remove custom</button>}
                                  </div>
                                </div>
                              );
                            })() : (
                              <p className="text-xs text-gray-500 mb-2">Search YouTube or pick from room streams.</p>
                            )}

                            <div className="relative mb-2">
                              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                              <input
                                type="text"
                                value={eventVideoSearchQuery}
                                onChange={(e) => setEventVideoSearchQuery(e.target.value)}
                                placeholder="Search YouTube video..."
                                className="w-full pl-8 pr-8 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-brand"
                              />
                              {isSearchingEventVideo && <Loader2 size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-gray-400" />}
                            </div>

                            {eventVideoSearchQuery.trim() && (
                              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1 mb-2">
                                {isSearchingEventVideo && eventVideoSearchResults.length === 0 ? (
                                  <p className="text-xs text-gray-500 py-2">Searching...</p>
                                ) : eventVideoSearchResults.length > 0 ? eventVideoSearchResults.map((v) => {
                                  const selected = eventSelectedVideo?.id === v.id;
                                  return (
                                    <button
                                      key={v.id}
                                      type="button"
                                      onClick={() => { setEventSelectedVideo(selected ? null : v); setEventVideoStreamId(''); }}
                                      className={`w-full flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors ${selected ? 'bg-brand/10 border-brand/30' : 'bg-gray-50 border-gray-200 hover:bg-white hover:border-gray-300'}`}
                                    >
                                      <div className="relative w-14 aspect-video rounded-md overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                                        <Image src={v.thumbnail?.startsWith('//') ? `https:${v.thumbnail}` : (v.thumbnail || '/placeholder.png')} alt={v.title} fill sizes="56px" className="object-cover" />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-medium text-gray-900 line-clamp-2">{v.title}</p>
                                        <p className="text-[10px] text-gray-500 line-clamp-1">{v.channelTitle}</p>
                                      </div>
                                      <span className={`text-[11px] font-medium shrink-0 ${selected ? 'text-brand-strong' : 'text-gray-400'}`}>{selected ? 'Selected' : 'Pick'}</span>
                                    </button>
                                  );
                                }) : (
                                  <p className="text-xs text-gray-500 py-2">No search results.</p>
                                )}
                              </div>
                            )}

                            <div className="border-t border-gray-100 pt-2">
                              <p className="text-[11px] font-medium text-gray-500 mb-1.5">Room streams</p>
                              <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                                {room.streams.length > 0 ? room.streams.map((rs) => {
                                  const selected = eventVideoStreamId === rs.streamId && !eventSelectedVideo;
                                  return (
                                    <button
                                      key={rs.streamId}
                                      type="button"
                                      onClick={() => { setEventVideoStreamId(selected ? '' : rs.streamId); setEventSelectedVideo(null); }}
                                      className={`w-full flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors ${selected ? 'bg-brand/10 border-brand/30' : 'bg-gray-50 border-gray-200 hover:bg-white hover:border-gray-300'}`}
                                    >
                                      <div className="relative w-14 aspect-video rounded-md overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                                        <Image src={rs.customThumbnail || rs.stream.smallImg || rs.stream.bigImg || '/placeholder.png'} alt={rs.stream.title || 'Video'} fill sizes="56px" className="object-cover" />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-medium text-gray-900 line-clamp-2">{rs.stream.title || rs.stream.extractedId}</p>
                                      </div>
                                      <span className={`text-[11px] font-medium shrink-0 ${selected ? 'text-brand-strong' : 'text-gray-400'}`}>{selected ? 'Selected' : 'Pick'}</span>
                                    </button>
                                  );
                                }) : (
                                  <p className="text-xs text-gray-500 py-1">No room streams yet.</p>
                                )}
                              </div>
                            </div>
                          </div>
                          <input
                            value={eventDescription}
                            onChange={(e) => setEventDescription(e.target.value)}
                            placeholder="Description (optional)"
                            maxLength={500}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-brand"
                          />
                          <div className="flex gap-2">
                            <button type="submit" disabled={isCreatingEvent || !eventTitle.trim() || !eventScheduledAt} className="flex-1 px-3 py-2 bg-brand text-brand-ink rounded-lg text-sm font-medium hover:bg-brand-dark disabled:opacity-50">
                              {isCreatingEvent ? (editingEventId ? 'Updating...' : 'Scheduling...') : (editingEventId ? 'Update event' : 'Schedule event')}
                            </button>
                            {editingEventId && (
                              <button
                                type="button"
                                onClick={() => { setEditingEventId(null); setEventTitle(''); setEventDescription(''); setEventScheduledAt(''); setEventVideoStreamId(''); setEventSelectedVideo(null); setEventCustomThumbnail(''); setEventVideoSearchQuery(''); setEventVideoSearchResults([]); }}
                                className="px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </form>
                      )}

                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {(room.events && room.events.length > 0) ? room.events.map((ev) => {
                          const when = new Date(ev.scheduledAt);
                          const diffMs = when.getTime() - Date.now();
                          const isLiveWindow = diffMs <= 0 && diffMs >= -60 * 60 * 1000;
                          const isSoon = diffMs > 0 && diffMs <= 60 * 60 * 1000;
                          const minutes = Math.round(Math.abs(diffMs) / 60000);
                          const hours = Math.round(Math.abs(diffMs) / 3600000);
                          const days = Math.round(Math.abs(diffMs) / 86400000);
                          const relative = isLiveWindow
                            ? 'Started recently'
                            : diffMs < 0
                              ? 'Past'
                              : minutes < 60
                                ? `In ${minutes} min`
                                : hours < 24
                                  ? `In ${hours} hr`
                                  : `In ${days} day${days === 1 ? '' : 's'}`;
                          return (
                            <div key={ev.id} className={`p-3 rounded-xl border text-sm ${isLiveWindow ? 'bg-green-50 border-green-200' : isSoon ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}`}>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap mb-1">
                                    <div className="font-medium text-gray-900 truncate">{ev.title}</div>
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${isLiveWindow ? 'bg-green-100 border-green-200 text-green-700' : isSoon ? 'bg-amber-100 border-amber-200 text-amber-700' : 'bg-gray-100 border-gray-200 text-gray-600'}`}>
                                      {relative}
                                    </span>
                                  </div>
                                  <div className="text-xs text-gray-600">{when.toLocaleString()}</div>
                                  {ev.videoTitle && <div className="text-xs text-gray-700 mt-1 line-clamp-2"><span className="font-medium">Video:</span> {ev.videoTitle}</div>}
                                  {ev.description && <div className="text-xs text-gray-600 mt-1 line-clamp-2">{ev.description}</div>}
                                  {ev.createdBy?.email && <div className="text-[11px] text-gray-400 mt-1.5">By {displayName(ev.createdBy.email)}</div>}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    onClick={() => {
                                      const text = `${ev.title} - ${when.toLocaleString()}${ev.videoTitle ? `\nVideo: ${ev.videoTitle}` : ''}${ev.description ? `\n${ev.description}` : ''}`;
                                      navigator.clipboard.writeText(text).then(() => addToast('Event details copied', 'success')).catch(() => addToast('Failed to copy event details', 'error'));
                                    }}
                                    className="text-gray-400 hover:text-gray-700 p-1"
                                    aria-label="Copy event details"
                                    title="Copy event details"
                                  >
                                    <Copy size={14} />
                                  </button>
                                  {isRoomCreator && (
                                    <>
                                      <button
                                        onClick={() => {
                                          setEditingEventId(ev.id);
                                          setEventTitle(ev.title || '');
                                          setEventDescription(ev.description || '');
                                          const d = new Date(ev.scheduledAt);
                                          const pad = (n: number) => String(n).padStart(2, '0');
                                          const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                                          setEventScheduledAt(local);
                                          setEventVideoStreamId('');
                                          setEventSelectedVideo(ev.videoUrl ? { id: ev.videoExtractedId || ev.videoUrl, title: ev.videoTitle || ev.title, url: ev.videoUrl, thumbnail: ev.videoThumbnail || '', channelTitle: '' } : null);
                                          setEventCustomThumbnail(ev.videoThumbnail || '');
                                          setEventVideoSearchQuery('');
                                          setEventVideoSearchResults([]);
                                          addToast('Editing event - update the form above', 'info');
                                        }}
                                        className="text-gray-400 hover:text-gray-700 p-1"
                                        aria-label="Edit event"
                                        title="Edit event"
                                      >
                                        <Pencil size={14} />
                                      </button>
                                      <button onClick={() => void handleDeleteEvent(ev.id)} className="text-gray-400 hover:text-red-600 p-1" aria-label="Delete event" title="Remove event">
                                        <Trash2 size={14} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        }) : (
                          <div className="text-center py-6 text-gray-500">
                            <Calendar size={24} className="mx-auto mb-2 text-gray-300" />
                            <p className="text-sm font-medium text-gray-700">No upcoming events</p>
                            <p className="text-xs mt-1">{isRoomCreator ? 'Schedule one so followers get reminders.' : 'Follow this room to get reminders when events are scheduled.'}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    onClick={() => setShowPeoplePanel((v) => !v)}
                    className={`relative inline-flex items-center justify-center w-11 h-11 rounded-full border shadow-sm transition-colors ${
                      room.isLocked ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                    title="People & room controls"
                    aria-label="People & room controls"
                    aria-expanded={showPeoplePanel}
                  >
                    <Users size={18} />
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gray-900 text-white text-[10px] font-semibold flex items-center justify-center border border-white">
                      {room.members.length}
                    </span>
                  </button>

                  {showPeoplePanel && (
                    <div className="absolute right-0 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white shadow-xl p-4 z-30">
                      <div className="flex items-center justify-between mb-3 gap-2">
                        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Users size={16} /> People ({room.members.length})</h3>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {!isRoomCreator && (isRoomMember || false) && (
                            <button
                              onClick={() => void handleClaimHost()}
                              disabled={isClaimingHost}
                              className="text-xs px-2.5 py-1.5 rounded-full border border-gray-300 hover:bg-gray-50 flex items-center gap-1 disabled:opacity-50"
                              title="Claim host if the current host is inactive/disconnected"
                            >
                              <Crown size={13} /> {isClaimingHost ? '...' : 'Claim'}
                            </button>
                          )}
                          {isRoomCreator && (
                            <button onClick={handleToggleLock} className="text-xs px-2.5 py-1.5 rounded-full border border-gray-300 hover:bg-gray-50 flex items-center gap-1">
                              {room.isLocked ? <><Lock size={13} /> Locked</> : <><Unlock size={13} /> Open</>}
                            </button>
                          )}
                          <button
                            onClick={() => setShowPeoplePanel(false)}
                            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100"
                            aria-label="Close people panel"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                      {room.isLocked && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mb-2">Room is locked — new people can’t join.</p>}
                      {(isRoomMember || isRoomCreator) && (
                        <div className="mb-3">
                          <RoomVoicePanelUI />
                        </div>
                      )}
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {room.members.map((m) => {
                          const isCreator = m.userId === room.creator.id || m.role === 'CREATOR';
                          const baseName = displayName(m.user?.email);
                          const name = baseName + (m.userId === userId ? ' (you)' : '');
                          return (
                            <div key={m.userId} className="flex items-center justify-between gap-2 text-sm">
                              <div className="min-w-0 flex items-center gap-2.5">
                                <UserAvatar name={baseName} image={m.user?.image} size={30} />
                                <div className="font-medium text-gray-900 truncate flex items-center gap-1">{name} {isCreator && <Crown size={12} className="text-amber-600" />} {m.isMuted && <span className="text-xs text-red-600">(muted)</span>}</div>
                              </div>
                              {isRoomCreator && !isCreator && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button onClick={() => handleVoicePermission(m.userId)} title={m.isVoiceAllowed ? 'Revoke voice permission' : 'Allow voice'} aria-label="Voice permission" className={`p-1.5 rounded hover:bg-gray-100 ${m.isVoiceAllowed ? 'text-green-600' : 'text-gray-500'}`}>{m.isVoiceAllowed ? <Mic size={14} /> : <MicOff size={14} />}</button>
                                  <button onClick={() => handleKick(m.userId)} title="Remove from room" aria-label="Kick" className="p-1.5 rounded hover:bg-gray-100 text-gray-600"><LogOut size={14} /></button>
                                  <button onClick={() => handleBan(m.userId)} title="Ban user" aria-label="Ban" className="p-1.5 rounded hover:bg-red-50 text-red-600"><Ban size={14} /></button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col h-[420px]">
                <div className="flex items-center justify-between mb-3 gap-2">
                  <h3 className="font-semibold text-gray-900 flex items-center gap-2"><MessageSquare size={18} /> Chat</h3>
                  <span className="text-[11px] text-gray-500">{messages.length} message{messages.length === 1 ? '' : 's'}</span>
                </div>
                <div
                  ref={chatContainerRef}
                  onScroll={handleChatScroll}
                  className="flex-1 overflow-y-auto space-y-3 pr-1"
                >
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-gray-500 gap-2 py-8">
                      <MessageSquare size={28} className="text-gray-300" />
                      <p className="text-sm font-medium text-gray-700">No messages yet</p>
                      <p className="text-xs">Say hi and start the watch party chat.</p>
                    </div>
                  ) : messages.map((msg) => {
                    const mine = msg.userId === userId;
                    const canDelete = mine || isRoomCreator;
                    const name = displayName(msg.user?.email);
                    const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    return (
                      <div key={msg.id} className={`text-sm flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`flex items-end gap-2 max-w-[92%] ${mine ? 'flex-row-reverse' : ''}`}>
                          <UserAvatar name={name} image={msg.user?.image} size={26} className="mb-0.5" />
                          <div className={`${mine ? 'text-right' : 'text-left'} min-w-0`}>
                            <div className={`flex items-center gap-2 mb-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                              <span className="font-medium text-gray-800 text-xs">{name} {mine ? '(you)' : ''}</span>
                              <span className="text-[10px] text-gray-400">{time}</span>
                              {canDelete && <button onClick={() => handleDeleteMessage(msg.id)} aria-label="Delete message" title="Delete message" className="text-gray-400 hover:text-red-600"><Trash2 size={12} /></button>}
                            </div>
                            <div className={`inline-block px-3 py-2 rounded-2xl whitespace-pre-wrap break-words ${mine ? 'bg-brand/20 text-gray-900 rounded-br-md' : 'bg-gray-100 text-gray-900 rounded-bl-md'}`}>{msg.content}</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>
                <form onSubmit={handleSendChat} className="mt-3 flex gap-2 items-end">
                  <textarea
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (!isSendingChat && chatInput.trim() && !room.members.find(m => m.userId === userId)?.isMuted) {
                          void handleSendChat(e as unknown as React.FormEvent);
                        }
                      }
                    }}
                    placeholder={room.members.find(m => m.userId === userId)?.isMuted ? 'You are muted' : 'Type a message... (Enter to send, Shift+Enter for new line)'}
                    disabled={isSendingChat || !!room.members.find(m => m.userId === userId)?.isMuted}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-2xl text-sm focus:outline-none focus:border-brand disabled:bg-gray-100 resize-none min-h-[42px] max-h-[120px]"
                    maxLength={500}
                    rows={1}
                  />
                  <VoiceChatMicButton className="shrink-0" />
                  <button type="submit" disabled={isSendingChat || !chatInput.trim() || !!room.members.find(m => m.userId === userId)?.isMuted} aria-label="Send message" className="p-2.5 bg-brand text-brand-ink rounded-full hover:bg-brand-dark disabled:opacity-50 shrink-0"><Send size={16} /></button>
                </form>
              </div>
            </div>
          )}
        </div>



        {!isRoomMember && !isRoomCreator && (
          <div className="text-center py-12 bg-white rounded-xl border border-gray-200">
            <p className="text-gray-600">Join this room (above) to watch and add streams!</p>
          </div>
        )}
      </div>
    </div >
    </RoomVoicePanel>
  );
}

