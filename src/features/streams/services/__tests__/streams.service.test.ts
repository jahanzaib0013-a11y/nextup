import { StreamsService } from '../streams.service';
import { prismaClient } from '@/src/lib';
import { BusinessLogicError, NotFoundError } from '@/src/lib/api/errors/customErrors';

// Mock Prisma client
jest.mock('@/src/lib', () => ({
  prismaClient: {
    stream: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  },
}));

// Mock get-youtube-id
jest.mock('get-youtube-id', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import getYouTubeId from 'get-youtube-id';

describe('StreamsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createStream', () => {
    it('should create a stream with valid YouTube URL', async () => {
      const mockUserId = 'user-123';
      const mockUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const mockVideoId = 'dQw4w9WgXcQ';

      (getYouTubeId as jest.Mock).mockReturnValue(mockVideoId);
      (prismaClient.user.findUnique as jest.Mock).mockResolvedValue({ id: mockUserId });
      (prismaClient.stream.create as jest.Mock).mockResolvedValue({
        id: 'stream-123',
        UserId: mockUserId,
        url: mockUrl,
        extractedId: mockVideoId,
        type: 'Youtube',
      });

      const result = await StreamsService.createStream(mockUserId, {
        url: mockUrl,
      });

      expect(result).toBeDefined();
      expect(prismaClient.stream.create).toHaveBeenCalledWith({
        data: {
          UserId: mockUserId,
          url: mockUrl,
          extractedId: mockVideoId,
          type: 'Youtube',
          title: '',
          bigImg: `https://i.ytimg.com/vi/${mockVideoId}/hqdefault.jpg`,
          smallImg: `https://i.ytimg.com/vi/${mockVideoId}/mqdefault.jpg`,
        },
      });
    });

    it('should throw error if YouTube ID extraction fails', async () => {
      const mockUserId = 'user-123';
      const mockUrl = 'https://invalid-url.com';

      (getYouTubeId as jest.Mock).mockReturnValue(null);

      await expect(
        StreamsService.createStream(mockUserId, {
          url: mockUrl,
        })
      ).rejects.toThrow(BusinessLogicError);
    });

    it('should throw error if user not found', async () => {
      const mockUserId = 'user-123';
      const mockUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const mockVideoId = 'dQw4w9WgXcQ';

      (getYouTubeId as jest.Mock).mockReturnValue(mockVideoId);
      (prismaClient.user.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(
        StreamsService.createStream(mockUserId, {
          url: mockUrl,
        })
      ).rejects.toThrow(NotFoundError);
    });
  });
});
