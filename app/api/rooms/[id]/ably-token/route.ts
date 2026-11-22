import { NextRequest } from "next/server";
import { createHttpClient } from "@ably/pubsub-server";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";

/**
 * Mints a short-lived Ably token scoped to a single room's channel, so a
 * visitor's browser never sees the account-wide Ably API key.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomMembership(user.id, roomId);

    const apiKey = process.env.ABLY_API_KEY;
    if (!apiKey) {
      throw new Error("ABLY_API_KEY is not configured on the server");
    }

    const ably = createHttpClient({ key: apiKey });
    const tokenRequest = await ably.auth.createTokenRequest({
      clientId: user.id,
      // Subscribe-only: clients never publish directly. Playback, skip and
      // reaction events are all relayed by the server (see src/lib/ably/server.ts)
      // after it validates the request, so a member can't forge a creator-only
      // event by calling the Ably SDK directly.
      capability: {
        [`room:${roomId}`]: ["subscribe", "presence"],
      },
    });

    return successResponse(tokenRequest);
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/ably-token");
  }
}
