import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/src/lib";
import { getSafepayPaymentState, isSafepayPaymentComplete } from "@/src/lib/payments/safepay";

export async function GET(req: NextRequest) {
  const tracker = req.nextUrl.searchParams.get("tracker");
  const orderId = req.nextUrl.searchParams.get("order_id");
  const cancelled = req.nextUrl.searchParams.get("cancelled") === "1";
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || req.nextUrl.origin;

  const lookup: Array<{ providerPaymentId: string } | { providerOrderId: string }> = [];
  if (tracker) lookup.push({ providerPaymentId: tracker });
  if (orderId) lookup.push({ providerOrderId: orderId });

  const purchase = lookup.length
    ? await prismaClient.roomPurchase.findFirst({
        where: { provider: "SAFEPAY", OR: lookup },
        select: { id: true, roomId: true, status: true, providerPaymentId: true },
      })
    : null;

  const redirectToRoom = (result: "success" | "failed" | "return") => {
    if (!purchase?.roomId) return NextResponse.redirect(new URL("/rooms", baseUrl));
    const url = new URL(`/rooms/${purchase.roomId}`, baseUrl);
    url.searchParams.set("purchase", result);
    return NextResponse.redirect(url);
  };

  if (!purchase) return redirectToRoom("failed");
  if (purchase.status === "COMPLETED") return redirectToRoom("success");

  if (cancelled) {
    await prismaClient.roomPurchase.update({
      where: { id: purchase.id },
      data: { status: "CANCELLED" },
    });
    return redirectToRoom("failed");
  }

  try {
    const paymentRef = tracker || purchase.providerPaymentId;
    if (!paymentRef) return redirectToRoom("return");
    const state = await getSafepayPaymentState(paymentRef);
    if (isSafepayPaymentComplete(state)) {
      await prismaClient.roomPurchase.update({
        where: { id: purchase.id },
        data: { status: "COMPLETED", providerPaymentId: paymentRef },
      });
      return redirectToRoom("success");
    }
    return redirectToRoom("return");
  } catch (error) {
    console.error("Safepay return check error", error);
    return redirectToRoom("return");
  }
}
