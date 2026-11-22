import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; streamId: string }> | { id: string; streamId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, streamId } = await validateParams(params, ["id", "streamId"]);

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: {
        creatorId: true,
        currentStream: { select: { customThumbnail: true } },
      },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND, "Room not found");
    }

    if (room.creatorId !== user.id) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "Only the host can control playback");
    }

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

    const carryThumbnail = (room as any)?.currentStream?.customThumbnail;
    const targetHasThumbnail = (roomStream as any).customThumbnail;
    if (carryThumbnail && !targetHasThumbnail) {
      await prismaClient.roomStream.update({
        where: { id: roomStream.id },
        data: { customThumbnail: carryThumbnail },
      });
    }

    const updatedRoom = await prismaClient.room.update({
      where: { id: roomId },
      data: { currentStreamId: roomStream.id, playbackTime: 0, isPlaying: true, lastHostSeenAt: new Date() },
      include: {
        currentStream: {
          include: {
            stream: {
              select: {
                id: true,
                title: true,
                url: true,
                extractedId: true,
                bigImg: true,
                smallImg: true,
              },
            },
          },
        },
      },
    });

    await publishToRoom(roomId, "stream:change", { streamId });

    return successResponse(updatedRoom);
  } catch (error) {
    return handleApiError(error, "PUT /api/rooms/[id]/streams/[streamId]/play");
  }
}
