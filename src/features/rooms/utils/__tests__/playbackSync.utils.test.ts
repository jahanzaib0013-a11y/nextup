import { PlayerState } from '@/src/types/youtube';
import { SYNC_THRESHOLDS, PLAYBACK_RATE, CORRECTION_GUARDS } from '@/src/constants/rooms';
import {
  decideDriftCorrection,
  decidePlayStateCorrection,
  smoothLatency,
  computeJitter,
  getJitterAdjustedThresholds,
  shouldForceCorrectionAfterBuffering,
  INITIAL_DRIFT_SYNC_STATE,
  type DriftSyncState,
} from '../playbackSync.utils';

const NOW = 1_000_000;

describe('decideDriftCorrection', () => {
  it('does nothing when drift is within the dead zone', () => {
    const result = decideDriftCorrection({
      actualTime: 10.02,
      playerState: PlayerState.PLAYING,
      targetTime: 10,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction).toEqual({ type: 'none' });
  });

  it('does not start correcting below the entry threshold even if above the dead zone', () => {
    // 0.2s drift: above ACCEPTABLE (0.05) but below SOFT_SYNC_ENTER (0.4) -
    // should not nudge, matching production systems that don't react this low.
    const result = decideDriftCorrection({
      actualTime: 10.2,
      playerState: PlayerState.PLAYING,
      targetTime: 10,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction).toEqual({ type: 'none' });
  });

  it('applies a speed-up rate nudge when behind past the entry threshold while playing', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.5, // actual is behind target
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction.type).toBe('rate');
    if (result.correction.type === 'rate') {
      expect(result.correction.rate).toBeGreaterThan(1);
      expect(result.correction.rate).toBeLessThanOrEqual(1.15);
    }
    expect(result.nextState.inCorrection).toBe(true);
  });

  it('applies a slow-down rate nudge when ahead past the entry threshold while playing', () => {
    const result = decideDriftCorrection({
      actualTime: 10.5,
      playerState: PlayerState.PLAYING,
      targetTime: 10, // actual is ahead of target
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction.type).toBe('rate');
    if (result.correction.type === 'rate') {
      expect(result.correction.rate).toBeLessThan(1);
      expect(result.correction.rate).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('clamps the rate so very large (but sub-hard-sync) drift never exceeds the configured cap', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC - 0.01,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction.type).toBe('rate');
    if (result.correction.type === 'rate') {
      expect(result.correction.rate).toBeLessThanOrEqual(1.15);
    }
  });

  it('uses hysteresis: once correcting, keeps correcting until drift falls below the dead zone, not just below the entry threshold', () => {
    const midCorrectionState: DriftSyncState = { ...INITIAL_DRIFT_SYNC_STATE, inCorrection: true };
    // Drift of 0.2s is below SOFT_SYNC_ENTER (0.4) but above ACCEPTABLE (0.05) -
    // a fresh decision would ignore it, but mid-correction it should keep nudging.
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.2,
      now: NOW,
      state: midCorrectionState,
    });
    expect(result.correction.type).toBe('rate');
  });

  it('exits hysteresis once drift falls below the dead zone', () => {
    const midCorrectionState: DriftSyncState = { ...INITIAL_DRIFT_SYNC_STATE, inCorrection: true };
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.01,
      now: NOW,
      state: midCorrectionState,
    });
    expect(result.correction).toEqual({ type: 'none' });
    expect(result.nextState.inCorrection).toBe(false);
  });

  it('does not seek immediately on the first hard-sync-level drift observation (debounce)', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC + 1,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction.type).not.toBe('seek');
    expect(result.nextState.hardSyncStreak).toBe(1);
  });

  it('seeks once hard-sync-level drift has been observed for the configured number of consecutive checks', () => {
    let state = INITIAL_DRIFT_SYNC_STATE;
    const bigDrift = SYNC_THRESHOLDS.HARD_SYNC + 1;
    for (let i = 0; i < SYNC_THRESHOLDS.HARD_SYNC_DEBOUNCE_CHECKS - 1; i++) {
      const r = decideDriftCorrection({
        actualTime: 10,
        playerState: PlayerState.PLAYING,
        targetTime: 10 + bigDrift,
        now: NOW + i * 2000,
        state,
      });
      expect(r.correction.type).not.toBe('seek');
      state = r.nextState;
    }
    const final = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + bigDrift,
      now: NOW + SYNC_THRESHOLDS.HARD_SYNC_DEBOUNCE_CHECKS * 2000,
      state,
    });
    expect(final.correction).toEqual({ type: 'seek', time: 10 + bigDrift });
  });

  it('resets the hard-sync streak once drift drops back under the threshold', () => {
    const afterOneHit = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC + 1,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(afterOneHit.nextState.hardSyncStreak).toBe(1);

    const afterRecovery = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.01,
      now: NOW + CORRECTION_GUARDS.CORRECTION_COOLDOWN_MS + 1,
      state: afterOneHit.nextState,
    });
    expect(afterRecovery.nextState.hardSyncStreak).toBe(0);
  });

  it('never corrects while the player is buffering, regardless of drift size', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.BUFFERING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC + 5,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(result.correction).toEqual({ type: 'none' });
    expect(result.nextState).toBe(INITIAL_DRIFT_SYNC_STATE);
  });

  it('only seeks while paused if drift clearly exceeds the entry threshold', () => {
    const small = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PAUSED,
      targetTime: 10.2,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(small.correction).toEqual({ type: 'none' });

    const large = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PAUSED,
      targetTime: 10.5,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
    });
    expect(large.correction).toEqual({ type: 'seek', time: 10.5 });
  });

  it('suppresses any new correction within the cooldown window after one just fired', () => {
    const justCorrected: DriftSyncState = { ...INITIAL_DRIFT_SYNC_STATE, lastCorrectionAt: NOW };
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.5,
      now: NOW + CORRECTION_GUARDS.CORRECTION_COOLDOWN_MS - 1,
      state: justCorrected,
    });
    expect(result.correction).toEqual({ type: 'none' });
  });

  it('allows a new correction once the cooldown window has elapsed', () => {
    const justCorrected: DriftSyncState = { ...INITIAL_DRIFT_SYNC_STATE, lastCorrectionAt: NOW };
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.5,
      now: NOW + CORRECTION_GUARDS.CORRECTION_COOLDOWN_MS + 1,
      state: justCorrected,
    });
    expect(result.correction.type).toBe('rate');
  });

  it('forceImmediate bypasses buffering gate, cooldown, hysteresis entry threshold and hard-sync debounce', () => {
    const justCorrected: DriftSyncState = { ...INITIAL_DRIFT_SYNC_STATE, lastCorrectionAt: NOW };

    const bypassesCooldownAndEntry = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.2, // below SOFT_SYNC_ENTER, would normally be ignored
      now: NOW + 1,
      state: justCorrected,
      forceImmediate: true,
    });
    expect(bypassesCooldownAndEntry.correction.type).toBe('rate');

    const bypassesHardSyncDebounce = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC + 1,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
      forceImmediate: true,
    });
    expect(bypassesHardSyncDebounce.correction.type).toBe('seek');
  });
});

describe('decidePlayStateCorrection', () => {
  it('forces play when target is playing and local player is paused', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.PAUSED,
      targetIsPlaying: true,
      now: NOW,
      lastLocalStateChangeAt: null,
    });
    expect(result).toEqual({ type: 'play' });
  });

  it('forces pause when target is paused and local player is playing', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.PLAYING,
      targetIsPlaying: false,
      now: NOW,
      lastLocalStateChangeAt: null,
    });
    expect(result).toEqual({ type: 'pause' });
  });

  it('does not force play while buffering', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.BUFFERING,
      targetIsPlaying: true,
      now: NOW,
      lastLocalStateChangeAt: null,
    });
    expect(result).toEqual({ type: 'none' });
  });

  it('does nothing when already in the target state', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.PLAYING,
      targetIsPlaying: true,
      now: NOW,
      lastLocalStateChangeAt: null,
    });
    expect(result).toEqual({ type: 'none' });
  });

  it('ignores a contradicting broadcast if the local state changed very recently', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.PAUSED,
      targetIsPlaying: true,
      now: NOW,
      lastLocalStateChangeAt: NOW - (CORRECTION_GUARDS.OWN_STATE_HOLD_MS - 1),
    });
    expect(result).toEqual({ type: 'none' });
  });

  it('applies a contradicting broadcast once the local-state hold window has elapsed', () => {
    const result = decidePlayStateCorrection({
      playerState: PlayerState.PAUSED,
      targetIsPlaying: true,
      now: NOW,
      lastLocalStateChangeAt: NOW - (CORRECTION_GUARDS.OWN_STATE_HOLD_MS + 1),
    });
    expect(result).toEqual({ type: 'play' });
  });
});

describe('smoothLatency', () => {
  it('returns the sample as-is when there is no previous estimate', () => {
    expect(smoothLatency(null, 120, 0.2)).toBe(120);
  });

  it('blends toward the new sample by alpha', () => {
    const next = smoothLatency(100, 200, 0.2);
    expect(next).toBeCloseTo(100 * 0.8 + 200 * 0.2, 5);
  });

  it('converges toward a steady latency over repeated samples', () => {
    let estimate: number | null = null;
    for (let i = 0; i < 50; i++) {
      estimate = smoothLatency(estimate, 150, 0.2);
    }
    expect(estimate).toBeCloseTo(150, 0);
  });

  it('damps a single noisy outlier sample', () => {
    const steady = 100;
    let estimate: number | null = steady;
    estimate = smoothLatency(estimate, 1000, 0.2); // one huge spike
    expect(estimate).toBeLessThan(500);
    expect(estimate).toBeGreaterThan(steady);
  });
});

describe('shouldForceCorrectionAfterBuffering', () => {
  it('is false when never buffering', () => {
    expect(shouldForceCorrectionAfterBuffering(null, NOW)).toBe(false);
  });

  it('is false for a short stall', () => {
    expect(
      shouldForceCorrectionAfterBuffering(NOW - (CORRECTION_GUARDS.BUFFERING_FORCE_THRESHOLD_MS - 1), NOW)
    ).toBe(false);
  });

  it('is true once a stall has lasted at least the force threshold', () => {
    expect(
      shouldForceCorrectionAfterBuffering(NOW - CORRECTION_GUARDS.BUFFERING_FORCE_THRESHOLD_MS, NOW)
    ).toBe(true);
  });
});

describe('computeJitter', () => {
  it('is zero with fewer than two samples', () => {
    expect(computeJitter([])).toBe(0);
    expect(computeJitter([120])).toBe(0);
  });

  it('is zero when samples are identical', () => {
    expect(computeJitter([100, 100, 100])).toBe(0);
  });

  it('is the range between the smallest and largest sample', () => {
    expect(computeJitter([80, 150, 95, 200, 110])).toBe(120);
  });
});

describe('getJitterAdjustedThresholds', () => {
  it('returns the base thresholds when there is no jitter', () => {
    const result = getJitterAdjustedThresholds(0);
    expect(result.softSyncEnter).toBeCloseTo(SYNC_THRESHOLDS.SOFT_SYNC_ENTER, 5);
    expect(result.maxRate).toBeCloseTo(PLAYBACK_RATE.MAX, 5);
  });

  it('widens the dead zone and lowers the rate cap as jitter increases', () => {
    const calm = getJitterAdjustedThresholds(50);
    const noisy = getJitterAdjustedThresholds(1000);
    expect(noisy.softSyncEnter).toBeGreaterThan(calm.softSyncEnter);
    expect(noisy.maxRate).toBeLessThan(calm.maxRate);
  });

  it('never lowers the rate cap below a usable floor, however noisy the connection', () => {
    const result = getJitterAdjustedThresholds(100_000);
    expect(result.maxRate).toBeGreaterThanOrEqual(1.05);
  });
});

describe('decideDriftCorrection with jitter-adjusted overrides', () => {
  it('ignores drift that would normally trigger a nudge once the entry threshold is widened', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10.5, // would normally exceed the default SOFT_SYNC_ENTER (0.4)
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
      softSyncEnter: 0.6,
    });
    expect(result.correction).toEqual({ type: 'none' });
  });

  it('caps the rate at the overridden maxRate instead of the default', () => {
    const result = decideDriftCorrection({
      actualTime: 10,
      playerState: PlayerState.PLAYING,
      targetTime: 10 + SYNC_THRESHOLDS.HARD_SYNC - 0.01,
      now: NOW,
      state: INITIAL_DRIFT_SYNC_STATE,
      maxRate: 1.05,
    });
    expect(result.correction.type).toBe('rate');
    if (result.correction.type === 'rate') {
      expect(result.correction.rate).toBeLessThanOrEqual(1.05);
    }
  });
});
