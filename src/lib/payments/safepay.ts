import crypto from "crypto";

// Safepay hosted checkout (Payments 2.0):
// 1. POST /order/payments/v3/ -> tracker token
// 2. POST /client/passport/v1/token -> short-lived checkout token
// 3. Redirect to /embedded/ with both tokens
// Outcome is confirmed by a signed webhook and/or GET /reporter/api/v1/payments/{tracker}.
type SafepayEnvironment = "sandbox" | "production";

type SafepayResponse = {
  data?: unknown;
  status?: { message?: string };
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const SAFEPAY_ENVIRONMENT: SafepayEnvironment =
  process.env.SAFEPAY_ENVIRONMENT?.toLowerCase() === "production" ? "production" : "sandbox";

const SAFEPAY_API_URL =
  process.env.SAFEPAY_API_URL ||
  (SAFEPAY_ENVIRONMENT === "production" ? "https://api.getsafepay.com" : "https://sandbox.api.getsafepay.com");

const SAFEPAY_CHECKOUT_URL =
  process.env.SAFEPAY_CHECKOUT_URL ||
  (SAFEPAY_ENVIRONMENT === "production" ? "https://getsafepay.com/embedded/" : "https://sandbox.api.getsafepay.com/embedded/");

const SAFEPAY_SECRET_KEY = process.env.SAFEPAY_SECRET_KEY || "";
const SAFEPAY_PUBLIC_KEY = process.env.SAFEPAY_PUBLIC_KEY || "";
const SAFEPAY_WEBHOOK_SECRET = process.env.SAFEPAY_WEBHOOK_SECRET || "";

// Webhooks are recommended but optional: the return endpoint verifies the
// payment with Safepay's reporter API, so checkout can work before an endpoint
// is registered in the dashboard.
export function isSafepayConfigured() {
  return !!(SAFEPAY_SECRET_KEY && SAFEPAY_PUBLIC_KEY);
}

function toMinorUnits(amount: number) {
  return Math.round(amount * 100);
}

function errorMessage(data: unknown, status: number) {
  const record = asRecord(data);
  const statusRecord = asRecord(record?.status);
  const message = statusRecord?.message ?? record?.message ?? record?.error;
  const errors = Array.isArray(statusRecord?.errors)
    ? statusRecord.errors
        .map((error) => (typeof error === "string" ? error : JSON.stringify(error)))
        .filter(Boolean)
        .join(", ")
    : "";
  const summary = typeof message === "string" && message ? message : `Safepay request failed (${status})`;
  return errors ? `${summary}: ${errors}` : summary;
}

async function safepayRequest(path: string, init: RequestInit = {}): Promise<SafepayResponse> {
  const res = await fetch(`${SAFEPAY_API_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "x-sfpy-merchant-secret": SAFEPAY_SECRET_KEY,
      ...init.headers,
    },
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(errorMessage(data, res.status));
  const message = asRecord(asRecord(data)?.status)?.message;
  if (typeof message === "string" && message.toLowerCase() !== "success") {
    throw new Error(message);
  }
  return (asRecord(data) ?? {}) as SafepayResponse;
}

export type SafepayIntent = "CYBERSOURCE" | "RAAST";

export type SafepayCapabilities = Record<string, boolean>;

function parseCapabilities(value: unknown): SafepayCapabilities {
  const capabilities: SafepayCapabilities = {};
  for (const [key, enabled] of Object.entries(asRecord(value) ?? {})) {
    if (typeof enabled === "boolean") capabilities[key] = enabled;
  }
  return capabilities;
}

export async function createSafepayCheckout(input: {
  orderId: string;
  amount: number;
  currency: string;
  redirectUrl: string;
  cancelUrl: string;
  intent?: SafepayIntent;
}) {
  if (!isSafepayConfigured()) throw new Error("Safepay is not configured");

  const intent: SafepayIntent = input.intent === "RAAST" ? "RAAST" : "CYBERSOURCE";
  if (intent === "RAAST" && input.currency.toUpperCase() !== "PKR") {
    throw new Error("Raast payments must use PKR");
  }

  const amount = toMinorUnits(input.amount);
  const session = await safepayRequest("/order/payments/v3/", {
    method: "POST",
    body: JSON.stringify({
      merchant_api_key: SAFEPAY_PUBLIC_KEY,
      intent,
      mode: "payment",
      entry_mode: "raw",
      currency: input.currency.toUpperCase(),
      amount,
      // Safepay only accepts a small allowlist of metadata keys; arbitrary
      // keys (for example `description`) make the request fail.
      metadata: { order_id: input.orderId },
      include_fees: false,
    }),
  });
  const sessionData = asRecord(session.data);
  const trackerValue = asRecord(sessionData?.tracker)?.token ?? sessionData?.token;
  if (typeof trackerValue !== "string" || !trackerValue) {
    throw new Error("Safepay payment session token missing");
  }

  const passport = await safepayRequest("/client/passport/v1/token", { method: "POST" });
  const tbtValue = typeof passport.data === "string" ? passport.data : asRecord(passport.data)?.token;
  if (typeof tbtValue !== "string" || !tbtValue) {
    throw new Error("Safepay checkout token missing");
  }

  const capabilities = parseCapabilities(sessionData?.capabilities);

  const checkoutUrl = new URL(SAFEPAY_CHECKOUT_URL);
  checkoutUrl.searchParams.set("environment", SAFEPAY_ENVIRONMENT);
  checkoutUrl.searchParams.set("tracker", trackerValue);
  checkoutUrl.searchParams.set("tbt", tbtValue);
  checkoutUrl.searchParams.set("source", "hosted");
  checkoutUrl.searchParams.set("redirect_url", input.redirectUrl);
  checkoutUrl.searchParams.set("cancel_url", input.cancelUrl);

  return { checkoutUrl: checkoutUrl.toString(), providerRef: trackerValue, capabilities, intent };
}

/**
 * Safepay only reports enabled channels in the tracker creation response, so
 * use a throwaway tracker to learn which methods a merchant supports. This is
 * cached by the route handler to avoid creating a tracker on every page load.
 */
export async function getSafepayCapabilities(): Promise<SafepayCapabilities> {
  if (!isSafepayConfigured()) return {};

  const result = await safepayRequest("/order/payments/v3/", {
    method: "POST",
    body: JSON.stringify({
      merchant_api_key: SAFEPAY_PUBLIC_KEY,
      intent: "RAAST",
      mode: "payment",
      entry_mode: "raw",
      currency: "PKR",
      amount: 10000,
      metadata: { order_id: "capabilities_probe" },
      include_fees: false,
    }),
  });

  return parseCapabilities(asRecord(result.data)?.capabilities);
}

export type SafepayWebhookEvent = {
  type?: string;
  data?: {
    tracker?: string;
    state?: string;
    amount?: number;
    currency?: string;
    metadata?: Record<string, unknown>;
  };
};

// Safepay signs `JSON.stringify(event.data)` with the endpoint's shared secret
// (HMAC-SHA512, hex) and sends it in `x-sfpy-signature`. Some dashboard
// configurations sign the raw body instead, so both forms are accepted.
export function verifySafepayWebhook(rawBody: string, signature: string | null | undefined): SafepayWebhookEvent | null {
  if (!SAFEPAY_WEBHOOK_SECRET || !signature) return null;

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const eventRecord = asRecord(event);
  if (!eventRecord) return null;

  const candidates: string[] = [];
  for (const value of [eventRecord.data, eventRecord]) {
    if (value === undefined) continue;
    try {
      candidates.push(JSON.stringify(value));
    } catch {
      // Ignore non-serializable payloads.
    }
  }
  candidates.push(rawBody);

  const provided = Buffer.from(signature);
  const isValid = candidates.some((candidate) => {
    const expected = Buffer.from(
      crypto.createHmac("sha512", SAFEPAY_WEBHOOK_SECRET).update(candidate).digest("hex")
    );
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  });

  return isValid ? (event as SafepayWebhookEvent) : null;
}

export function isSafepayPaymentComplete(state: unknown) {
  return state === "TRACKER_ENDED";
}

export async function getSafepayPaymentState(tracker: string): Promise<string | undefined> {
  const result = await safepayRequest(`/reporter/api/v1/payments/${encodeURIComponent(tracker)}`, {
    method: "GET",
  });
  // Safepay's reporter currently returns `{ data: { state } }`, while older
  // examples nest the tracker under `data.tracker`. Accept both shapes.
  const data = asRecord(result.data);
  const state = data?.state ?? asRecord(data?.tracker)?.state;
  return typeof state === "string" ? state : undefined;
}
