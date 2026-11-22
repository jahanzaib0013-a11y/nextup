/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { rateLimit } from "../rateLimit";

const LIMIT = { limit: 2, window: 60_000 };
const req = (path: string) => new NextRequest(`http://localhost${path}`);

describe("rateLimit", () => {
  it("gives each route its own bucket, so one busy route can't block another", () => {
    expect(rateLimit(req("/api/test-a"), LIMIT)).toBeNull();
    expect(rateLimit(req("/api/test-a"), LIMIT)).toBeNull();
    expect(rateLimit(req("/api/test-a"), LIMIT)?.status).toBe(429);

    expect(rateLimit(req("/api/test-b"), LIMIT)).toBeNull();
  });

  it("limits by a custom identifier with no request (the login check)", () => {
    const opts = { ...LIMIT, identifier: "login:someone@example.com" };
    expect(rateLimit(null, opts)).toBeNull();
    expect(rateLimit(null, opts)).toBeNull();
    expect(rateLimit(null, opts)?.status).toBe(429);

    expect(rateLimit(null, { ...LIMIT, identifier: "login:other@example.com" })).toBeNull();
  });
});
