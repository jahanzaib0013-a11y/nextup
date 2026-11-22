import { NextResponse } from "next/server";

// This was temporary debug telemetry that shipped to production: every
// active viewer posted here every 2 seconds, flooding the server console.
// Removed from the client (see app/(dashboard)/rooms/[id]/page.tsx); kept
// as an inert endpoint since the route file can't be deleted outright.
export async function POST() {
  return NextResponse.json({ success: true });
}
