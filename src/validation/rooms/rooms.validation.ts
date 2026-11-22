import { z } from "zod";

export const CreateRoomSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  isPublic: z.boolean().default(true),
  isPaid: z.boolean().default(false),
  priceAmount: z.number().int().positive().max(100000000).optional(),
  currency: z.string().trim().min(3).max(10).default("PKR"),
  initialStream: z
    .object({
      url: z.string().url(),
      title: z.string().max(200).optional(),
      customThumbnail: z.string().trim().max(1000).optional().or(z.literal("")),
    })
    .optional(),
}).superRefine((data, ctx) => {
  if (data.isPaid && (!data.priceAmount || data.priceAmount <= 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["priceAmount"], message: "Price is required for paid rooms" });
  }
});

export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;

export const AddStreamSchema = z.object({
  streamId: z.string().optional(),
  url: z.string().url().optional(),
  title: z.string().max(200).optional(),
  customThumbnail: z.string().trim().max(1000).optional().or(z.literal("")),
}).refine((data) => data.streamId || data.url, {
  message: "Either streamId or url must be provided",
});

export type AddStreamInput = z.infer<typeof AddStreamSchema>;

export const PlaybackUpdateSchema = z.object({
  playbackTime: z.number(),
  isPlaying: z.boolean(),
});

export type PlaybackUpdateInput = z.infer<typeof PlaybackUpdateSchema>;

export const ReactionSchema = z.object({
  emoji: z.string().min(1).max(8),
});

export type ReactionInput = z.infer<typeof ReactionSchema>;

export const ChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(500),
});

export type ChatMessageInput = z.infer<typeof ChatMessageSchema>;

export const RoomLockSchema = z.object({
  isLocked: z.boolean(),
});

export type RoomLockInput = z.infer<typeof RoomLockSchema>;

export const RoomEventSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  scheduledAt: z.string().datetime(),
  videoUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
  videoTitle: z.string().trim().max(200).optional(),
  videoExtractedId: z.string().trim().max(64).optional(),
  videoThumbnail: z.string().trim().max(1000).optional(),
});

export type RoomEventInput = z.infer<typeof RoomEventSchema>;

