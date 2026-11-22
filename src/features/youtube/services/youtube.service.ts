import youtubesearchapi from "youtube-search-api";
import { SearchQuerySchema, type SearchQueryInput } from "@/src/validation/youtube";
import type { YouTubeSearchResponse, YouTubeVideo } from "@/src/types/youtube";
import {
  ValidationError,
} from "@/src/lib/api/errors/customErrors";
import {
  ErrorCode,
} from "@/src/lib/api/errorConstants";

export class YouTubeService {
  private static normalizeUrl(url?: string): string {
    if (!url) return "";
    if (url.startsWith("//")) return `https:${url}`;
    return url;
  }

  /**
   * Search for YouTube videos
   */
  static async searchVideos(query: string): Promise<YouTubeSearchResponse> {
    // Validate query
    const validatedQuery = SearchQuerySchema.parse({ q: query });

    if (!validatedQuery.q || validatedQuery.q.trim() === "") {
      throw new ValidationError("Search query is required");
    }

    // Search YouTube videos
    const results = await youtubesearchapi.GetListByKeyword(validatedQuery.q, false, 10);

    // Transform results to match our needs
    const videos: YouTubeVideo[] = results.items?.map((item: {
      id: string;
      title: string;
      thumbnail?: {
        thumbnails?: Array<{ url: string }>;
      };
      channelTitle?: string;
      length?: {
        simpleText?: string;
      };
    }) => ({
      id: item.id,
      title: item.title,
      url: `https://www.youtube.com/watch?v=${item.id}`,
      extractedId: item.id,
      thumbnail: YouTubeService.normalizeUrl(item.thumbnail?.thumbnails?.[item.thumbnail.thumbnails.length - 1]?.url),
      channelTitle: item.channelTitle || "",
      duration: item.length?.simpleText || "",
    })) || [];

    return { videos };
  }

  /**
   * Get related videos/suggestions for a video
   */
  static async getRelatedVideos(videoId: string): Promise<YouTubeSearchResponse> {
    if (!videoId) {
      throw new ValidationError("Video ID is required");
    }

    try {
      // Get video details which includes suggestions
      const result = await youtubesearchapi.GetVideoDetails(videoId) as any;

      const raw = [
        result?.suggestion,
        result?.secondaryResults?.secondaryResults?.results,
        result?.secondaryResults,
        result?.relatedVideos,
        result?.recommendation,
      ].find((v) => Array.isArray(v)) as any[] | undefined;

      let videos: YouTubeVideo[] = (raw || [])
        .map((item: any) => {
          const id = item?.id || item?.videoId || item?.videoRenderer?.videoId;
          const title = item?.title || item?.videoRenderer?.title?.runs?.[0]?.text || item?.videoRenderer?.title?.simpleText;
          if (!id || !title) return null;
          const thumb =
            item?.thumbnail?.thumbnails?.[0]?.url ||
            item?.thumbnail?.[0]?.url ||
            item?.videoRenderer?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ||
            `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
          const channelTitle = item?.channelTitle || item?.videoRenderer?.ownerText?.runs?.[0]?.text || item?.shortBylineText?.runs?.[0]?.text || "";
          const duration = item?.length?.simpleText || item?.videoRenderer?.lengthText?.simpleText || "";
          return {
            id,
            title,
            url: `https://www.youtube.com/watch?v=${id}`,
            extractedId: id,
            thumbnail: YouTubeService.normalizeUrl(thumb),
            channelTitle,
            duration,
          } as YouTubeVideo;
        })
        .filter(Boolean) as YouTubeVideo[];

      // Fallback: if YouTube details structure changed and gave no suggestions, search by video title
      if (videos.length === 0) {
        const title = result?.title || result?.videoDetails?.title || result?.videoTitle;
        if (title) {
          try {
            const search = await youtubesearchapi.GetListByKeyword(title, false, 10) as any;
            videos = (search?.items || [])
              .map((item: any) => {
                const id = item?.id;
                if (!id || id === videoId) return null;
                const thumb = item?.thumbnail?.thumbnails?.[item.thumbnail.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
                return {
                  id,
                  title: item?.title || "",
                  url: `https://www.youtube.com/watch?v=${id}`,
                  extractedId: id,
                  thumbnail: YouTubeService.normalizeUrl(thumb),
                  channelTitle: item?.channelTitle || "",
                  duration: item?.length?.simpleText || "",
                } as YouTubeVideo;
              })
              .filter(Boolean) as YouTubeVideo[];
          } catch {}
        }
      }

      return { videos };
    } catch (e) {
      console.error("getRelatedVideos failed", e);
      return { videos: [] };
    }
  }
}


