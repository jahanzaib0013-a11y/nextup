import { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/src/lib/api/auth";
import { handleApiError, successResponse } from "@/src/lib/api/errors";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import crypto from "crypto";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    await getAuthenticatedUser();

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: { message: "Image file is required" } }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      return Response.json({ error: { message: "Only JPG, PNG, WEBP, or GIF images are allowed" } }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return Response.json({ error: { message: "Image must be 5MB or smaller" } }, { status: 400 });
    }

    const ext =
      file.type === "image/png" ? "png" :
      file.type === "image/webp" ? "webp" :
      file.type === "image/gif" ? "gif" : "jpg";
    const name = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const dir = path.join(process.cwd(), "public", "uploads", "thumbnails");
    await mkdir(dir, { recursive: true });
    const bytes = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(dir, name), bytes);

    const url = `/uploads/thumbnails/${name}`;
    return successResponse({ url }, 201);
  } catch (error) {
    return handleApiError(error, "POST /api/uploads/thumbnail");
  }
}
