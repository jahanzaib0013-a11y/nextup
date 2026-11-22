import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { ChatMessageSchema } from "@/src/validation/rooms";
import { publishToRoom } from "@/src/lib/ably/server";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomMembership(user.id, roomId);

    const messages = await prismaClient.roomMessage.findMany({
      where: { roomId },
      include: { user: { select: { id: true, email: true, image: true } } },
      orderBy: { createdAt: "asc" },
      take: 100,
    });

    return successResponse({ messages });
  } catch (error) {
    return handleApiError(error, "GET /api/rooms/[id]/messages");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    const member = await requireRoomMembership(user.id, roomId);
    const { content } = await validateRequest(req, ChatMessageSchema);

    if ((member as any).isMuted) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "You are muted in this room");
    }

    const message = await prismaClient.roomMessage.create({
      data: { roomId, userId: user.id, content },
      include: { user: { select: { id: true, email: true, image: true } } },
    });

    await publishToRoom(roomId, "chat:message", { message });
    return successResponse({ message });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/messages");
  }
}
