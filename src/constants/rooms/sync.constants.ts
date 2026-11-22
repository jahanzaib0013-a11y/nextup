/**
 * Video Synchronization Constants
 *
 * Defines thresholds and intervals for multi-user video synchronization.
 * Tuned against real production watch-party systems (Syncplay, howardchung/
 * watchparty) and the IDMS human-perceptibility literature — see
 * docs/SYNC_RESEARCH.md for sources and the full derivation.
 */

/**
 * Synchronization drift thresholds (in seconds)
 */
export const SYNC_THRESHOLDS = {
  /**
   * Hard sync threshold: once drift sustains above this for
   * HARD_SYNC_DEBOUNCE_CHECKS consecutive checks, seek immediately.
   * 2.5s sits between watchparty's near-zero tolerance and Syncplay's 4-5s.
   */
  HARD_SYNC: 2.5,

  /**
   * Soft-correction entry threshold (hysteresis "ON"): start playback-rate
   * nudging once drift exceeds this. Raised from an earlier 0.1-0.15s, which
   * was 10-15x more sensitive than Syncplay (1.3-1.5s) or watchparty (0.5s)
   * and below the ~400-750ms floor where humans start noticing desync (IDMS
   * literature) - correcting below that bought no perceptible benefit and
   * only risked oscillation.
   */
  SOFT_SYNC_ENTER: 0.4,

  /**
   * Hysteresis "OFF" / dead-zone threshold: once nudging, only stop once
   * drift falls back below this (not just below SOFT_SYNC_ENTER again).
   * Also the general "no correction needed" floor. 0.05s is ultra-tight
   * (1-2 frames), matching Syncplay's own exit threshold (~0.1s) or tighter.
   */
  ACCEPTABLE: 0.05,

  /**
   * Consecutive over-HARD_SYNC checks required before actually seeking, so
   * one noisy latency sample can't trigger a jarring seek by itself
   * (mirrors Syncplay's `behindFirstDetected` sustained-duration debounce).
   * Bypassed entirely when a correction is forced (reconnect, visibility
   * change, post-buffering recovery) since those are known-stale reads.
   */
  HARD_SYNC_DEBOUNCE_CHECKS: 2,
} as const;

/**
 * Sync broadcast intervals (in milliseconds)
 */
export const SYNC_INTERVALS = {
  /**
   * How often the creator broadcasts playback state to members
   */
  CREATOR_BROADCAST: 2000,
} as const;

/**
 * Playback-rate correction: continuous formula (Syncplay/watchparty-style)
 * rather than fixed tiers, so correction aggressiveness scales smoothly with
 * drift instead of jumping at tier boundaries.
 */
export const PLAYBACK_RATE = {
  NORMAL: 1.0,

  /**
   * rate = 1 + sign(drift) * sqrt(|drift|) * RATE_SLOPE, clamped to [MIN, MAX].
   * Slope chosen so drift near HARD_SYNC approaches MAX; drift at
   * SOFT_SYNC_ENTER yields a barely-perceptible ~1.06x.
   */
  RATE_SLOPE: 0.095,

  /**
   * Cap chosen near watchparty's 1.1x hard cap, with a little headroom.
   * The slow-down side is implicitly 2 - MAX (symmetric around 1.0x).
   */
  MAX: 1.15,
} as const;

/**
 * Anti-thrashing windows (in milliseconds). See docs/SYNC_RESEARCH.md §5.
 */
export const CORRECTION_GUARDS = {
  /**
   * Suppress re-evaluating drift for this long after a seek or rate
   * correction fires, so the correction's own transient side effects (a
   * seek briefly misreporting position, a rate change not yet reflected in
   * getCurrentTime()) don't trigger an immediate, possibly opposite, second
   * correction.
   */
  CORRECTION_COOLDOWN_MS: 1500,

  /**
   * Ignore an inbound play/pause broadcast that contradicts the local
   * player's state if the local state changed more recently than this, so a
   * slightly-stale broadcast doesn't fight a play/pause the viewer (or our
   * own correction) just made.
   */
  OWN_STATE_HOLD_MS: 1500,

  /**
   * If the local player was BUFFERING for at least this long before
   * recovering, force the next correction through even if hysteresis/dead
   * zone would otherwise hold off - a long stall means real drift has very
   * likely accumulated while corrections were rightly suppressed.
   */
  BUFFERING_FORCE_THRESHOLD_MS: 3000,
} as const;

/**
 * Exponential-moving-average smoothing factor for the one-way latency
 * estimate derived from each Ably message's server timestamp. NextUp's
 * member side has no round-trip available to do true NTP/Cristian offset
 * correction (Ably only pushes server -> client here), so this just damps
 * jitter in the one-way-delay proxy it does have. A lower alpha (vs. a
 * round-trip EWMA) reflects that this is a noisier, less-grounded signal.
 */
export const LATENCY_SMOOTHING_ALPHA = 0.2;
