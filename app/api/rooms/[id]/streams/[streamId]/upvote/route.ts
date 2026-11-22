import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { BusinessLogicError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; streamId: string }> | { id: string; streamId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, streamId } = await validateParams(params, ["id", "streamId"]);
    await requireRoomMembership(user.id, roomId);

    const roomStream = await prismaClient.roomStream.findUnique({
      where: {
        roomId_streamId: {
          roomId,
          streamId,
        },
      },
    });

    if (!roomStream) {
      throw new NotFoundError(ErrorCode.STREAM_NOT_FOUND, "Stream not found in room");
    }

    const existingUpvote = await prismaClient.roomStreamUpvote.findUnique({
      where: {
        roomStreamId_userId: {
          roomStreamId: roomStream.id,
          userId: user.id,
        },
      },
    });

    if (existingUpvote) {
      throw new BusinessLogicError(ErrorCode.ALREADY_EXISTS, "Already upvoted");
    }

    const roomStreamIds = await prismaClient.roomStream.findMany({
      where: { roomId },
      select: { id: true },
    });

    const [, upvote] = await prismaClient.$transaction([
      prismaClient.roomStreamUpvote.deleteMany({
        where: {
          userId: user.id,
          roomStreamId: { in: roomStreamIds.map((rs) => rs.id) },
        },
      }),
      prismaClient.roomStreamUpvote.create({
        data: {
          roomStreamId: roomStream.id,
          userId: user.id,
        },
      }),
    ]);

    await publishToRoom(roomId, "room:members", { action: "queue", streamId });

    return successResponse(upvote, 201);
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/streams/[streamId]/upvote");
  }
}
