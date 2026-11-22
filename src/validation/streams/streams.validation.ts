import { z } from "zod";

export const CreateStreamSchema = z.object({
  url: z.string(),
  title: z.string().max(200).optional(),
});

export type CreateStreamInput = z.infer<typeof CreateStreamSchema>;

