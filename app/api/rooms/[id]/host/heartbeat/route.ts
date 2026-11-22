import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomCreator(user.id, roomId);

    const now = new Date();
    await prismaClient.room.update({
      where: { id: roomId },
      data: {
        lastHostSeenAt: now,
      },
    });

    return successResponse({ ok: true, lastHostSeenAt: now.toISOString() });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/host/heartbeat");
  }
}
