import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";

export const runtime = "nodejs";

const BUCKET_NAME = "question-images";
const MAX_FILE_BYTES = 8 * 1024 * 1024;

async function ensureBucket() {
  const bucket = await supabaseAdmin.storage.getBucket(BUCKET_NAME);
  if (bucket.data) {
    if (bucket.data.public !== true) {
      const update = await supabaseAdmin.storage.updateBucket(BUCKET_NAME, { public: true });
      if (update.error) {
        throw new Error(update.error.message);
      }
    }
    return;
  }
  const created = await supabaseAdmin.storage.createBucket(BUCKET_NAME, { public: true });
  if (created.error && !created.error.message.toLowerCase().includes("already exists")) {
    throw new Error(created.error.message);
  }
}

function sanitizeFilename(value: string) {
  const trimmed = value.trim().toLowerCase();
  const cleaned = trimmed.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
  return cleaned || "question-image";
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, "admin");
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No image file uploaded." }, { status: 400 });
  }

  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: "Image exceeds 8MB limit." }, { status: 400 });
  }

  if (file.type && !file.type.startsWith("image/")) {
    return NextResponse.json({ error: "Only image files are allowed." }, { status: 400 });
  }

  try {
    await ensureBucket();
    const safeName = sanitizeFilename(file.name);
    const extension = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "png";
    const objectPath = `${new Date().toISOString().slice(0, 10)}/${safeName}-${randomUUID()}.${extension}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const uploadResult = await supabaseAdmin.storage.from(BUCKET_NAME).upload(objectPath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
      cacheControl: "3600"
    });
    if (uploadResult.error) {
      return NextResponse.json({ error: uploadResult.error.message }, { status: 400 });
    }

    const publicUrl = supabaseAdmin.storage.from(BUCKET_NAME).getPublicUrl(objectPath);
    if (!publicUrl.data?.publicUrl) {
      return NextResponse.json({ error: "Unable to generate image URL." }, { status: 500 });
    }

    return NextResponse.json({ url: publicUrl.data.publicUrl }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to upload image.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
