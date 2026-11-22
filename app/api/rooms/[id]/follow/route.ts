import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    const room = await prismaClient.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    const follow = await prismaClient.roomFollow.findUnique({
      where: { roomId_userId: { roomId, userId: user.id } },
      select: { id: true },
    });
    const followersCount = await prismaClient.roomFollow.count({ where: { roomId } });
    return successResponse({ isFollowed: !!follow, followersCount });
  } catch (error) {
    return handleApiError(error, "GET /api/rooms/[id]/follow");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    const room = await prismaClient.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);

    await prismaClient.roomFollow.upsert({
      where: { roomId_userId: { roomId, userId: user.id } },
      update: {},
      create: { roomId, userId: user.id },
    });
    const followersCount = await prismaClient.roomFollow.count({ where: { roomId } });
    return successResponse({ isFollowed: true, followersCount });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/follow");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    await prismaClient.roomFollow.deleteMany({ where: { roomId, userId: user.id } });
    const followersCount = await prismaClient.roomFollow.count({ where: { roomId } });
    return successResponse({ isFollowed: false, followersCount });
  } catch (error) {
    return handleApiError(error, "DELETE /api/rooms/[id]/follow");
  }
}
