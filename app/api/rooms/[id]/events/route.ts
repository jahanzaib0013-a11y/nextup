import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser, requireRoomCreator, requireRoomMembership } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { RoomEventSchema } from "@/src/validation/rooms";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const { id: roomId } = await validateParams(params, ["id"]);
    const now = new Date();
    const events = await prismaClient.roomEvent.findMany({
      where: { roomId, scheduledAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
      include: {
        createdBy: { select: { id: true, email: true, image: true } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 20,
    });
    return successResponse({ events });
  } catch (error) {
    return handleApiError(error, "GET /api/rooms/[id]/events");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await requireRoomCreator(user.id, roomId);
    const body = await validateRequest(req, RoomEventSchema);
    const scheduledAt = new Date(body.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      throw new Error("Invalid scheduledAt");
    }

    const videoUrl = body.videoUrl && body.videoUrl.length > 0 ? body.videoUrl : undefined;
    const event = await prismaClient.roomEvent.create({
      data: {
        roomId,
        title: body.title,
        description: body.description,
        scheduledAt,
        createdById: user.id,
        videoUrl,
        videoTitle: body.videoTitle || undefined,
        videoExtractedId: body.videoExtractedId || undefined,
        videoThumbnail: body.videoThumbnail || undefined,
      },
      include: {
        createdBy: { select: { id: true, email: true, image: true } },
      },
    });
    return successResponse({ event }, 201);
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/events");
  }
}
