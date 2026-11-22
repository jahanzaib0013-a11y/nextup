import { NextRequest } from "next/server";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { ReactionSchema } from "@/src/validation/rooms";
import { publishToRoom } from "@/src/lib/ably/server";
import { rateLimit, RateLimitConfig } from "@/src/lib/api/rateLimit";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomMembership(user.id, roomId);

    const rateLimitResponse = rateLimit(req, { ...RateLimitConfig.UPVOTE, identifier: `reaction:${user.id}` });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const { emoji } = await validateRequest(req, ReactionSchema);

    await publishToRoom(roomId, "reaction", { emoji, userId: user.id });

    return successResponse({ message: "Reaction sent" });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/reaction");
  }
}
