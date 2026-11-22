'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useTracks,
} from '@livekit/components-react';
import { ConnectionState, Track } from 'livekit-client';
import type { TrackReference } from '@livekit/components-react';
import { Loader2, Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { getApiErrorMessage } from '@/src/lib/utils';
import { useToast } from '@/src/components/ui';

type VoiceCtx = {
  joined: boolean;
  connecting: boolean;
  canSpeak: boolean;
  micEnabled: boolean;
  error: string | null;
  join: () => Promise<void>;
  leave: () => void;
  toggleMic: () => Promise<void>;
};

const Ctx = createContext<VoiceCtx | null>(null);

export function useRoomVoice() {
  return useContext(Ctx);
}

function InnerControls({ canSpeak, onLeave }: { canSpeak: boolean; onLeave: () => void }) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const connectionState = useConnectionState();
  const participants = useParticipants();

  useEffect(() => {
    if (!canSpeak && isMicrophoneEnabled) {
      void localParticipant.setMicrophoneEnabled(false);
    }
  }, [canSpeak, isMicrophoneEnabled, localParticipant]);

  const toggleMic = async () => {
    if (!canSpeak) return;
    await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
  };
  const toggleCam = async () => {
    await localParticipant.setCameraEnabled(!isCameraEnabled);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-gray-600">
          {connectionState === ConnectionState.Connected ? `Voice connected · ${participants.length} in call` : `Voice ${connectionState.toLowerCase()}`}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleMic}
            disabled={!canSpeak}
            className={`p-2 rounded-full border transition-colors ${isMicrophoneEnabled ? 'bg-white text-gray-700 border-gray-200 hover:border-brand/40' : 'bg-red-50 text-red-700 border-red-200'} disabled:opacity-40`}
            title={!canSpeak ? 'Host has not allowed your mic' : (isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone')}
          >
            {isMicrophoneEnabled ? <Mic size={16} /> : <MicOff size={16} />}
          </button>
          <button
            onClick={toggleCam}
            className={`p-2 rounded-full border transition-colors ${isCameraEnabled ? 'bg-white text-gray-700 border-gray-200 hover:border-brand/40' : 'bg-red-50 text-red-700 border-red-200'}`}
            title={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
          >
            {isCameraEnabled ? <Video size={16} /> : <VideoOff size={16} />}
          </button>
          <button onClick={onLeave} className="p-2 rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors" title="Leave voice">
            <PhoneOff size={16} />
          </button>
        </div>
      </div>

      {!canSpeak && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">Host ne abhi aapko bolne ki permission nahi di.</p>}

      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
        {participants.map((p) => {
          const micOn = p.isMicrophoneEnabled;
          const speaking = p.isSpeaking;
          const name = p.name || p.identity.slice(0, 8);
          return (
            <div key={p.identity} className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border ${speaking ? 'border-brand/40 bg-brand/5' : 'border-gray-100 bg-gray-50'}`}>
              <div className="flex items-center gap-2 min-w-0">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${speaking ? 'bg-brand text-brand-ink' : 'bg-gray-200 text-gray-700'}`}>{name.slice(0, 1).toUpperCase()}</div>
                <span className="text-sm text-gray-800 truncate">{name}{p.isLocal ? ' (You)' : ''}</span>
              </div>
              <div className="flex items-center gap-1 text-gray-500">
                {micOn ? <Mic size={14} className={speaking ? 'text-brand-strong' : ''} /> : <MicOff size={14} className="text-red-500" />}
                {p.isCameraEnabled ? <Video size={14} /> : <VideoOff size={14} className="opacity-50" />}
              </div>
            </div>
          );
        })}
      </div>
      <CameraTiles />
    </div>
  );
}

function CameraTiles() {
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: true });
  const cameraTracks = useMemo(() => tracks.filter((t): t is TrackReference => !!t.publication?.track), [tracks]);
  if (cameraTracks.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      {cameraTracks.map((t) => (
        <div key={`${t.participant.identity}-${t.source}`} className="relative rounded-lg overflow-hidden bg-black aspect-video border border-gray-200">
          <VideoTrack trackRef={t} className="w-full h-full object-cover" />
          <div className="absolute bottom-1 left-1 right-1 text-[11px] text-white bg-black/45 px-1.5 py-0.5 rounded truncate">
            {t.participant?.name || t.participant?.identity?.slice(0, 8)}{t.participant?.isLocal ? ' (You)' : ''}
          </div>
        </div>
      ))}
    </div>
  );
}

function VoiceStateBridge({ canSpeak, onState }: { canSpeak: boolean; onState: (s: { micEnabled: boolean; toggleMic: () => Promise<void> }) => void }) {
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const toggleMic = useCallback(async () => {
    if (!canSpeak && !isMicrophoneEnabled) return;
    await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
  }, [localParticipant, isMicrophoneEnabled, canSpeak]);
  useEffect(() => {
    if (!canSpeak && isMicrophoneEnabled) {
      void localParticipant.setMicrophoneEnabled(false);
    }
  }, [canSpeak, isMicrophoneEnabled, localParticipant]);
  useEffect(() => {
    onState({ micEnabled: isMicrophoneEnabled, toggleMic });
  }, [isMicrophoneEnabled, toggleMic, onState]);
  return null;
}

export default function RoomVoicePanel({
  roomId,
  enabled,
  canSpeak,
  children,
}: {
  roomId: string;
  enabled: boolean;
  canSpeak: boolean;
  children?: React.ReactNode;
}) {
  const [joined, setJoined] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const toggleMicRef = useRef<() => Promise<void>>(async () => {});
  const autoJoinAttemptedRef = useRef(false);

  const join = useCallback(async () => {
    if (!enabled || connecting || joined) return;
    try {
      setConnecting(true);
      setError(null);
      const res = await fetch(`/api/rooms/${roomId}/voice/token`, { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(getApiErrorMessage(res, data, 'Failed to join voice'));
      const result = data?.data || data;
      if (!result?.token || !result?.url) throw new Error('Voice token missing');
      setToken(result.token);
      setUrl(result.url);
      setJoined(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to join voice');
      setJoined(false);
      setToken(null);
      setUrl(null);
    } finally {
      setConnecting(false);
    }
  }, [roomId, enabled, connecting, joined]);

  const leave = useCallback(() => {
    setJoined(false);
    setToken(null);
    setUrl(null);
    setError(null);
    setMicEnabled(false);
    toggleMicRef.current = async () => {};
  }, []);

  useEffect(() => {
    if (!enabled && joined) leave();
  }, [enabled, joined, leave]);

  useEffect(() => {
    if (!enabled || joined || connecting || autoJoinAttemptedRef.current) return;
    autoJoinAttemptedRef.current = true;
    const t = setTimeout(() => { void join(); }, 600);
    return () => clearTimeout(t);
  }, [enabled, joined, connecting, join]);

  useEffect(() => {
    if (!enabled) autoJoinAttemptedRef.current = false;
  }, [enabled]);

  const toggleMic = useCallback(async () => {
    if (!joined) {
      await join();
      return;
    }
    if (!canSpeak) return;
    await toggleMicRef.current();
  }, [joined, join, canSpeak]);

  const ctx = useMemo<VoiceCtx>(() => ({ joined, connecting, canSpeak, micEnabled, error, join, leave, toggleMic }), [joined, connecting, canSpeak, micEnabled, error, join, leave, toggleMic]);

  const content = joined && token && url ? (
    <LiveKitRoom token={token} serverUrl={url} connect={true} audio={false} video={false} onDisconnected={leave} data-lk-theme="default" style={{ background: 'transparent' }}>
      <RoomAudioRenderer />
      <VoiceStateBridge canSpeak={canSpeak} onState={(s) => { setMicEnabled(s.micEnabled); toggleMicRef.current = s.toggleMic; }} />
      {children}
    </LiveKitRoom>
  ) : children;

  return <Ctx.Provider value={ctx}>{content}</Ctx.Provider>;
}

export function RoomVoicePanelUI() {
  const voice = useRoomVoice();
  const [lkReady, setLkReady] = useState(false);
  // useConnectionState throws outside LiveKitRoom; guard by trying to render InnerControls only when joined
  if (!voice) return null;
  const { joined, connecting, canSpeak, error, join, leave } = voice;

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Volume2 size={16} /> Voice / Video</h3>
        {!joined && (
          <button onClick={() => void join()} disabled={connecting} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand text-brand-ink text-sm font-medium hover:bg-brand-dark disabled:opacity-50">
            {connecting ? <Loader2 size={14} className="animate-spin" /> : <Phone size={14} />}
            {connecting ? 'Joining...' : 'Join'}
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-600 mb-2">{error}</p>}
      {!joined ? (
        <p className="text-sm text-gray-500">Host permission de to mic se bol sakte ho. Join karke sun sakte ho.</p>
      ) : (
        <InnerControls canSpeak={canSpeak} onLeave={leave} />
      )}
    </div>
  );
}

export function VoiceChatMicButton({ className = '' }: { className?: string }) {
  const voice = useRoomVoice();
  const { addToast } = useToast();
  if (!voice) return null;
  const { joined, connecting, canSpeak, micEnabled, toggleMic, join } = voice;
  const label = !joined ? 'Join voice' : !canSpeak ? 'Mic permission required' : micEnabled ? 'Mute mic' : 'Unmute mic';
  return (
    <button
      type="button"
      onClick={() => {
        if (connecting) return;
        if (!joined) { void join(); return; }
        if (!canSpeak) { addToast('Host ne abhi aapko bolne ki permission nahi di', 'info'); return; }
        void toggleMic();
      }}
      className={`p-2.5 rounded-full border transition-colors ${micEnabled && joined ? 'bg-brand text-brand-ink border-brand' : 'bg-white text-gray-700 border-gray-200 hover:border-brand/40'} ${(!canSpeak && joined) ? 'opacity-60' : ''} ${className}`}
      title={label}
      aria-label={label}
    >
      {connecting ? <Loader2 size={16} className="animate-spin" /> : (micEnabled && joined ? <Mic size={16} /> : <MicOff size={16} />)}
    </button>
  );
}

function SingleCameraOverlay({ trackRef, index }: { trackRef: TrackReference; index: number }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ w: 220, h: 124 });
  const dragRef = useRef<{ dragging: boolean; ox: number; oy: number } | null>(null);
  const resizeRef = useRef<{ resizing: boolean; sx: number; sy: number; sw: number; sh: number } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const parent = boxRef.current?.offsetParent as HTMLElement | null;
      const pw = parent?.clientWidth || 800;
      const ph = parent?.clientHeight || 450;
      if (dragRef.current?.dragging) {
        const pRect = parent?.getBoundingClientRect();
        const pl = pRect?.left || 0;
        const pt = pRect?.top || 0;
        const nx = Math.max(0, Math.min(pw - size.w - 4, e.clientX - pl - dragRef.current.ox));
        const ny = Math.max(0, Math.min(ph - size.h - 4, e.clientY - pt - dragRef.current.oy));
        setPos({ x: nx, y: ny });
      }
      if (resizeRef.current?.resizing) {
        const dw = e.clientX - resizeRef.current.sx;
        const dh = e.clientY - resizeRef.current.sy;
        setSize({
          w: Math.max(140, Math.min(pw - 8, resizeRef.current.sw + dw)),
          h: Math.max(90, Math.min(ph - 8, resizeRef.current.sh + dh)),
        });
      }
    };
    const onUp = () => { dragRef.current = null; resizeRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [size.w, size.h]);

  const resolvedPos = pos ?? { x: 12 + index * 24, y: 12 + index * 24 };
  const name = trackRef.participant?.name || trackRef.participant?.identity?.slice(0, 8) || 'Camera';

  return (
    <div
      ref={boxRef}
      className="absolute z-30 rounded-xl overflow-hidden shadow-2xl border border-white/20 bg-black/80"
      style={{ left: resolvedPos.x, top: resolvedPos.y, width: size.w, height: size.h }}
    >
      <div
        className="absolute top-0 left-0 right-0 h-7 bg-black/45 text-white text-[11px] px-2 flex items-center justify-between cursor-move select-none z-10"
        onMouseDown={(e) => {
          const parent = boxRef.current?.offsetParent as HTMLElement | null;
          const pRect = parent?.getBoundingClientRect();
          if (!pRect) return;
          dragRef.current = { dragging: true, ox: e.clientX - pRect.left - resolvedPos.x, oy: e.clientY - pRect.top - resolvedPos.y };
        }}
      >
        <span className="truncate">{name}{trackRef.participant?.isLocal ? ' (You)' : ''}</span>
      </div>
      <div className="w-full h-full bg-black">
        <VideoTrack trackRef={trackRef} className="w-full h-full object-cover" />
      </div>
      <div
        className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize z-20 bg-white/20"
        onMouseDown={(e) => {
          e.preventDefault(); e.stopPropagation();
          resizeRef.current = { resizing: true, sx: e.clientX, sy: e.clientY, sw: size.w, sh: size.h };
        }}
        title="Resize"
      />
    </div>
  );
}

function RoomCameraOverlayInner() {
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: true });
  const cameraTracks = useMemo(() => tracks.filter((t): t is TrackReference => !!t.publication?.track), [tracks]);
  if (cameraTracks.length === 0) return null;
  return (
    <>
      {cameraTracks.map((t, i) => (
        <SingleCameraOverlay key={`${t.participant.identity}-${t.source}`} trackRef={t} index={i} />
      ))}
    </>
  );
}

export function RoomCameraOverlay() {
  const voice = useRoomVoice();
  if (!voice?.joined) return null;
  return <RoomCameraOverlayInner />;
}
