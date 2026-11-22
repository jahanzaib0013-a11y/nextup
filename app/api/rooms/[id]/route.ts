import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams, validateRequest } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { CreateRoomSchema } from "@/src/validation/rooms";
import { getRoomAccess } from "@/src/lib/rooms/access";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const { id: roomId } = await validateParams(params, ["id"]);

    let viewerId: string | null = null;
    try {
      const viewer = await getAuthenticatedUser();
      viewerId = viewer.id;
    } catch {
      viewerId = null;
    }
    
    const now = new Date();
    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      include: {
        creator: {
          select: {
            id: true,
            email: true,
            image: true,
          },
        },
        members: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                image: true,
              },
            },
          },
        },
        streams: {
          include: {
            stream: {
              select: {
                id: true,
                title: true,
                url: true,
                extractedId: true,
                bigImg: true,
                smallImg: true,
                type: true,
              },
            },
            addedBy: {
              select: {
                id: true,
              },
            },
            upvotes: {
              select: {
                id: true,
                userId: true,
              },
            },
            _count: {
              select: {
                upvotes: true,
              },
            },
          },
          orderBy: [
            { order: "asc" },
            { addedAt: "asc" },
          ],
        },
        currentStream: {
          include: {
            stream: {
              select: {
                id: true,
                title: true,
                url: true,
                extractedId: true,
                bigImg: true,
                smallImg: true,
              },
            },
          },
        },
        events: {
          where: { scheduledAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
          include: { createdBy: { select: { id: true, email: true, image: true } } },
          orderBy: { scheduledAt: "asc" },
          take: 10,
        },
        _count: {
          select: {
            members: true,
            streams: true,
            followers: true,
          },
        },
      },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    }

    // Lazy cleanup: if no members are present, or only stale host remains, stop stale playback
    const hostLastSeen = room.lastHostSeenAt || room.lastSyncTime || null;
    const hostInactiveMs = hostLastSeen ? Date.now() - new Date(hostLastSeen).getTime() : 0;
    const hostStale = !!hostLastSeen && hostInactiveMs >= 90_000;
    const noMembers = room.members.length === 0;
    const onlyHostMember = room.members.length === 1 && room.members[0].userId === room.creatorId;
    if ((noMembers || (onlyHostMember && hostStale)) && (room.currentStreamId || room.isPlaying)) {
      await prismaClient.room.update({
        where: { id: roomId },
        data: { currentStreamId: null, playbackTime: 0, isPlaying: false },
      });
      room.currentStreamId = null;
      room.currentStream = null;
      room.playbackTime = 0;
      room.isPlaying = false;
    }

    let isFollowedByMe = false;
    if (viewerId) {
      const follow = await prismaClient.roomFollow.findUnique({
        where: { roomId_userId: { roomId, userId: viewerId } },
        select: { id: true },
      });
      isFollowedByMe = !!follow;
    }

    const access = await getRoomAccess(viewerId, room as any);

    if (!access.hasAccess) {
      return successResponse({
        id: room.id,
        name: room.name,
        description: room.description,
        isPublic: room.isPublic,
        isLocked: room.isLocked,
        isPaid: room.isPaid,
        priceAmount: room.priceAmount,
        currency: room.currency,
        creator: room.creator,
        members: [],
        streams: [],
        currentStream: null,
        events: [],
        _count: { members: room._count.members, streams: room._count.streams, followers: room._count.followers },
        playbackTime: 0,
        isPlaying: false,
        lastSyncTime: null,
        lastHostSeenAt: null,
        isFollowedByMe,
        followersCount: room._count.followers,
        accessGranted: false,
        requiresPurchase: true,
        purchaseStatus: access.purchaseStatus,
      });
    }

    // Transform streams to include upvote count
    const roomWithCounts = {
      ...room,
      streams: room.streams.map((rs) => ({
        ...rs,
        upvoteCount: rs._count.upvotes,
      })),
      playbackTime: room.playbackTime,
      isPlaying: room.isPlaying,
      lastSyncTime: room.lastSyncTime,
      lastHostSeenAt: room.lastHostSeenAt,
      isLocked: room.isLocked,
      isFollowedByMe,
      followersCount: room._count.followers,
      accessGranted: true,
      requiresPurchase: false,
      purchaseStatus: access.purchaseStatus,
      isPaid: room.isPaid,
      priceAmount: room.priceAmount,
      currency: room.currency,
    };

    return successResponse(roomWithCounts);
  } catch (error) {
    return handleApiError(error, "GET /api/rooms/[id]");
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    const body = await validateRequest(req, CreateRoomSchema.partial());

    // Check if room exists
    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: {
        id: true,
        creatorId: true,
      },
    });

    if (!room) {
      throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    }

    // Verify creator ownership
    if (room.creatorId !== user.id) {
      throw new AuthorizationError(ErrorCode.NOT_ROOM_CREATOR);
    }

    // Update room
    const updatedRoom = await prismaClient.room.update({
      where: { id: roomId },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.isPublic !== undefined && { isPublic: body.isPublic }),
      },
      include: {
        creator: {
          select: {
            id: true,
          },
        },
        members: {
          include: {
            user: {
              select: {
                id: true,
              },
            },
          },
        },
        _count: {
          select: {
            members: true,
            streams: true,
          },
        },
      },
    });

    // Note: Ably room:update event would be published here if we had Ably server-side
    // For now, clients will refetch room data when needed

    return successResponse(updatedRoom);
  } catch (error) {
    return handleApiError(error, "PUT /api/rooms/[id]");
  }
}

