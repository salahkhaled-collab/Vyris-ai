import { NextRequest, NextResponse } from "next/server";
import { applyPaddleEvent, verifyPaddleSignature, type PaddleEvent } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "billing_off" }, { status: 404 });
  const raw = await req.text();
  if (!verifyPaddleSignature(req.headers.get("paddle-signature"), raw, secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }
  let event: PaddleEvent;
  try {
    event = JSON.parse(raw) as PaddleEvent;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  try {
    const result = await applyPaddleEvent(event);
    return NextResponse.json({ result });
  } catch (err) {
    console.error("[billing] webhook failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
