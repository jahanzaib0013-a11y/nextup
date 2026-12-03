import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { BusinessLogicError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { createSafepayCheckout, isSafepayConfigured, type SafepayIntent } from "@/src/lib/payments/safepay";

function getBaseUrl(req: NextRequest) {
  return process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || req.nextUrl.origin;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);
    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, isPaid: true, priceAmount: true, currency: true, creatorId: true },
    });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);

    if (!room.isPaid) {
      return successResponse({ isPaid: false, hasAccess: true, purchaseStatus: "NONE" });
    }
    if (room.creatorId === user.id) {
      return successResponse({ isPaid: true, hasAccess: true, purchaseStatus: "COMPLETED", priceAmount: room.priceAmount, currency: room.currency });
    }

    const purchase = await prismaClient.roomPurchase.findUnique({
      where: { roomId_userId: { roomId, userId: user.id } },
      select: { status: true, amount: true, currency: true, updatedAt: true },
    });
    const status = purchase?.status || "NONE";
    return successResponse({
      isPaid: true,
      hasAccess: status === "COMPLETED",
      purchaseStatus: status,
      priceAmount: room.priceAmount,
      currency: room.currency,
    });
  } catch (error) {
    return handleApiError(error, "GET /api/rooms/[id]/purchase");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await getAuthenticatedUser();
    const { id: roomId } = await validateParams(params, ["id"]);

    const body: unknown = await req.json().catch(() => ({}));
    const requestedIntent =
      body && typeof body === "object" && "intent" in body
        ? (body as { intent?: unknown }).intent
        : undefined;
    const intent: SafepayIntent = requestedIntent === "RAAST" ? "RAAST" : "CYBERSOURCE";

    if (!isSafepayConfigured()) {
      throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "Payments are not configured yet");
    }

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, isPaid: true, priceAmount: true, currency: true, creatorId: true },
    });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    if (!room.isPaid || !room.priceAmount) throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "This room is not paid");
    if (room.creatorId === user.id) throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "Creator already has access");

    const existing = await prismaClient.roomPurchase.findUnique({
      where: { roomId_userId: { roomId, userId: user.id } },
    });
    if (existing?.status === "COMPLETED") {
      return successResponse({ alreadyPurchased: true, hasAccess: true });
    }

    const orderId = existing?.providerOrderId || `nxt_room_${roomId}_${user.id}_${Date.now()}`.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 80);

    const purchase = await prismaClient.roomPurchase.upsert({
      where: { roomId_userId: { roomId, userId: user.id } },
      update: {
        amount: room.priceAmount,
        currency: room.currency || "PKR",
        status: "PENDING",
        provider: "SAFEPAY",
        providerOrderId: orderId,
      },
      create: {
        roomId,
        userId: user.id,
        amount: room.priceAmount,
        currency: room.currency || "PKR",
        status: "PENDING",
        provider: "SAFEPAY",
        providerOrderId: orderId,
      },
    });

    const baseUrl = getBaseUrl(req);
    // Safepay does not always append the tracker on cancellation, so carry our
    // own order id as a lookup fallback in both redirect URLs.
    const orderParam = `order_id=${encodeURIComponent(orderId)}`;
    const returnUrl = `${baseUrl}/api/payments/safepay/return?${orderParam}`;
    const cancelUrl = `${baseUrl}/api/payments/safepay/return?cancelled=1&${orderParam}`;

    const checkout = await createSafepayCheckout({
      orderId,
      amount: room.priceAmount,
      currency: room.currency || "PKR",
      redirectUrl: returnUrl,
      cancelUrl,
      intent,
    });

    if (intent === "RAAST" && checkout.capabilities.RAAST !== true) {
      throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "Raast is not enabled for this Safepay account");
    }

    if (checkout.providerRef && checkout.providerRef !== purchase.providerPaymentId) {
      await prismaClient.roomPurchase.update({
        where: { id: purchase.id },
        data: { providerPaymentId: checkout.providerRef },
      });
    }

    return successResponse({
      checkoutUrl: checkout.checkoutUrl,
      orderId,
      purchaseId: purchase.id,
      intent: checkout.intent,
      capabilities: checkout.capabilities,
    });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/purchase");
  }
}
