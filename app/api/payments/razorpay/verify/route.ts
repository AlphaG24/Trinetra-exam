import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";

export const runtime = "nodejs";

import { USER_SESSION_COOKIE } from "@/lib/auth";
import { calculatePurchase, createPurchase, getCatalogSeriesViews, getSessionUser } from "@/lib/db";
import type { RazorpayPaymentVerificationRequest } from "@/lib/types";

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

  const payload = (await request.json()) as RazorpayPaymentVerificationRequest;
  if (!payload.seriesId || !payload.planId || !payload.razorpay_order_id || !payload.razorpay_payment_id || !payload.razorpay_signature) {
    return NextResponse.json({ error: "Missing required payment verification fields." }, { status: 400 });
  }

  try {
    const expectedSignature = crypto
      .createHmac("sha256", RAZORPAY_KEY_SECRET)
      .update(`${payload.razorpay_order_id}|${payload.razorpay_payment_id}`)
      .digest("hex");
    if (expectedSignature !== payload.razorpay_signature) {
      throw new Error("Invalid Razorpay signature.");
    }

    const calculation = await calculatePurchase(user.id, payload);

    const orderResponse = await fetch(`https://api.razorpay.com/v1/orders/${payload.razorpay_order_id}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`
      }
    });

    if (!orderResponse.ok) {
      const message = await orderResponse.text();
      throw new Error(`Unable to fetch Razorpay order details. ${message}`);
    }

    const order = await orderResponse.json();
    const expectedAmountInPaise = Math.round(calculation.finalPrice * 100);
    if (order.amount !== expectedAmountInPaise) {
      throw new Error("Payment amount mismatch.");
    }

    const paymentResponse = await fetch(`https://api.razorpay.com/v1/payments/${payload.razorpay_payment_id}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`
      }
    });

    if (!paymentResponse.ok) {
      const message = await paymentResponse.text();
      throw new Error(`Unable to fetch Razorpay payment details. ${message}`);
    }

    const payment = await paymentResponse.json();
    if (payment.status !== "captured") {
      throw new Error("Payment is not captured yet.");
    }

    const result = await createPurchase(user.id, {
      seriesId: payload.seriesId,
      planId: payload.planId,
      couponCode: payload.couponCode
    });
    const catalog = await getCatalogSeriesViews(user.id);

    return NextResponse.json({ ...result, catalog }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to verify Razorpay payment.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
