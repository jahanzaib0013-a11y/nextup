import { prismaClient } from "@/src/lib";
import { StreamType } from "@/app/generated/prisma/client";
import getYouTubeId from "get-youtube-id";
import { CreateStreamSchema, type CreateStreamInput } from "@/src/validation/streams";
import {
  BusinessLogicError,
  NotFoundError,
} from "@/src/lib/api/errors/customErrors";
import {
  ErrorCode,
} from "@/src/lib/api/errorConstants";

export class StreamsService {
  /**
   * Create a new stream from a YouTube URL
   */
  static async createStream(userId: string, data: CreateStreamInput) {
    // Validate input
    const validatedData = CreateStreamSchema.parse(data);

    // Extract YouTube video ID
    const extractedId = getYouTubeId(validatedData.url);

    if (!extractedId) {
      throw new BusinessLogicError(ErrorCode.YOUTUBE_ID_EXTRACTION_FAILED);
    }

    // Check if user exists
    const user = await prismaClient.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundError(ErrorCode.USER_NOT_FOUND);
    }

    // Create stream
    const stream = await prismaClient.stream.create({
      data: {
        UserId: userId,
        url: validatedData.url,
        extractedId,
        type: StreamType.Youtube,
        title: validatedData.title ?? "",
        bigImg: `https://i.ytimg.com/vi/${extractedId}/hqdefault.jpg`,
        smallImg: `https://i.ytimg.com/vi/${extractedId}/mqdefault.jpg`,
      },
    });

    return stream;
  }
}

