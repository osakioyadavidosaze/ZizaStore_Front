import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

type RequestBody = { kind: "order" | "pro"; id: string; reference: string };

export async function POST(request: NextRequest) {
  let body: Partial<RequestBody>;
  try {
    body = await request.json() as Partial<RequestBody>;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body || !body.kind || !["order", "pro"].includes(body.kind) || !body.id || !body.reference) {
    return NextResponse.json({ error: "Payment details are incomplete." }, { status: 400 });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secretKey || !supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Payment verification is not configured. Contact the store owner." }, { status: 503 });
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const table = body.kind === "order" ? "orders" : "storefront_payments";
    const { data: record, error: recordError } = await supabase
      .from(table)
      .select(body.kind === "order" ? "id,amount_ngn:total_ngn,status,paystack_reference,store_id" : "id,amount_ngn,status,paystack_reference,store_id")
      .eq("id", body.id)
      .maybeSingle();
    if (recordError) throw recordError;
    if (!record) return NextResponse.json({ error: "Order or payment record was not found." }, { status: 404 });
    if (record.paystack_reference !== body.reference) {
      return NextResponse.json({ error: "The payment reference does not match this order." }, { status: 400 });
    }
    if (body.kind === "order") {
      const { data: store, error: storeError } = await supabase.from("stores").select("is_pro").eq("id", record.store_id).single();
      if (storeError) throw storeError;
      if (!store.is_pro) return NextResponse.json({ error: "Online checkout is available for Zazi Pro stores only." }, { status: 403 });
    }

    const verificationResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(body.reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      cache: "no-store"
    });
    if (!verificationResponse.ok) {
      return NextResponse.json({ error: "Paystack could not verify this payment. Please try again." }, { status: 502 });
    }
    const verification = await verificationResponse.json();
    const transaction = verification?.data;
    if (!verification?.status || transaction?.status !== "success" || transaction?.reference !== body.reference || transaction?.currency !== "NGN" || transaction?.amount !== Number(record.amount_ngn) * 100) {
      return NextResponse.json({ error: "Payment is not complete or the amount does not match." }, { status: 402 });
    }

    if (body.kind === "order") {
      const { error } = await supabase.from("orders").update({ status: "paid" })
        .eq("id", body.id).eq("paystack_reference", body.reference).eq("status", "pending");
      if (error) throw error;
    } else {
      const { error: paymentError } = await supabase.from("storefront_payments").update({
        status: "paid", paystack_reference: body.reference
      }).eq("id", body.id);
      if (paymentError) throw paymentError;
      const { error: storeError } = await supabase.from("stores").update({ is_pro: true }).eq("id", record.store_id);
      if (storeError) throw storeError;
    }
    return NextResponse.json({ verified: true });
  } catch (error) {
    console.error("Paystack verification failed:", error);
    return NextResponse.json({ error: "Could not complete payment verification. Please try again." }, { status: 500 });
  }
}
