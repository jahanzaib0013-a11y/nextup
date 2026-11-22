import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, userId: targetUserId } = await validateParams(params, ["id", "userId"]);
    const room = await requireRoomCreator(user.id, roomId);
    if (targetUserId === room.creatorId) {
      throw new AuthorizationError(ErrorCode.INVALID_OPERATION, "Cannot ban the room creator");
    }

    await prismaClient.roomBan.upsert({
      where: { roomId_userId: { roomId, userId: targetUserId } },
      create: { roomId, userId: targetUserId },
      update: {},
    });
    await prismaClient.roomMember.deleteMany({ where: { roomId, userId: targetUserId } });
    await publishToRoom(roomId, "member:ban", { userId: targetUserId });
    await publishToRoom(roomId, "room:members", { action: "ban", userId: targetUserId });

    const remainingCount = await prismaClient.roomMember.count({ where: { roomId } });
    if (remainingCount === 0) {
      await prismaClient.room.update({
        where: { id: roomId },
        data: { currentStreamId: null, playbackTime: 0, isPlaying: false },
      });
      await publishToRoom(roomId, "playback:update", { playbackTime: 0, isPlaying: false, timestamp: Date.now(), serverTimestamp: Date.now() });
      await publishToRoom(roomId, "stream:change", { streamId: null });
    }
    return successResponse({ message: "User banned" });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/bans/[userId]");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, userId: targetUserId } = await validateParams(params, ["id", "userId"]);
    await requireRoomCreator(user.id, roomId);
    await prismaClient.roomBan.deleteMany({ where: { roomId, userId: targetUserId } });
    return successResponse({ message: "User unbanned" });
  } catch (error) {
    return handleApiError(error, "DELETE /api/rooms/[id]/bans/[userId]");
  }
}
