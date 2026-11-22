import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, BusinessLogicError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { RoomMemberRole } from "@/app/generated/prisma/client";
import { publishToRoom } from "@/src/lib/ably/server";
import { getRoomAccess } from "@/src/lib/rooms/access";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);

    // Check if room exists
    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, isLocked: true, creatorId: true, isPaid: true, priceAmount: true, currency: true },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    }

    const banned = await prismaClient.roomBan.findUnique({
      where: { roomId_userId: { roomId, userId: user.id } },
      select: { id: true },
    });
    if (banned) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "You are banned from this room");
    }

    // Check if user is already a member
    const existingMember = await prismaClient.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: user.id,
        },
      },
    });

    if (existingMember) {
      throw new BusinessLogicError(ErrorCode.ALREADY_MEMBER);
    }

    const access = await getRoomAccess(user.id, room as any);
    if (!access.hasAccess) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "Payment required to join this room", { requiresPurchase: true, priceAmount: room.priceAmount, currency: room.currency });
    }

    if (room.isLocked && room.creatorId !== user.id) {
      throw new AuthorizationError(ErrorCode.FORBIDDEN, "Room is locked");
    }

    // Add user as member
    await prismaClient.roomMember.create({
      data: {
        roomId,
        userId: user.id,
        role: RoomMemberRole.MEMBER,
      },
    });

    await publishToRoom(roomId, "room:members", { action: "join", userId: user.id });

    return successResponse({ message: "Successfully joined room" });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/join");
  }
}

