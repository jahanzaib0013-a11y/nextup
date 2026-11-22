import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { RoomLockSchema } from "@/src/validation/rooms";
import { publishToRoom } from "@/src/lib/ably/server";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomCreator(user.id, roomId);
    const { isLocked } = await validateRequest(req, RoomLockSchema);

    await prismaClient.room.update({ where: { id: roomId }, data: { isLocked } });
    await publishToRoom(roomId, "room:lock", { isLocked });
    return successResponse({ isLocked });
  } catch (error) {
    return handleApiError(error, "PUT /api/rooms/[id]/lock");
  }
}
