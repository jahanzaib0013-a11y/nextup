import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; messageId: string }> | { id: string; messageId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, messageId } = await validateParams(params, ["id", "messageId"]);
    await requireRoomMembership(user.id, roomId);

    const room = await prismaClient.room.findUnique({ where: { id: roomId }, select: { creatorId: true } });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);

    const msg = await prismaClient.roomMessage.findUnique({ where: { id: messageId } });
    if (!msg || msg.roomId !== roomId) throw new NotFoundError(ErrorCode.NOT_FOUND, "Message not found");

    if (msg.userId !== user.id && room.creatorId !== user.id) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN);
    }

    await prismaClient.roomMessage.delete({ where: { id: messageId } });
    await publishToRoom(roomId, "chat:delete", { messageId });
    return successResponse({ message: "Message deleted" });
  } catch (error) {
    return handleApiError(error, "DELETE /api/rooms/[id]/messages/[messageId]");
  }
}
