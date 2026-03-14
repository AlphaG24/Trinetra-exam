import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { createContributorListing, getSessionUser } from "@/lib/db";
import type { CreateContributorListingPayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, "contributor");
  if (!user) {
    return NextResponse.json({ error: "Contributor login required." }, { status: 401 });
  }

  const payload = (await request.json()) as CreateContributorListingPayload;
  if (!payload.title || !payload.subject || !payload.headline || !payload.testIds?.length) {
    return NextResponse.json({ error: "Listing title, headline, subject, and tests are required." }, { status: 400 });
  }

  try {
    const result = await createContributorListing(payload, user.id);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create listing.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
