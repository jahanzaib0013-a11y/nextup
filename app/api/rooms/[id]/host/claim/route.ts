import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError, BusinessLogicError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { publishToRoom } from "@/src/lib/ably/server";
import { RoomMemberRole } from "@/app/generated/prisma/client";

const HOST_INACTIVE_MS = 90_000;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomMembership(user.id, roomId);

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: {
        id: true,
        creatorId: true,
        lastHostSeenAt: true,
        lastSyncTime: true,
        updatedAt: true,
        members: {
          select: { userId: true },
        },
      },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND, "Room not found");
    }

    if (room.creatorId === user.id) {
      return successResponse({ transferred: false, reason: "already-host", newHostId: user.id });
    }

    // Ensure current host is still in the room (if they left explicitly, host should have transferred)
    const hostStillMember = room.members.some((m) => m.userId === room.creatorId);

    const lastSeen = room.lastHostSeenAt || room.lastSyncTime || null;
    // If we have never seen a host heartbeat/sync timestamp, avoid assuming the host is long-gone
    // while they are still a room member (e.g. newly created room, host just loaded, brief refresh).
    // Explicit host leave should have transferred/closed already; this remains a fallback for missing members.
    const inactiveForMs = lastSeen ? Date.now() - new Date(lastSeen).getTime() : 0;
    const isInactive = !!lastSeen && inactiveForMs >= HOST_INACTIVE_MS;

    if (hostStillMember && !isInactive) {
      throw new BusinessLogicError(ErrorCode.FORBIDDEN, "Current host is still active", 403);
    }

    // Transfer host role to requester (keep previous host as member if still present)
    await prismaClient.$transaction(async (tx) => {
      await tx.room.update({
        where: { id: roomId },
        data: {
          creatorId: user.id,
          lastHostSeenAt: new Date(),
        },
      });

      await tx.roomMember.updateMany({
        where: { roomId, role: RoomMemberRole.CREATOR },
        data: { role: RoomMemberRole.MEMBER },
      });

      await tx.roomMember.update({
        where: { roomId_userId: { roomId, userId: user.id } },
        data: { role: RoomMemberRole.CREATOR },
      });
    });

    await publishToRoom(roomId, "room:members", {
      action: "host-claimed",
      userId: user.id,
      newHostId: user.id,
    });

    return successResponse({ transferred: true, newHostId: user.id });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/host/claim");
  }
}
