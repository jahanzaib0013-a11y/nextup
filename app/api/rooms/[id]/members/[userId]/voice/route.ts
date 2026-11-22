import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, userId: targetUserId } = await validateParams(params, ["id", "userId"]);
    const room = await requireRoomCreator(user.id, roomId);
    if (targetUserId === room.creatorId) {
      throw new AuthorizationError(ErrorCode.INVALID_OPERATION, "Room creator already has voice permission");
    }

    const member = await prismaClient.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId: targetUserId } },
    });
    if (!member) throw new NotFoundError(ErrorCode.NOT_FOUND, "Member not found in room");

    const updated = await (prismaClient.roomMember as any).update({
      where: { roomId_userId: { roomId, userId: targetUserId } },
      data: { isVoiceAllowed: !(member as any).isVoiceAllowed },
      select: { userId: true, isVoiceAllowed: true },
    });

    await publishToRoom(roomId, "member:voice", updated);
    return successResponse(updated);
  } catch (error) {
    return handleApiError(error, "PUT /api/rooms/[id]/members/[userId]/voice");
  }
}
