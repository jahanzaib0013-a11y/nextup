import { createHttpClient } from "@ably/pubsub-server";

let client: ReturnType<typeof createHttpClient> | null = null;

function getClient() {
  if (!client) {
    const apiKey = process.env.ABLY_API_KEY;
    if (!apiKey) {
      throw new Error("ABLY_API_KEY is not configured on the server");
    }
    client = createHttpClient({ key: apiKey });
  }
  return client;
}

/**
 * Publishes a realtime event to a room's channel from the server. Clients
 * only ever get a subscribe-scoped token (see /api/rooms/[id]/ably-token),
 * so this is the only path that can broadcast to a room - a client can't
 * forge playback/skip/reaction events by calling the Ably SDK directly.
 *
 * Best-effort: a publish failure doesn't fail the request that triggered
 * it, since the underlying DB state is already the source of truth.
 */
export async function publishToRoom(roomId: string, eventName: string, data: unknown): Promise<void> {
  try {
    const ably = getClient();
    await ably.channels.get(`room:${roomId}`).publish(eventName, data);
  } catch (error) {
    console.error(`Failed to publish "${eventName}" to room ${roomId}:`, error);
  }
}
