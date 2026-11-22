import type { Room, RoomMember, User } from "@/app/generated/prisma/client";

export interface RoomWithDetails extends Room {
  creator: {
    id: string;
  };
  members: Array<RoomMember & {
    user: {
      id: string;
    };
  }>;
  _count: {
    members: number;
    streams: number;
  };
}

export interface RoomListResponse {
  rooms: RoomWithDetails[];
}

