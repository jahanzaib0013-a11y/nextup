import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { handleApiError, successResponse } from "@/src/lib/api/errors";

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    const now = new Date();
    const soon = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7); // next 7 days

    const follows = await prismaClient.roomFollow.findMany({
      where: { userId: user.id },
      select: { roomId: true },
    });
    const followedRoomIds = follows.map((f) => f.roomId);

    if (followedRoomIds.length === 0) {
      return successResponse({ events: [] });
    }

    const events = await prismaClient.roomEvent.findMany({
      where: {
        roomId: { in: followedRoomIds },
        scheduledAt: { gte: new Date(now.getTime() - 15 * 60 * 1000), lte: soon },
      },
      include: {
        room: {
          select: {
            id: true,
            name: true,
            currentStream: {
              include: {
                stream: { select: { id: true, title: true, extractedId: true, bigImg: true, smallImg: true } },
              },
            },
          },
        },
        createdBy: { select: { id: true, email: true } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 20,
    });

    return successResponse({ events });
  } catch (error) {
    return handleApiError(error, "GET /api/user/upcoming");
  }
}
