import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { getSafepayCapabilities, type SafepayCapabilities } from "@/src/lib/payments/safepay";

// Cached for an hour because Safepay only exposes capabilities when creating a tracker.
const CACHE_MS = 60 * 60 * 1000;
let cached: { capabilities: SafepayCapabilities; expiresAt: number } | null = null;

export async function GET() {
  try {
    await getAuthenticatedUser();

    if (cached && cached.expiresAt > Date.now()) {
      return successResponse({ capabilities: cached.capabilities });
    }

    const capabilities = await getSafepayCapabilities();
    cached = { capabilities, expiresAt: Date.now() + CACHE_MS };
    return successResponse({ capabilities });
  } catch (error) {
    return handleApiError(error, "GET /api/payments/safepay/capabilities");
  }
}
