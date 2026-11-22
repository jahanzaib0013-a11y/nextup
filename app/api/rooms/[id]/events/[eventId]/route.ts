import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { RoomEventSchema } from "@/src/validation/rooms";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; eventId: string }> | { id: string; eventId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, eventId } = await validateParams(params, ["id", "eventId"]);
    await requireRoomCreator(user.id, roomId);

    const event = await prismaClient.roomEvent.findFirst({ where: { id: eventId, roomId }, select: { id: true } });
    if (!event) throw new NotFoundError(ErrorCode.NOT_FOUND, "Event not found");

    await prismaClient.roomEvent.delete({ where: { id: eventId } });
    return successResponse({ deleted: true });
  } catch (error) {
    return handleApiError(error, "DELETE /api/rooms/[id]/events/[eventId]");
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; eventId: string }> | { id: string; eventId: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId, eventId } = await validateParams(params, ["id", "eventId"]);
    await requireRoomCreator(user.id, roomId);

    const existing = await prismaClient.roomEvent.findFirst({ where: { id: eventId, roomId }, select: { id: true } });
    if (!existing) throw new NotFoundError(ErrorCode.NOT_FOUND, "Event not found");

    const body = await validateRequest(req, RoomEventSchema.partial());
    const data: any = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.description !== undefined) data.description = body.description;
    if (body.scheduledAt !== undefined) {
      const scheduledAt = new Date(body.scheduledAt);
      if (Number.isNaN(scheduledAt.getTime())) throw new Error("Invalid scheduledAt");
      data.scheduledAt = scheduledAt;
    }
    if (body.videoUrl !== undefined) data.videoUrl = body.videoUrl || null;
    if (body.videoTitle !== undefined) data.videoTitle = body.videoTitle || null;
    if (body.videoExtractedId !== undefined) data.videoExtractedId = body.videoExtractedId || null;
    if (body.videoThumbnail !== undefined) data.videoThumbnail = body.videoThumbnail || null;

    const event = await prismaClient.roomEvent.update({
      where: { id: eventId },
      data,
      include: { createdBy: { select: { id: true, email: true, image: true } } },
    });
    return successResponse({ event });
  } catch (error) {
    return handleApiError(error, "PATCH /api/rooms/[id]/events/[eventId]");
  }
}
