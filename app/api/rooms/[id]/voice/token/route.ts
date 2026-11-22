import { NextRequest } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomMembership(user.id, roomId);

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const wsUrl = process.env.LIVEKIT_URL;
    if (!apiKey || !apiSecret || !wsUrl) {
      throw new Error("LiveKit is not configured on the server");
    }

    const roomName = `nextup-room-${roomId}`;
    const at = new AccessToken(apiKey, apiSecret, {
      identity: user.id,
      name: user.email?.split("@")[0] || user.id.slice(0, 8),
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();
    return successResponse({ token, url: wsUrl, roomName });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/voice/token");
  }
}
