import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { NotFoundError, AuthorizationError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, creatorId: true, currentStreamId: true },
    });

    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    if (room.creatorId !== user.id) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "Only the host can stop stream on close");
    }

    if (!room.currentStreamId) {
      return successResponse({ stopped: false, reason: "no-current-stream" });
    }

    await prismaClient.room.update({
      where: { id: roomId },
      data: {
        currentStreamId: null,
        playbackTime: 0,
        isPlaying: false,
      },
    });

    await publishToRoom(roomId, "playback:update", {
      playbackTime: 0,
      isPlaying: false,
      timestamp: Date.now(),
      serverTimestamp: Date.now(),
    });
    await publishToRoom(roomId, "stream:change", { streamId: null });

    return successResponse({ stopped: true });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/host/stop-on-close");
  }
}
