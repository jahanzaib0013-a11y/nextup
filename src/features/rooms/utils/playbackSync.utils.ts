import { PlayerState } from "@/src/types/youtube";
import { SYNC_THRESHOLDS, PLAYBACK_RATE, CORRECTION_GUARDS } from "@/src/constants/rooms";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Carried between calls by the caller (e.g. in a ref) so the decision
 * function stays pure - it reads and returns this instead of closing over
 * mutable state itself.
 */
export interface DriftSyncState {
  /** Hysteresis "on": true once a soft correction has started, until drift falls back below ACCEPTABLE. */
  inCorrection: boolean;
  /** Consecutive checks seeing drift beyond HARD_SYNC, for the hard-seek debounce. */
  hardSyncStreak: number;
  /** Date.now() a seek or rate correction last fired, for the cooldown window. */
  lastCorrectionAt: number | null;
}

export const INITIAL_DRIFT_SYNC_STATE: DriftSyncState = {
  inCorrection: false,
  hardSyncStreak: 0,
  lastCorrectionAt: null,
};

export interface DriftCorrectionInput {
  /** Local player's reported position, in seconds. */
  actualTime: number;
  /** Local player's current state. */
  playerState: PlayerState;
  /** Where the player should be, in seconds (already latency-adjusted). */
  targetTime: number;
  now: number;
  state: DriftSyncState;
  /**
   * Bypass the dead zone, hysteresis and hard-seek debounce and correct
   * immediately. Use this for reconnects, visibility changes and
   * post-buffering recovery - all known-stale reads, not routine jitter.
   */
  forceImmediate?: boolean;
  /**
   * Overrides for SYNC_THRESHOLDS.SOFT_SYNC_ENTER / PLAYBACK_RATE.MAX,
   * widened/lowered when the connection is jittery (see
   * getJitterAdjustedThresholds) so correction doesn't chase noisy
   * measurements. Defaults to the constants when omitted.
   */
  softSyncEnter?: number;
  maxRate?: number;
}

export type DriftCorrection =
  | { type: "none" }
  | { type: "seek"; time: number }
  | { type: "rate"; rate: number };

export interface DriftCorrectionResult {
  correction: DriftCorrection;
  nextState: DriftSyncState;
}

/**
 * Decides what (if anything) to do about drift between a local player and
 * the room's authoritative playback position. Pure: no player/network
 * access, just data in, decision + next state out. See
 * docs/SYNC_RESEARCH.md for the production systems and research this is
 * modeled on.
 */
export function decideDriftCorrection({
  actualTime,
  playerState,
  targetTime,
  now,
  state,
  forceImmediate = false,
  softSyncEnter = SYNC_THRESHOLDS.SOFT_SYNC_ENTER,
  maxRate = PLAYBACK_RATE.MAX,
}: DriftCorrectionInput): DriftCorrectionResult {
  // Mid-stall: currentTime/rate changes aren't meaningful right now, and
  // this isn't a real observation of drift - don't let it feed the hard-sync
  // debounce streak either.
  if (playerState === PlayerState.BUFFERING && !forceImmediate) {
    return { correction: { type: "none" }, nextState: state };
  }

  const inCooldown =
    !forceImmediate &&
    state.lastCorrectionAt !== null &&
    now - state.lastCorrectionAt < CORRECTION_GUARDS.CORRECTION_COOLDOWN_MS;
  if (inCooldown) {
    return { correction: { type: "none" }, nextState: state };
  }

  const drift = actualTime - targetTime;
  const absDrift = Math.abs(drift);
  const isBehind = drift < 0;

  const overHardSync = absDrift > SYNC_THRESHOLDS.HARD_SYNC;
  const hardSyncStreak = overHardSync ? state.hardSyncStreak + 1 : 0;

  if (overHardSync && (forceImmediate || hardSyncStreak >= SYNC_THRESHOLDS.HARD_SYNC_DEBOUNCE_CHECKS)) {
    return {
      correction: { type: "seek", time: targetTime },
      nextState: { inCorrection: false, hardSyncStreak: 0, lastCorrectionAt: now },
    };
  }

  // Hysteresis: once nudging has started, keep going until drift falls all
  // the way to the dead zone, not merely back under the entry threshold -
  // otherwise drift oscillating around the entry point flips correction on
  // and off every check.
  const shouldCorrect = forceImmediate
    ? absDrift > SYNC_THRESHOLDS.ACCEPTABLE
    : state.inCorrection
      ? absDrift > SYNC_THRESHOLDS.ACCEPTABLE
      : absDrift > softSyncEnter;

  if (!shouldCorrect) {
    return { correction: { type: "none" }, nextState: { ...state, hardSyncStreak, inCorrection: false } };
  }

  if (playerState !== PlayerState.PLAYING) {
    // Paused/cued/ended: rate changes don't apply here; only seek if the gap
    // is clearly significant rather than fighting every minor pause-drift.
    if (absDrift > softSyncEnter) {
      return {
        correction: { type: "seek", time: targetTime },
        nextState: { inCorrection: false, hardSyncStreak: 0, lastCorrectionAt: now },
      };
    }
    return { correction: { type: "none" }, nextState: { ...state, hardSyncStreak, inCorrection: false } };
  }

  // Playing: continuous rate nudge (Syncplay/watchparty-style), clamped.
  const magnitude = clamp(
    PLAYBACK_RATE.RATE_SLOPE * Math.sqrt(Math.min(absDrift, SYNC_THRESHOLDS.HARD_SYNC)),
    0,
    maxRate - 1
  );
  const rate = clamp(1 + (isBehind ? 1 : -1) * magnitude, 2 - maxRate, maxRate);

  return {
    correction: { type: "rate", rate },
    nextState: { inCorrection: true, hardSyncStreak, lastCorrectionAt: now },
  };
}

export interface PlayStateCorrectionInput {
  playerState: PlayerState;
  targetIsPlaying: boolean;
  now: number;
  /** Date.now() the local player's play/pause state last changed (by the viewer or by our own correction), or null. */
  lastLocalStateChangeAt: number | null;
}

export type PlayStateCorrection = { type: "none" } | { type: "play" } | { type: "pause" };

/**
 * Decides whether to force the local player to play/pause to match the
 * room's authoritative state. Guards against fighting a play/pause the
 * viewer (or our own code) just made, in case a slightly-stale broadcast
 * arrives right after.
 */
export function decidePlayStateCorrection({
  playerState,
  targetIsPlaying,
  now,
  lastLocalStateChangeAt,
}: PlayStateCorrectionInput): PlayStateCorrection {
  const recentLocalChange =
    lastLocalStateChangeAt !== null && now - lastLocalStateChangeAt < CORRECTION_GUARDS.OWN_STATE_HOLD_MS;
  if (recentLocalChange) {
    return { type: "none" };
  }

  if (targetIsPlaying && playerState !== PlayerState.PLAYING && playerState !== PlayerState.BUFFERING) {
    return { type: "play" };
  }
  if (!targetIsPlaying && playerState === PlayerState.PLAYING) {
    return { type: "pause" };
  }
  return { type: "none" };
}

/**
 * One exponential-moving-average step for the one-way latency estimate
 * (`now - serverTimestamp`) derived from each inbound message. Smooths a
 * single noisy sample's effect on `targetTime` without needing a full
 * round-trip clock-offset protocol, which NextUp's push-only Ably channel
 * can't support on the member side. See docs/SYNC_RESEARCH.md §1/§6.
 */
export function smoothLatency(previous: number | null, sample: number, alpha: number): number {
  if (previous === null) {
    return sample;
  }
  return alpha * sample + (1 - alpha) * previous;
}

/**
 * Cheap jitter proxy over a short rolling window of one-way-latency
 * samples: the range (max - min), in milliseconds. A handful of samples
 * (3-5) is enough to tell "stable" from "bouncing around" without needing
 * full variance.
 */
export function computeJitter(recentLatencySamplesMs: number[]): number {
  if (recentLatencySamplesMs.length < 2) {
    return 0;
  }
  return Math.max(...recentLatencySamplesMs) - Math.min(...recentLatencySamplesMs);
}

export interface JitterAdjustedThresholds {
  softSyncEnter: number;
  maxRate: number;
}

/**
 * Widens the dead zone and lowers the max correction rate when the
 * connection is jittery, so correction reacts to real drift rather than
 * chasing a noisy latency estimate - a visible speed change every tick
 * because the measurement is bouncing around is worse than tolerating a
 * little more drift. See docs/SYNC_RESEARCH.md §6.
 */
export function getJitterAdjustedThresholds(jitterMs: number): JitterAdjustedThresholds {
  const jitterSeconds = Math.max(0, jitterMs) / 1000;
  return {
    softSyncEnter: SYNC_THRESHOLDS.SOFT_SYNC_ENTER + jitterSeconds * 0.5,
    maxRate: clamp(PLAYBACK_RATE.MAX - jitterSeconds * 0.1, 1.05, PLAYBACK_RATE.MAX),
  };
}

/**
 * Whether a just-ended buffering stall lasted long enough that the next
 * correction should bypass the usual dead zone/hysteresis/debounce - a long
 * stall means real drift has very likely accumulated while corrections were
 * rightly suppressed during it.
 */
export function shouldForceCorrectionAfterBuffering(bufferingStartedAt: number | null, now: number): boolean {
  if (bufferingStartedAt === null) {
    return false;
  }
  return now - bufferingStartedAt >= CORRECTION_GUARDS.BUFFERING_FORCE_THRESHOLD_MS;
}
