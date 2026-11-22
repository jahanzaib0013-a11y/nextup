import crypto from "crypto";

const SWICH_AUTH_URL = process.env.SWICH_AUTH_URL || "https://sandbox-auth.swichnow.com";
const SWICH_API_URL = process.env.SWICH_API_URL || "https://sandbox-api.swichnow.com";
const SWICH_CLIENT_ID = process.env.SWICH_CLIENT_ID || "";
const SWICH_CLIENT_SECRET = process.env.SWICH_CLIENT_SECRET || "";
const SWICH_CHECKOUT_URL = process.env.SWICH_CHECKOUT_URL || ""; // hosted landing page URL if provided by Swich

export function isSwichConfigured() {
  return !!(SWICH_CLIENT_ID && SWICH_CLIENT_SECRET);
}

export async function getSwichAccessToken(): Promise<string> {
  const res = await fetch(`${SWICH_AUTH_URL}/connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: SWICH_CLIENT_ID,
      client_secret: SWICH_CLIENT_SECRET,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error_description || data?.message || "Failed to get Swich token");
  const token = data?.access_token;
  if (!token) throw new Error("Swich token missing");
  return token;
}

// MVP scaffold: create a payment reference and return a checkout URL.
// Adjust payload to Swich's actual Landing Page / Direct API contract when credentials/docs are confirmed.
export async function createSwichCheckout(input: {
  orderId: string;
  amount: number;
  currency: string;
  description: string;
  callbackUrl: string;
  returnUrl: string;
  customerEmail?: string;
}) {
  if (!isSwichConfigured()) throw new Error("Swich is not configured");

  // If a hosted checkout URL is provided, build a redirect URL with signed params.
  // This is a scaffold; replace with exact Swich Landing Page contract.
  if (SWICH_CHECKOUT_URL) {
    const checksum = crypto
      .createHmac("sha256", SWICH_CLIENT_SECRET)
      .update(`${input.orderId}:${input.amount}:${input.currency}`)
      .digest("hex");
    const url = new URL(SWICH_CHECKOUT_URL);
    url.searchParams.set("clientId", SWICH_CLIENT_ID);
    url.searchParams.set("orderId", input.orderId);
    url.searchParams.set("amount", String(input.amount));
    url.searchParams.set("currency", input.currency);
    url.searchParams.set("description", input.description);
    url.searchParams.set("callbackUrl", input.callbackUrl);
    url.searchParams.set("returnUrl", input.returnUrl);
    if (input.customerEmail) url.searchParams.set("email", input.customerEmail);
    url.searchParams.set("checksum", checksum);
    return { checkoutUrl: url.toString(), providerRef: input.orderId };
  }

  // Fallback: attempt Direct API style token-auth request (adjust endpoint/body as needed).
  const token = await getSwichAccessToken();
  const res = await fetch(`${SWICH_API_URL}/api/Payment/PaymentV2`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      orderId: input.orderId,
      amount: input.amount,
      currency: input.currency,
      description: input.description,
      callbackUrl: input.callbackUrl,
      returnUrl: input.returnUrl,
      customerEmail: input.customerEmail,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || "Failed to create Swich checkout");
  const checkoutUrl = data?.checkoutUrl || data?.paymentUrl || data?.url;
  if (!checkoutUrl) throw new Error("Swich checkout URL missing from response");
  return { checkoutUrl, providerRef: data?.transactionId || data?.orderId || input.orderId };
}

export function verifySwichCallback(params: Record<string, string | undefined>) {
  // Scaffold verification. Replace with exact Swich callback checksum contract.
  const orderId = params.orderId || params.OrderId || params.customerTransactionId;
  const status = (params.status || params.Status || "").toString().toUpperCase();
  const amount = params.amount || params.Amount;
  const checksum = params.checksum || params.Checksum;
  if (checksum && SWICH_CLIENT_SECRET && orderId && amount) {
    const expected = crypto
      .createHmac("sha256", SWICH_CLIENT_SECRET)
      .update(`SWCallback:${orderId}:${params.orderId || ""}:${amount}:${status}`)
      .digest("hex");
    // If checksum doesn't match, treat as invalid; some Swich flows may use different format.
    if (expected !== checksum) return { valid: false, orderId, status };
  }
  const ok = ["SUCCESS", "PAID", "COMPLETED", "CAPTURED"].includes(status);
  return { valid: true, ok, orderId, status, raw: params };
}
