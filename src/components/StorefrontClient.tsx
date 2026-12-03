"use client";

import { CSSProperties, FormEvent, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, Minus, Plus, Search, ShoppingBag, ShoppingCart, Store as StoreIcon, Trash2, X } from "lucide-react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { createClient } from "@/lib/supabase/client";
import { formatNaira, Product, Store } from "@/lib/types";

declare global {
  interface Window {
    PaystackPop?: { setup: (options: Record<string, unknown>) => { openIframe: () => void } };
  }
}

const PAYSTACK_KEY =
  process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ||
  "pk_live_00739a786949d26ae21d52a34cc729c6da82c801";

type CartItem = { product: Product; quantity: number };

export default function StorefrontClient({ store, products }: { store: Store; products: Product[] }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = useState({ customer_name: "", customer_phone: "", delivery_address: "", delivery_note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [checkoutMethod, setCheckoutMethod] = useState<"whatsapp" | "paystack">("whatsapp");

  const categories = useMemo(() => ["All", ...new Set(products.map((product) => product.category).filter((value): value is string => Boolean(value)))], [products]);
  const filteredProducts = useMemo(() => products.filter((product) =>
    product.in_stock &&
    (category === "All" || product.category === category) &&
    `${product.name} ${product.description || ""} ${product.category || ""}`.toLowerCase().includes(search.toLowerCase())
  ), [products, category, search]);
  const cartCount = cart.reduce((total, item) => total + item.quantity, 0);
  const subtotal = cart.reduce((total, item) => total + item.product.price_ngn * item.quantity, 0);
  const total = subtotal + Number(store.delivery_fee_ngn || 0);

  function addToCart(product: Product) {
    setCart((items) => {
      const existing = items.find((item) => item.product.id === product.id);
      return existing
        ? items.map((item) => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
        : [...items, { product, quantity: 1 }];
    });
    setCartOpen(true);
    setError("");
  }

  function quantityChange(productId: string, change: number) {
    setCart((items) => items.map((item) => item.product.id === productId ? { ...item, quantity: item.quantity + change } : item).filter((item) => item.quantity > 0));
  }

  function loadPaystack() {
    return new Promise<void>((resolve, reject) => {
      if (window.PaystackPop) return resolve();
      const script = document.createElement("script");
      script.src = "https://js.paystack.co/v1/inline.js";
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Could not load Paystack. Please try again."));
      document.body.appendChild(script);
    });
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart.length) return;
    setBusy(true);
    setError("");
    let whatsappWindow: Window | null = null;
    let paystackOpened = false;
    try {
      const reference = checkoutMethod === "paystack" ? `zazi-order-${crypto.randomUUID()}` : null;
      const number = (store.whatsapp_number || "").replace(/\D/g, "");
      if (checkoutMethod === "whatsapp") {
        if (!number) throw new Error("This store hasn’t added a WhatsApp number yet. Please contact the seller.");
        whatsappWindow = window.open("about:blank", "_blank");
      }
      const orderId = crypto.randomUUID();
      const supabase = createClient();
      const { error: insertError } = await supabase.from("orders").insert({
        id: orderId,
        store_id: store.id,
        customer_name: customer.customer_name.trim(),
        customer_phone: customer.customer_phone.trim(),
        delivery_address: customer.delivery_address.trim(),
        delivery_note: customer.delivery_note.trim() || null,
        items: cart.map(({ product, quantity }) => ({ product_id: product.id, name: product.name, quantity, price_ngn: product.price_ngn })),
        total_ngn: total,
        status: "pending",
        paystack_reference: reference
      });
      if (insertError) throw insertError;

      if (checkoutMethod === "whatsapp") {
        const itemLines = cart.map(({ product, quantity }) => `• ${quantity} × ${product.name} — ${formatNaira(product.price_ngn * quantity)}`).join("\n");
        const message = `Hello ${store.name}! I'd like to place an order:\n\n${itemLines}\n\nSubtotal: ${formatNaira(subtotal)}\nDelivery: ${formatNaira(Number(store.delivery_fee_ngn || 0))}\nTotal: ${formatNaira(total)}\n\nName: ${customer.customer_name}\nPhone: ${customer.customer_phone}\nDelivery address: ${customer.delivery_address}${customer.delivery_note ? `\nNote: ${customer.delivery_note}` : ""}\n\nOrder ref: ${orderId.slice(0, 8)}`;
        if (whatsappWindow) whatsappWindow.location.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
        else window.location.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
        setCart([]);
        setComplete(true);
      } else {
        await loadPaystack();
        if (!window.PaystackPop) throw new Error("Paystack checkout is unavailable. Please try again.");
        const checkout = window.PaystackPop.setup({
          key: PAYSTACK_KEY,
          email: "billing@gmail.com",
          amount: total * 100,
          currency: "NGN",
          ref: reference,
          metadata: { order_id: orderId, store_id: store.id },
          callback: function (response: { reference: string }) {
            void (async () => {
              const verification = await fetch("/api/payments/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kind: "order", id: orderId, reference: response.reference })
              });
              const result = await verification.json();
              if (!verification.ok) {
                setError(result.error || "Payment could not be verified. Please contact the store with your payment reference.");
                setBusy(false);
                return;
              }
              setCart([]);
              setComplete(true);
              setBusy(false);
            })().catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : "Payment verification failed.");
              setBusy(false);
            });
          },
          onClose: function () { setBusy(false); }
        });
        checkout.openIframe();
        paystackOpened = true;
      }
    } catch (reason) {
      if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();
      setError(reason instanceof Error ? reason.message : "Could not place your order.");
    } finally {
      if (checkoutMethod === "whatsapp" || !paystackOpened) setBusy(false);
    }
  }

  return (
    <main className="storefront-page" style={{ "--store-accent": store.accent_color || "#10b981" } as CSSProperties}>
      <header className="storefront-nav"><Link className="storefront-brand" href="/"><span className="brand-mark">z</span><span>{store.slug}</span></Link><span className="store-nav-powered">A Zazi storefront</span><div className="store-nav-actions"><ThemeToggle /><button className="cart-button" onClick={() => setCartOpen(true)} aria-label={`Open cart, ${cartCount} items`}><ShoppingBag size={18} /><span>Bag</span>{cartCount > 0 && <b>{cartCount}</b>}</button></div></header>
      <section className="store-hero">
        <div className="store-cover" style={store.banner_url ? { backgroundImage: `linear-gradient(90deg,rgba(8,8,12,.44),rgba(8,8,12,.05)),url("${store.banner_url}")` } : undefined}>
          {!store.banner_url && <div className="cover-orb cover-orb-one" />}
          {!store.banner_url && <div className="cover-orb cover-orb-two" />}
          <div className="store-cover-label"><span>THE OFFICIAL STORE</span><span>✦ MADE WITH ZAZI</span></div>
        </div>
        <div className="store-profile">
          <div className="store-logo">{store.logo_url ? <img src={store.logo_url} alt={`${store.name} logo`} /> : <span>{store.name.slice(0, 1).toUpperCase()}</span>}</div>
          <div className="store-info"><div className="store-name-line"><h1>{store.name}</h1>{store.is_pro && <span className="verified-badge"><BadgeCheck size={14} fill="currentColor" /> Verified Pro</span>}</div><p>{store.bio || "A little something special, made just for you."}</p><div className="store-meta">{store.location && <span>⌖ {store.location}</span>}{store.category && <span>✦ {store.category}</span>}</div></div>
          <a className="store-share" href={`https://wa.me/${(store.whatsapp_number || "").replace(/\D/g, "")}`} target="_blank" rel="noreferrer">Say hello <ArrowRight size={15} /></a>
        </div>
      </section>
      <section className="store-products-section"><div className="store-products-heading"><div><p className="eyebrow">A FEW FAVOURITES</p><h2>Shop the collection</h2></div><label className="store-search"><Search size={16} /><input placeholder="Find something lovely…" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label></div>
        {categories.length > 1 && <div className="category-pills">{categories.map((item) => <button key={item} className={category === item ? "selected" : ""} onClick={() => setCategory(item)}>{item}</button>)}</div>}
        {filteredProducts.length ? <div className="store-product-grid">{filteredProducts.map((product) => <article className="store-product-card" key={product.id}><button className="product-card-image" onClick={() => addToCart(product)}>{product.image_url ? <img src={product.image_url} alt={product.name} /> : <span><StoreIcon size={28} /></span>}<span className="quick-add"><Plus size={16} /> Quick add</span>{product.compare_at_price_ngn && product.compare_at_price_ngn > product.price_ngn && <span className="sale-tag">ON SALE</span>}</button><div className="store-product-info"><span>{product.category || "JUST FOR YOU"}</span><h3>{product.name}</h3><div><strong>{formatNaira(product.price_ngn)}</strong>{product.compare_at_price_ngn && <del>{formatNaira(product.compare_at_price_ngn)}</del>}</div></div></article>)}</div> : <div className="store-empty"><Search size={22} /><p>{products.length ? "No products match that search." : "This store is adding its first products."}</p></div>}
      </section>
      <footer className="storefront-footer"><a href="https://ziza-link.vercel.app/"><span className="brand-mark">z</span> A little business goes a long way.</a><span>© {new Date().getFullYear()} {store.name}</span><a href="https://ziza-link.vercel.app/">Built with Zazi Storefront <ArrowRight size={13} /></a></footer>
      {cartOpen && <div className="cart-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}><aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title"><div className="cart-header"><div><span className="eyebrow">YOUR LITTLE BAG</span><h2 id="cart-title">Your cart <span>({cartCount})</span></h2></div><button className="icon-button" onClick={() => setCartOpen(false)} aria-label="Close cart"><X size={20} /></button></div>{complete ? <div className="checkout-success"><span><Check size={25} /></span><h3>You’re all set!</h3><p>{checkoutMethod === "whatsapp" ? "Your order is saved. WhatsApp is opening with your order details." : "Your payment is confirmed. The store will be in touch soon."}</p><button className="button button-primary full-width" onClick={() => { setComplete(false); setCartOpen(false); }}>Keep browsing <ArrowRight size={15} /></button></div> : <>{cart.length ? <><div className="cart-items">{cart.map(({ product, quantity }) => <article className="cart-item" key={product.id}><div className="cart-item-image">{product.image_url ? <img src={product.image_url} alt="" /> : <StoreIcon size={20} />}</div><div className="cart-item-details"><b>{product.name}</b><strong>{formatNaira(product.price_ngn * quantity)}</strong><div className="quantity-controls"><button onClick={() => quantityChange(product.id, -1)} aria-label="Decrease quantity"><Minus size={13} /></button><span>{quantity}</span><button onClick={() => quantityChange(product.id, 1)} aria-label="Increase quantity"><Plus size={13} /></button></div></div><button className="remove-item" onClick={() => setCart((items) => items.filter((item) => item.product.id !== product.id))} aria-label={`Remove ${product.name}`}><Trash2 size={15} /></button></article>)}</div><div className="cart-summary"><div><span>Subtotal</span><b>{formatNaira(subtotal)}</b></div><div><span>Delivery</span><b>{Number(store.delivery_fee_ngn) ? formatNaira(Number(store.delivery_fee_ngn)) : "At no extra cost"}</b></div><div className="cart-total"><span>Total</span><b>{formatNaira(total)}</b></div></div><form className="checkout-form" onSubmit={(event) => void submitOrder(event)}><p className="eyebrow">WHERE SHOULD WE SEND IT?</p><label>Your name<input required value={customer.customer_name} onChange={(event) => setCustomer({ ...customer, customer_name: event.target.value })} placeholder="What should we call you?" /></label><label>Phone number<input required type="tel" value={customer.customer_phone} onChange={(event) => setCustomer({ ...customer, customer_phone: event.target.value })} placeholder="+234 801 234 5678" /></label><label>Delivery address<textarea required rows={2} value={customer.delivery_address} onChange={(event) => setCustomer({ ...customer, delivery_address: event.target.value })} placeholder="Street, area, city…" /></label><label>Delivery note <span className="optional">(optional)</span><textarea rows={2} value={customer.delivery_note} onChange={(event) => setCustomer({ ...customer, delivery_note: event.target.value })} placeholder="Anything else we should know?" /></label>{store.is_pro && <div className="checkout-methods"><p>HOW WOULD YOU LIKE TO PAY?</p><label><input type="radio" name="payment" checked={checkoutMethod === "whatsapp"} onChange={() => setCheckoutMethod("whatsapp")} /> Order via WhatsApp</label><label><input type="radio" name="payment" checked={checkoutMethod === "paystack"} onChange={() => setCheckoutMethod("paystack")} /> Pay securely online <span>Paystack</span></label></div>}{error && <p className="form-error" role="alert">{error}</p>}<button className={`button ${checkoutMethod === "whatsapp" ? "button-whatsapp" : "button-primary"} full-width`} disabled={busy}>{busy ? "One moment…" : checkoutMethod === "whatsapp" ? "Place order on WhatsApp" : `Pay ${formatNaira(total)} now`} <ArrowRight size={16} /></button><p className="secure-note">Your details are only shared with {store.name} to fulfil your order.</p></form></> : <div className="cart-empty"><span><ShoppingCart size={23} /></span><h3>It’s a little empty in here.</h3><p>Go find something you love.</p><button className="button button-quiet" onClick={() => setCartOpen(false)}><ArrowLeft size={15} /> Keep browsing</button></div>}</>}</aside></div>}
    </main>
  );
}
