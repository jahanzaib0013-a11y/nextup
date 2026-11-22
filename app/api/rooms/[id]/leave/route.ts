import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";
import { RoomMemberRole } from "@/app/generated/prisma/client";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);

    // Check if user is a member
    const member = await prismaClient.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: user.id,
        },
      },
    });

    if (!member) {
      throw new AuthorizationError(ErrorCode.NOT_ROOM_MEMBER);
    }

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          orderBy: { joinedAt: "asc" },
          select: { userId: true, joinedAt: true },
        },
      },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    }

    const isCreator = room.creatorId === user.id;

    if (isCreator) {
      // Host/creator leaving: transfer host to another member (Rave-like), or delete room if alone
      const nextHost = room.members.find((m) => m.userId !== user.id);

      if (!nextHost) {
        // No other members: remove creator membership and delete the room
        await prismaClient.$transaction(async (tx) => {
          await tx.roomMember.delete({
            where: { roomId_userId: { roomId, userId: user.id } },
          });
          await tx.room.delete({ where: { id: roomId } });
        });

        await publishToRoom(roomId, "room:members", { action: "left", userId: user.id });
        return successResponse({ message: "Room closed", roomDeleted: true });
      }

      await prismaClient.$transaction(async (tx) => {
        await tx.room.update({
          where: { id: roomId },
          data: { creatorId: nextHost.userId },
        });

        // Ensure only the new host has CREATOR role
        await tx.roomMember.updateMany({
          where: { roomId, role: RoomMemberRole.CREATOR },
          data: { role: RoomMemberRole.MEMBER },
        });
        await tx.roomMember.update({
          where: { roomId_userId: { roomId, userId: nextHost.userId } },
          data: { role: RoomMemberRole.CREATOR },
        });

        // Remove leaving host from members
        await tx.roomMember.delete({
          where: { roomId_userId: { roomId, userId: user.id } },
        });
      });

      await publishToRoom(roomId, "room:members", { action: "left", userId: user.id, newHostId: nextHost.userId });
      return successResponse({ message: "Left room and transferred host", newHostId: nextHost.userId });
    }

    // Regular member leaving
    await prismaClient.roomMember.delete({
      where: {
        roomId_userId: {
          roomId,
          userId: user.id,
        },
      },
    });

    const remainingCount = await prismaClient.roomMember.count({ where: { roomId } });
    if (remainingCount === 0) {
      await prismaClient.room.update({
        where: { id: roomId },
        data: { currentStreamId: null, playbackTime: 0, isPlaying: false },
      });
      await publishToRoom(roomId, "playback:update", { playbackTime: 0, isPlaying: false, timestamp: Date.now(), serverTimestamp: Date.now() });
      await publishToRoom(roomId, "stream:change", { streamId: null });
    }

    await publishToRoom(roomId, "room:members", { action: "left", userId: user.id });
    return successResponse({ message: "Successfully left room" });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/leave");
  }
}

