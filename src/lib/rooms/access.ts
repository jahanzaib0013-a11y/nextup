import { prismaClient } from "@/src/lib";

export type RoomAccessInfo = {
  isPaid: boolean;
  priceAmount: number | null;
  currency: string;
  hasAccess: boolean;
  requiresPurchase: boolean;
  purchaseStatus: "NONE" | "PENDING" | "COMPLETED" | "FAILED" | "CANCELLED";
};

export async function getRoomAccess(userId: string | null, room: {
  id: string;
  creatorId: string;
  isPaid: boolean;
  priceAmount?: number | null;
  currency?: string | null;
}): Promise<RoomAccessInfo> {
  const isPaid = !!room.isPaid;
  const priceAmount = room.priceAmount ?? null;
  const currency = room.currency || "PKR";

  if (!isPaid) {
    return { isPaid, priceAmount, currency, hasAccess: true, requiresPurchase: false, purchaseStatus: "NONE" };
  }

  if (userId && userId === room.creatorId) {
    return { isPaid, priceAmount, currency, hasAccess: true, requiresPurchase: false, purchaseStatus: "COMPLETED" };
  }

  if (!userId) {
    return { isPaid, priceAmount, currency, hasAccess: false, requiresPurchase: true, purchaseStatus: "NONE" };
  }

  const purchase = await (prismaClient as any).roomPurchase.findUnique({
    where: { roomId_userId: { roomId: room.id, userId } },
    select: { status: true },
  });

  const status = (purchase?.status as RoomAccessInfo["purchaseStatus"]) || "NONE";
  const hasAccess = status === "COMPLETED";
  return {
    isPaid,
    priceAmount,
    currency,
    hasAccess,
    requiresPurchase: !hasAccess,
    purchaseStatus: status,
  };
}

export async function requirePaidRoomAccess(userId: string, roomId: string) {
  const room = await prismaClient.room.findUnique({
    where: { id: roomId },
    select: { id: true, creatorId: true, isPaid: true, priceAmount: true, currency: true },
  });
  if (!room) return { room: null, access: null as RoomAccessInfo | null };
  const access = await getRoomAccess(userId, room as any);
  return { room, access };
}
