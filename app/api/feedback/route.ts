import { NextRequest, NextResponse } from "next/server";
import { createFeedback } from "@/lib/db";
import type { FeedbackEntry } from "@/lib/types";

type FeedbackPayload = Omit<FeedbackEntry, "id" | "createdAt">;

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<FeedbackPayload>;

  if (!body.name?.trim() || !body.email?.trim() || !body.message?.trim()) {
    return NextResponse.json({ error: "Name, email, and feedback message are required." }, { status: 400 });
  }

  const role = body.role ?? "student";
  const rating = Number(body.rating ?? 5);

  try {
    const feedback = await createFeedback({
      name: body.name,
      email: body.email,
      role,
      rating,
      message: body.message
    });
    return NextResponse.json({ feedback, message: "Thank you. Your feedback has been saved." }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save feedback right now.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
