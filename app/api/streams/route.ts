import { NextRequest } from "next/server";
import { StreamsService } from "@/src/features/streams";
import { CreateStreamSchema } from "@/src/validation/streams";
import { validateRequest } from "@/src/lib/api/validation";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { rateLimit, RateLimitConfig } from "@/src/lib/api/rateLimit";

export async function POST(req: NextRequest) {
  // Apply rate limiting
  const rateLimitResponse = rateLimit(req, RateLimitConfig.STREAM_CREATE);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const user = await getAuthenticatedUser();
    const body = await validateRequest(req, CreateStreamSchema);
    const stream = await StreamsService.createStream(user.id, body);
    return successResponse(stream, 201);
  } catch (error) {
    return handleApiError(error, "POST /api/streams");
  }
}
