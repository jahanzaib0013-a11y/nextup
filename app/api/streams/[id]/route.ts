import { NextResponse } from "next/server";

// This standalone global-stream editing feature has been retired - streams
// are now managed per-room (see /api/rooms/[id]/streams/[streamId]). Nothing
// in the app calls this endpoint anymore.
function gone() {
  return NextResponse.json(
    { error: "This endpoint has been retired. Use room-scoped streams instead." },
    { status: 410 }
  );
}

export async function PUT() {
  return gone();
}

export async function DELETE() {
  return gone();
}
