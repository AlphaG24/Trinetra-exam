import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { createCoupon, createSeries, deleteSeries, getAdminCommerceOverview, getSessionUser, reviewContributorListing } from "@/lib/db";
import type { CreateCouponPayload, CreateSeriesPayload } from "@/lib/types";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await getAdminCommerceOverview());
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as { action?: string; payload?: unknown };
  try {
    if (body.action === "create-series") {
      await createSeries(body.payload as CreateSeriesPayload, user.id);
      return NextResponse.json(await getAdminCommerceOverview(), { status: 201 });
    }
    if (body.action === "create-coupon") {
      await createCoupon(body.payload as CreateCouponPayload, user.id);
      return NextResponse.json(await getAdminCommerceOverview(), { status: 201 });
    }
    if (body.action === "review-listing") {
      const payload = body.payload as { listingId: string; status: "approved" | "rejected"; adminNote?: string };
      await reviewContributorListing(payload.listingId, payload.status, payload.adminNote);
      return NextResponse.json(await getAdminCommerceOverview());
    }
    if (body.action === "delete-series") {
      const payload = body.payload as { seriesId: string };
      await deleteSeries(payload.seriesId);
      return NextResponse.json(await getAdminCommerceOverview());
    }
    return NextResponse.json({ error: "Unknown admin commerce action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to complete admin commerce action.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
