"use client";

import { useState } from "react";
import { Check, Crown, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatNaira } from "@/lib/types";

declare global {
  interface Window {
    PaystackPop?: { setup: (options: Record<string, unknown>) => { openIframe: () => void } };
  }
}

const PAYSTACK_KEY =
  process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ||
  "pk_live_00739a786949d26ae21d52a34cc729c6da82c801";

export default function UpgradeStorefrontModal({ storeId, onClose }: { storeId: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upgrade(plan: "monthly" | "yearly") {
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Please sign in again to upgrade your store.");

      const amount = plan === "monthly" ? 2500 : 22000;
      const reference = `zazi-pro-${crypto.randomUUID()}`;
      const { data: payment, error: paymentError } = await supabase
        .from("storefront_payments")
        .insert({ store_id: storeId, owner_id: user.id, amount_ngn: amount, plan, status: "pending", paystack_reference: reference })
        .select("id")
        .single();
      if (paymentError) throw paymentError;

      const loadPaystack = () =>
        new Promise<void>((resolve, reject) => {
          if (window.PaystackPop) return resolve();
          const script = document.createElement("script");
          script.src = "https://js.paystack.co/v1/inline.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Could not load Paystack. Please try again."));
          document.body.appendChild(script);
        });
      await loadPaystack();
      if (!window.PaystackPop) throw new Error("Paystack checkout is unavailable. Please try again.");
      const checkout = window.PaystackPop.setup({
        key: PAYSTACK_KEY,
        email: user.email || "billing@gmail.com",
        amount: amount * 100,
        currency: "NGN",
        ref: reference,
        callback: function (response: { reference: string }) {
          void (async () => {
            const verification = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "pro", id: payment.id, reference: response.reference })
            });
            const result = await verification.json();
            if (!verification.ok) {
              setError(result.error || "Payment completed, but activation needs support. Please contact us with your payment reference.");
              setBusy(false);
              return;
            }
            setBusy(false);
            onClose();
            window.location.reload();
          })().catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : "Payment verification failed.");
            setBusy(false);
          });
        },
        onClose: function () {
          setBusy(false);
        }
      });
      checkout.openIframe();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start checkout.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="upgrade-modal" role="dialog" aria-modal="true" aria-labelledby="upgrade-title">
        <button className="icon-button modal-close" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <span className="plan-icon"><Crown size={24} /></span>
        <p className="eyebrow">LEVEL UP YOUR BUSINESS</p>
        <h2 id="upgrade-title">Meet Zazi Storefront Pro</h2>
        <p className="muted">Everything you need to grow a brand people trust.</p>
        <ul className="feature-list">
          {["Unlimited products", "Verified Pro store badge", "Custom accent themes", "Online Paystack checkout"].map((item) =>
            <li key={item}><Check size={16} />{item}</li>
          )}
        </ul>
        {error && <p className="form-error">{error}</p>}
        <div className="plan-grid">
          <button type="button" disabled={busy} onClick={() => void upgrade("monthly")} className="plan-card">
            <span>Monthly</span><strong>{formatNaira(2500)}</strong><small>per month</small>
          </button>
          <button type="button" disabled={busy} onClick={() => void upgrade("yearly")} className="plan-card plan-featured">
            <span>Yearly <i>Save 27%</i></span><strong>{formatNaira(22000)}</strong><small>per year</small>
          </button>
        </div>
        {busy && <p className="muted center">Preparing secure checkout…</p>}
      </section>
    </div>
  );
}
