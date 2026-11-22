/**
 * Number of skip votes needed to skip the current stream: more than half
 * the room (e.g. 5 members -> 3 votes, 2 members -> 2 votes).
 */
export function calculateSkipThreshold(memberCount: number): number {
  return Math.floor(memberCount / 2) + 1;
}

/**
 * Picks the stream to play next once a skip passes: the most-upvoted
 * stream in the room that isn't the one being skipped. Ties keep the
 * earliest stream in `streams` order (Array.sort is stable).
 */
export function selectNextStream<T extends { streamId: string; upvoteCount: number }>(
  streams: T[],
  currentStreamId: string
): T | null {
  const sorted = [...streams].sort((a, b) => b.upvoteCount - a.upvoteCount);
  return sorted.find((s) => s.streamId !== currentStreamId) ?? null;
}
