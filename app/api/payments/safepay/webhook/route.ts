import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/src/lib";
import { verifySafepayWebhook } from "@/src/lib/payments/safepay";

function readOrderId(metadata: Record<string, unknown> | undefined) {
  const value = metadata?.order_id;
  return typeof value === "string" ? value : undefined;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const event = verifySafepayWebhook(rawBody, req.headers.get("x-sfpy-signature"));
    if (!event) {
      return NextResponse.json({ ok: false, error: "Invalid webhook signature" }, { status: 400 });
    }

    const data = event.data || {};
    const orderId = readOrderId(data.metadata);
    if (!orderId) {
      return NextResponse.json({ ok: false, error: "Missing order id" }, { status: 400 });
    }

    const purchase = await prismaClient.roomPurchase.findFirst({
      where: { providerOrderId: orderId, provider: "SAFEPAY" },
    });
    if (!purchase) {
      return NextResponse.json({ ok: false, error: "Purchase not found" }, { status: 404 });
    }
    if (purchase.status === "COMPLETED") {
      return NextResponse.json({ ok: true, status: "COMPLETED" });
    }

    const tracker = typeof data.tracker === "string" ? data.tracker : undefined;
    if (tracker && purchase.providerPaymentId && purchase.providerPaymentId !== tracker) {
      return NextResponse.json({ ok: false, error: "Tracker mismatch" }, { status: 400 });
    }

    const amount = data.amount === undefined ? undefined : Number(data.amount);
    if (amount !== undefined && amount !== Number(purchase.amount) * 100) {
      return NextResponse.json({ ok: false, error: "Amount mismatch" }, { status: 400 });
    }
    if (data.currency && data.currency.toUpperCase() !== String(purchase.currency).toUpperCase()) {
      return NextResponse.json({ ok: false, error: "Currency mismatch" }, { status: 400 });
    }

    let status: "COMPLETED" | "FAILED" | "IGNORED" = "IGNORED";
    if (event.type === "payment.succeeded" && data.state === "TRACKER_ENDED") {
      status = "COMPLETED";
    } else if (event.type === "payment.failed") {
      status = "FAILED";
    }
    if (status === "IGNORED") {
      return NextResponse.json({ ok: true, status: "IGNORED" });
    }

    await prismaClient.roomPurchase.update({
      where: { id: purchase.id },
      data: {
        status,
        providerPaymentId: tracker || purchase.providerPaymentId,
      },
    });

    return NextResponse.json({ ok: true, status });
  } catch (error) {
    console.error("Safepay webhook error", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
