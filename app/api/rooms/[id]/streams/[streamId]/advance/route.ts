import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { selectNextStream } from "@/src/features/rooms/utils/skipVote.utils";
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

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, currentStreamId: true },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND, "Room not found");
    }

    // Only advance if this stream is currently playing (idempotent for race/duplicate calls)
    if (room.currentStreamId !== roomStream.id) {
      return successResponse({ advanced: false, reason: "not-current" });
    }

    const allStreams = await prismaClient.roomStream.findMany({
      where: { roomId },
      include: {
        _count: {
          select: { upvotes: true },
        },
      },
    });

    const nextRoomStream = selectNextStream(
      allStreams.map((s) => ({ ...s, upvoteCount: s._count.upvotes })),
      streamId
    );

    let nextStreamId: string | null = null;
    let didAdvance = false;

    await prismaClient.$transaction(async (tx) => {
      if (nextRoomStream) {
        const carryThumbnail = (roomStream as any).customThumbnail;
        const nextHasThumbnail = (nextRoomStream as any).customThumbnail;
        if (carryThumbnail && !nextHasThumbnail) {
          await tx.roomStream.update({
            where: { id: nextRoomStream.id },
            data: { customThumbnail: carryThumbnail },
          });
        }

        const updated = await tx.room.updateMany({
          where: { id: roomId, currentStreamId: roomStream.id },
          data: {
            currentStreamId: nextRoomStream.id,
            playbackTime: 0,
            isPlaying: true,
          },
        });
        if (updated.count === 0) return;

        nextStreamId = nextRoomStream.streamId;
        didAdvance = true;

        await tx.skipVote.deleteMany({ where: { roomStreamId: nextRoomStream.id } });
      } else {
        const updated = await tx.room.updateMany({
          where: { id: roomId, currentStreamId: roomStream.id },
          data: {
            currentStreamId: null,
            playbackTime: 0,
            isPlaying: false,
          },
        });
        if (updated.count === 0) return;

        didAdvance = true;
      }

      await tx.skipVote.deleteMany({ where: { roomStreamId: roomStream.id } });
      await tx.roomStream.delete({
        where: {
          roomId_streamId: {
            roomId,
            streamId,
          },
        },
      });
    });

    if (!didAdvance) {
      return successResponse({ advanced: false, reason: "conflict" });
    }

    // Publish events
    if (nextStreamId) {
      await publishToRoom(roomId, "stream:change", { streamId: nextStreamId });
    }
    await publishToRoom(roomId, "room:members", { action: "queue", streamId });

    return successResponse({ advanced: true, nextStreamId });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/streams/[streamId]/advance");
  }
}
