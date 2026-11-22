import { prismaClient } from "@/src/lib";
import { RoomMemberRole, StreamType } from "@/app/generated/prisma/client";
import { CreateRoomSchema, type CreateRoomInput } from "@/src/validation/rooms";
import type { RoomWithDetails, RoomListResponse } from "@/src/types/rooms";
import { sanitizeRoomName, sanitizeDescription } from "@/src/lib/utils/string";
import {
  NotFoundError,
  BusinessLogicError,
} from "@/src/lib/api/errors/customErrors";
import {
  ErrorCode,
} from "@/src/lib/api/errorConstants";
import getYouTubeId from "get-youtube-id";

export class RoomsService {
  /**
   * Create a new room and add creator as member
   */
  static async createRoom(
    userId: string,
    data: CreateRoomInput
  ): Promise<RoomWithDetails> {
    // Validate input
    const validatedData = CreateRoomSchema.parse(data);

    // Verify user exists
    const user = await prismaClient.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundError(ErrorCode.USER_NOT_FOUND);
    }

    // One person can create only one room at a time
    const existingRoom = await prismaClient.room.findFirst({
      where: { creatorId: userId },
      select: { id: true },
    });
    if (existingRoom) {
      throw new BusinessLogicError(
        ErrorCode.INVALID_OPERATION,
        "You can only create one room at a time. Leave or delete your existing room first."
      );
    }

    let initialStreamRecord: { id: string } | null = null;
    let initialExtractedId: string | null = null;
    if (validatedData.initialStream?.url) {
      initialExtractedId = getYouTubeId(validatedData.initialStream.url);
      if (!initialExtractedId) {
        throw new BusinessLogicError(ErrorCode.YOUTUBE_ID_EXTRACTION_FAILED);
      }

      initialStreamRecord = await prismaClient.stream.findFirst({
        where: {
          extractedId: initialExtractedId,
          type: StreamType.Youtube,
        },
        select: { id: true },
      });

      if (!initialStreamRecord) {
        initialStreamRecord = await prismaClient.stream.create({
          data: {
            UserId: userId,
            url: validatedData.initialStream.url,
            extractedId: initialExtractedId,
            type: StreamType.Youtube,
            title: validatedData.initialStream.title ?? "",
            bigImg: `https://i.ytimg.com/vi/${initialExtractedId}/hqdefault.jpg`,
            smallImg: `https://i.ytimg.com/vi/${initialExtractedId}/mqdefault.jpg`,
          },
          select: { id: true },
        });
      }
    }

    // Create room, creator membership, and optional initial stream atomically
    const room = await prismaClient.$transaction(async (tx) => {
      const createdRoom = await tx.room.create({
        data: {
          name: sanitizeRoomName(validatedData.name),
          description: validatedData.description ? sanitizeDescription(validatedData.description) : validatedData.description,
          isPublic: validatedData.isPublic,
          isPaid: !!validatedData.isPaid,
          priceAmount: validatedData.isPaid ? validatedData.priceAmount ?? null : null,
          currency: validatedData.currency || "PKR",
          creatorId: userId,
          lastHostSeenAt: new Date(),
          members: {
            create: {
              userId: userId,
              role: RoomMemberRole.CREATOR,
            },
          },
        },
        select: { id: true },
      });

      if (initialStreamRecord) {
        const customThumbnail = validatedData.initialStream?.customThumbnail?.trim() || undefined;
        const roomStream = await tx.roomStream.create({
          data: {
            roomId: createdRoom.id,
            streamId: initialStreamRecord.id,
            addedById: userId,
            order: 1,
            ...(customThumbnail ? { customThumbnail } : {}),
          },
          select: { id: true },
        });

        await tx.room.update({
          where: { id: createdRoom.id },
          data: {
            currentStreamId: roomStream.id,
            playbackTime: 0,
            isPlaying: true,
            lastHostSeenAt: new Date(),
          },
        });
      }

      return tx.room.findUniqueOrThrow({
        where: { id: createdRoom.id },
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
          currentStream: {
            include: {
              stream: true,
            },
          },
          streams: {
            include: {
              stream: true,
              addedBy: { select: { id: true } },
              upvotes: true,
              _count: { select: { upvotes: true } },
            },
            orderBy: { order: 'asc' },
          },
          _count: {
            select: {
              members: true,
              streams: true,
            },
          },
        },
      });
    });

    return room as unknown as RoomWithDetails;
  }

  /**
   * Get list of rooms. Defaults to public rooms only; when publicOnly is
   * false, also includes private rooms the given user is a member of (never
   * other users' private rooms).
   */
  static async getRooms(publicOnly: boolean = true, userId?: string): Promise<RoomListResponse> {
    const where = publicOnly
      ? { isPublic: true }
      : userId
        ? { OR: [{ isPublic: true }, { members: { some: { userId } } }] }
        : { isPublic: true };

    const rooms = await prismaClient.room.findMany({
      where,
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
        currentStream: {
          include: {
            stream: {
              select: {
                id: true,
                title: true,
                extractedId: true,
                bigImg: true,
                smallImg: true,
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
      orderBy: {
        createdAt: "desc",
      },
      take: 50,
    });

    return { rooms: rooms as RoomWithDetails[] };
  }

  /**
   * Get rooms created by a specific user
   */
  static async getUserRooms(userId: string): Promise<RoomListResponse> {
    const rooms = await prismaClient.room.findMany({
      where: { creatorId: userId },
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
        currentStream: {
          include: {
            stream: {
              select: {
                id: true,
                title: true,
                extractedId: true,
                bigImg: true,
                smallImg: true,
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
      orderBy: {
        createdAt: "desc",
      },
    });

    return { rooms: rooms as RoomWithDetails[] };
  }
}

