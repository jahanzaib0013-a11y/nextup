import { NextResponse } from "next/server";

// This standalone global-stream voting feature has been retired in favor of
// room-scoped upvotes (see /api/rooms/[id]/streams/[streamId]/upvote). The
// page that called this (app/(dashboard)/streams) now redirects to /dashboard.
function gone() {
  return NextResponse.json(
    { error: "This endpoint has been retired. Use room-scoped streams instead." },
    { status: 410 }
  );
}

export async function POST() {
  return gone();
}

export async function GET() {
  return gone();
}
