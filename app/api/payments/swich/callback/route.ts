import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/src/lib";
import { verifySwichCallback } from "@/src/lib/payments/swich";

async function readParams(req: NextRequest): Promise<Record<string, string | undefined>> {
  const urlParams: Record<string, string | undefined> = {};
  req.nextUrl.searchParams.forEach((v, k) => { urlParams[k] = v; });

  let bodyParams: Record<string, string | undefined> = {};
  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = await req.json();
      if (body && typeof body === "object") {
        for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") bodyParams[k] = String(v);
        }
      }
    } else if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      for (const [k, v] of form.entries()) {
        if (typeof v === "string") bodyParams[k] = v;
      }
    } else {
      // Try JSON anyway for some gateways
      const text = await req.text();
      if (text) {
        try {
          const body = JSON.parse(text);
          if (body && typeof body === "object") {
            for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
              if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") bodyParams[k] = String(v);
            }
          }
        } catch {}
      }
    }
  } catch {}

  return { ...urlParams, ...bodyParams };
}

async function handleCallback(req: NextRequest) {
  const params = await readParams(req);
  const result = verifySwichCallback(params);

  const orderId = result.orderId;
  if (!result.valid) {
    return NextResponse.json({ ok: false, error: "Invalid callback signature" }, { status: 400 });
  }
  if (!orderId) {
    return NextResponse.json({ ok: false, error: "Missing orderId" }, { status: 400 });
  }

  const purchase = await (prismaClient as any).roomPurchase.findFirst({
    where: { providerOrderId: orderId },
  });

  if (!purchase) {
    return NextResponse.json({ ok: false, error: "Purchase not found" }, { status: 404 });
  }

  if (purchase.status === "COMPLETED") {
    return NextResponse.json({ ok: true, status: "COMPLETED" });
  }

  const nextStatus = result.ok ? "COMPLETED" : (["FAILED", "CANCELLED", "DECLINED", "EXPIRED"].includes(result.status) ? "FAILED" : "PENDING");
  await (prismaClient as any).roomPurchase.update({
    where: { id: purchase.id },
    data: {
      status: nextStatus,
      providerPaymentId: params.transactionId || params.TransactionId || params.paymentId || purchase.providerPaymentId,
    },
  });

  return NextResponse.json({ ok: true, status: nextStatus });
}

export async function POST(req: NextRequest) {
  try {
    return await handleCallback(req);
  } catch (e) {
    console.error("Swich callback error", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const res = await handleCallback(req);
    // For browser redirect callbacks, send user back to room if possible
    const orderId = req.nextUrl.searchParams.get("orderId") || req.nextUrl.searchParams.get("OrderId") || req.nextUrl.searchParams.get("customerTransactionId");
    if (orderId) {
      const purchase = await (prismaClient as any).roomPurchase.findFirst({ where: { providerOrderId: orderId }, select: { roomId: true, status: true } });
      if (purchase?.roomId) {
        const base = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || req.nextUrl.origin;
        const url = new URL(`/rooms/${purchase.roomId}`, base);
        url.searchParams.set("purchase", purchase.status === "COMPLETED" ? "success" : "failed");
        return NextResponse.redirect(url);
      }
    }
    return res;
  } catch (e) {
    console.error("Swich callback GET error", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
