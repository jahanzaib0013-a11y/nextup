import { calculateSkipThreshold, selectNextStream } from '../skipVote.utils';

describe('calculateSkipThreshold', () => {
  it('requires more than half of members', () => {
    expect(calculateSkipThreshold(4)).toBe(3);
    expect(calculateSkipThreshold(5)).toBe(3);
    expect(calculateSkipThreshold(2)).toBe(2);
    expect(calculateSkipThreshold(1)).toBe(1);
  });

  it('does not trigger a skip just below threshold', () => {
    const threshold = calculateSkipThreshold(4);
    const voteCount = 2;
    expect(voteCount >= threshold).toBe(false);
  });

  it('triggers a skip once votes reach threshold', () => {
    const threshold = calculateSkipThreshold(4);
    const voteCount = 3;
    expect(voteCount >= threshold).toBe(true);
  });
});

describe('selectNextStream', () => {
  it('picks the most-upvoted stream that is not the current one', () => {
    const streams = [
      { streamId: 'current', upvoteCount: 10 },
      { streamId: 'low', upvoteCount: 1 },
      { streamId: 'high', upvoteCount: 5 },
    ];
    expect(selectNextStream(streams, 'current')?.streamId).toBe('high');
  });

  it('falls back to the first stream in order when all tie at zero upvotes', () => {
    const streams = [
      { streamId: 'current', upvoteCount: 0 },
      { streamId: 'first', upvoteCount: 0 },
      { streamId: 'second', upvoteCount: 0 },
    ];
    expect(selectNextStream(streams, 'current')?.streamId).toBe('first');
  });

  it('returns null when the current stream is the only one in the room', () => {
    const streams = [{ streamId: 'current', upvoteCount: 0 }];
    expect(selectNextStream(streams, 'current')).toBeNull();
  });
});
