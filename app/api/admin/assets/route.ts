import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { storeUploadedFiles } from "@/lib/uploads";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, "admin");
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData();
  const fileEntries = formData.getAll("files").filter((item): item is File => item instanceof File);
  const relativePaths = formData.getAll("relativePaths").map((item) => String(item));

  if (fileEntries.length === 0) {
    return NextResponse.json({ error: "No files uploaded" }, { status: 400 });
  }

  try {
    const assets = await storeUploadedFiles(fileEntries, relativePaths);
    return NextResponse.json({ assets }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to store uploaded files.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
