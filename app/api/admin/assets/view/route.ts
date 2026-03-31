import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { resolveStoredAssetPath } from "@/lib/uploads";

export const runtime = "nodejs";

function getContentType(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "application/octet-stream";
  }
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, "admin");
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const storedPath = request.nextUrl.searchParams.get("path");
  if (!storedPath) {
    return NextResponse.json({ error: "Missing asset path" }, { status: 400 });
  }

  try {
    const absolutePath = resolveStoredAssetPath(storedPath);
    const buffer = await fs.readFile(absolutePath);
    const fileName = path.basename(absolutePath);

    return new NextResponse( buffer,{
      headers: {
        "Content-Type": getContentType(absolutePath),
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to open asset";
    const status = message.includes("outside the upload directory") ? 400 : 404;
    return NextResponse.json({ error: message }, { status });
  }
}
