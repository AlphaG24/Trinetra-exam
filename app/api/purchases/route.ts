import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { createPurchase, getCatalogSeriesViews, getSessionUser } from "@/lib/db";
import type { CreatePurchasePayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as CreatePurchasePayload;
  if (!payload.seriesId || !payload.planId) {
    return NextResponse.json({ error: "Series and validity plan are required." }, { status: 400 });
  }

  try {
    const result = await createPurchase(user.id, payload);
    const catalog = await getCatalogSeriesViews(user.id);
    return NextResponse.json({ ...result, catalog }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create purchase.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
