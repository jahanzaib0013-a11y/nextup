import { NextRequest } from "next/server";
import { prismaClient } from "@/src/lib";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { validateParams } from "@/src/lib/api/validation";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { AuthorizationError, BusinessLogicError, NotFoundError } from "@/src/lib/api/errors/customErrors";
import { ErrorCode } from "@/src/lib/api/errorConstants";
import { createSwichCheckout, isSwichConfigured } from "@/src/lib/payments/swich";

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

    const purchase = await (prismaClient as any).roomPurchase.findUnique({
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

    if (!isSwichConfigured()) {
      throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "Payments are not configured yet");
    }

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, name: true, isPaid: true, priceAmount: true, currency: true, creatorId: true },
    });
    if (!room) throw new NotFoundError(ErrorCode.ROOM_NOT_FOUND);
    if (!room.isPaid || !room.priceAmount) throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "This room is not paid");
    if (room.creatorId === user.id) throw new BusinessLogicError(ErrorCode.INVALID_OPERATION, "Creator already has access");

    const existing = await (prismaClient as any).roomPurchase.findUnique({
      where: { roomId_userId: { roomId, userId: user.id } },
    });
    if (existing?.status === "COMPLETED") {
      return successResponse({ alreadyPurchased: true, hasAccess: true });
    }

    const orderId = existing?.providerOrderId || `nxt_room_${roomId}_${user.id}_${Date.now()}`.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 80);

    const purchase = await (prismaClient as any).roomPurchase.upsert({
      where: { roomId_userId: { roomId, userId: user.id } },
      update: {
        amount: room.priceAmount,
        currency: room.currency || "PKR",
        status: "PENDING",
        provider: "SWICH",
        providerOrderId: orderId,
      },
      create: {
        roomId,
        userId: user.id,
        amount: room.priceAmount,
        currency: room.currency || "PKR",
        status: "PENDING",
        provider: "SWICH",
        providerOrderId: orderId,
      },
    });

    const baseUrl = getBaseUrl(req);
    const callbackUrl = `${baseUrl}/api/payments/swich/callback`;
    const returnUrl = `${baseUrl}/rooms/${roomId}?purchase=return`;

    const checkout = await createSwichCheckout({
      orderId,
      amount: room.priceAmount,
      currency: room.currency || "PKR",
      description: `NextUp room access: ${room.name}`.slice(0, 120),
      callbackUrl,
      returnUrl,
      customerEmail: user.email,
    });

    if (checkout.providerRef && checkout.providerRef !== purchase.providerPaymentId) {
      await (prismaClient as any).roomPurchase.update({
        where: { id: purchase.id },
        data: { providerPaymentId: checkout.providerRef },
      });
    }

    return successResponse({ checkoutUrl: checkout.checkoutUrl, orderId, purchaseId: purchase.id });
  } catch (error) {
    return handleApiError(error, "POST /api/rooms/[id]/purchase");
  }
}
