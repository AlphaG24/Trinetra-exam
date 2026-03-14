import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { calculatePurchase } from "@/lib/db";
import type { RazorpayOrderRequest, RazorpayOrderResponse } from "@/lib/types";
import { getSessionUser } from "@/lib/db";

const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return NextResponse.json({ error: "Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET." }, { status: 500 });
  }

  const payload = (await request.json()) as RazorpayOrderRequest;
  if (!payload.seriesId || !payload.planId) {
    return NextResponse.json({ error: "Series and validity plan are required." }, { status: 400 });
  }

  try {
    const calculation = await calculatePurchase(user.id, payload);
    if (calculation.finalPrice <= 0) {
      return NextResponse.json({ error: "This series is already free to purchase." }, { status: 400 });
    }

    const razorpayAmount = Math.round(calculation.finalPrice * 100);
    const receipt = `purchase-${randomUUID()}`;

    const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`
      },
      body: JSON.stringify({
        amount: razorpayAmount,
        currency: "INR",
        receipt,
        payment_capture: 1,
        notes: {
          seriesId: calculation.series.id,
          planId: calculation.plan.id,
          couponCode: payload.couponCode ?? "",
          userId: user.id
        }
      })
    });

    if (!orderResponse.ok) {
      const message = await orderResponse.text();
      return NextResponse.json({ error: "Unable to create Razorpay order.", detail: message }, { status: 500 });
    }

    const order = (await orderResponse.json()) as {
      id: string;
      amount: number;
      currency: string;
    };

    const response: RazorpayOrderResponse = {
      keyId: RAZORPAY_KEY_ID,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      seriesTitle: calculation.series.title
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create Razorpay order.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
