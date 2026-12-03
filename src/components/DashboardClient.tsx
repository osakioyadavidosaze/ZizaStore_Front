"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Box, Check, ChevronDown, Copy, ExternalLink, LayoutDashboard, LogOut, MapPin, Package, Plus, Settings, ShoppingBag, Sparkles, Trash2, Upload, X } from "lucide-react";
import Brand from "@/components/Brand";
import ThemeToggle from "@/components/ThemeToggle";
import UpgradeStorefrontModal from "@/components/UpgradeStorefrontModal";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { formatNaira, Order, Product, Store } from "@/lib/types";

type Section = "overview" | "products" | "orders" | "settings";
type ProductDraft = { name: string; price_ngn: string; compare_at_price_ngn: string; category: string; description: string; image_url: string; in_stock: boolean };
const emptyProduct: ProductDraft = { name: "", price_ngn: "", compare_at_price_ngn: "", category: "", description: "", image_url: "", in_stock: true };

export default function DashboardClient({ section }: { section: Section }) {
  const router = useRouter();
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [configError, setConfigError] = useState("");
  const [notice, setNotice] = useState("");
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [productDraft, setProductDraft] = useState<ProductDraft>(emptyProduct);
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [settings, setSettings] = useState({ name: "", slug: "", bio: "", location: "", whatsapp_number: "", delivery_fee_ngn: "0", category: "", accent_color: "#10b981" });

  const loadData = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setConfigError("Connect Supabase to manage your store. Copy .env.example to .env.local and add your project URL and public anon key.");
      setLoading(false);
      return;
    }
    try {
      const supabase = createClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        router.replace("/login");
        return;
      }
      let { data: storeData, error: storeError } = await supabase.from("stores").select("*").eq("owner_id", user.id).maybeSingle();
      if (storeError) throw storeError;
      if (!storeData) {
        const handle = String(user.user_metadata.handle || user.email?.split("@")[0] || "my-store").toLowerCase().replace(/[^a-z0-9-]/g, "-");
        const { data, error } = await supabase.from("stores").insert({ owner_id: user.id, name: String(user.user_metadata.store_name || "My Store"), slug: handle }).select("*").single();
        if (error) throw error;
        storeData = data;
      }
      setStore(storeData as Store);
      setSettings({
        name: storeData.name || "", slug: storeData.slug || "", bio: storeData.bio || "", location: storeData.location || "",
        whatsapp_number: storeData.whatsapp_number || "", delivery_fee_ngn: String(storeData.delivery_fee_ngn || 0),
        category: storeData.category || "", accent_color: storeData.accent_color || "#10b981"
      });
      const [productResult, orderResult] = await Promise.all([
        supabase.from("products").select("*").eq("store_id", storeData.id).order("created_at", { ascending: false }),
        supabase.from("orders").select("*").eq("store_id", storeData.id).order("created_at", { ascending: false })
      ]);
      if (productResult.error) throw productResult.error;
      if (orderResult.error) throw orderResult.error;
      setProducts((productResult.data || []) as Product[]);
      setOrders((orderResult.data || []) as Order[]);
    } catch (reason) {
      setConfigError(reason instanceof Error ? reason.message : "Could not load your store.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void loadData(); }, [loadData]);

  const revenue = useMemo(() => orders.filter((order) => order.status === "paid" || order.status === "delivered").reduce((sum, order) => sum + Number(order.total_ngn), 0), [orders]);
  const storeUrl = typeof window !== "undefined" && store ? `${window.location.origin}/s/${store.slug}` : "";

  async function uploadFile(file: File, folder: "products" | "stores") {
    if (!store) throw new Error("Store is not ready.");
    const supabase = createClient();
    const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${store.id}/${folder}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const { error } = await supabase.storage.from("storefront-media").upload(path, file, { upsert: false, contentType: file.type });
    if (error) throw error;
    const { data } = supabase.storage.from("storefront-media").getPublicUrl(path);
    return data.publicUrl;
  }

  async function productImageChanged(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setSaving(true);
    try {
      const image_url = await uploadFile(file, "products");
      setProductDraft((draft) => ({ ...draft, image_url }));
      setNotice("Product image uploaded.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Image upload failed.");
    } finally {
      setSaving(false);
      event.target.value = "";
    }
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store) return;
    if (!editingProduct && products.length >= 8 && !store.is_pro) {
      setShowUpgrade(true);
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const supabase = createClient();
      const product = {
        store_id: store.id, name: productDraft.name.trim(), price_ngn: Number(productDraft.price_ngn),
        compare_at_price_ngn: productDraft.compare_at_price_ngn ? Number(productDraft.compare_at_price_ngn) : null,
        category: productDraft.category.trim() || null, description: productDraft.description.trim() || null,
        image_url: productDraft.image_url || null, in_stock: productDraft.in_stock
      };
      const result = editingProduct
        ? await supabase.from("products").update(product).eq("id", editingProduct)
        : await supabase.from("products").insert(product);
      if (result.error) throw result.error;
      setProductDraft(emptyProduct);
      setEditingProduct(null);
      setProductFormOpen(false);
      await loadData();
      setNotice(editingProduct ? "Product updated." : "Product added to your store.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not save product.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(id: string) {
    if (!confirm("Delete this product? This can’t be undone.")) return;
    const { error } = await createClient().from("products").delete().eq("id", id);
    if (error) setNotice(error.message);
    else { setProducts((items) => items.filter((item) => item.id !== id)); setNotice("Product deleted."); }
  }

  async function toggleStock(product: Product) {
    const { error } = await createClient().from("products").update({ in_stock: !product.in_stock }).eq("id", product.id);
    if (error) setNotice(error.message);
    else setProducts((items) => items.map((item) => item.id === product.id ? { ...item, in_stock: !item.in_stock } : item));
  }

  async function updateOrder(id: string, status: Order["status"]) {
    const { error } = await createClient().from("orders").update({ status }).eq("id", id);
    if (error) setNotice(error.message);
    else setOrders((items) => items.map((order) => order.id === id ? { ...order, status } : order));
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store) return;
    setSaving(true);
    setNotice("");
    try {
      const { data, error } = await createClient().from("stores").update({
        name: settings.name.trim(), slug: settings.slug.trim().toLowerCase(), bio: settings.bio.trim() || null,
        location: settings.location.trim() || null, whatsapp_number: settings.whatsapp_number.trim() || null,
        delivery_fee_ngn: Number(settings.delivery_fee_ngn) || 0, category: settings.category.trim() || null,
        accent_color: settings.accent_color
      }).eq("id", store.id).select("*").single();
      if (error) throw error;
      setStore(data as Store);
      setNotice("Store settings saved.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not save settings.");
    } finally { setSaving(false); }
  }

  async function uploadStoreImage(event: ChangeEvent<HTMLInputElement>, field: "logo_url" | "banner_url") {
    const file = event.target.files?.[0];
    if (!file || !store) return;
    setSaving(true);
    try {
      const url = await uploadFile(file, "stores");
      const { data, error } = await createClient().from("stores").update({ [field]: url }).eq("id", store.id).select("*").single();
      if (error) throw error;
      setStore(data as Store);
      setNotice(field === "logo_url" ? "Logo uploaded." : "Banner uploaded.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Image upload failed.");
    } finally { setSaving(false); event.target.value = ""; }
  }

  async function copyStoreLink() {
    if (!storeUrl) return;
    await navigator.clipboard.writeText(storeUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function downloadQr() {
    if (!storeUrl) return;
    const url = await QRCode.toDataURL(storeUrl, { width: 640, margin: 2, color: { dark: "#09090b", light: "#ffffff" } });
    const link = document.createElement("a");
    link.href = url; link.download = `${store?.slug}-store-qr.png`; link.click();
  }

  async function signOut() {
    const { error } = await createClient().auth.signOut();
    if (error) setNotice(error.message);
    else router.push("/login");
  }

  function startEdit(product: Product) {
    setEditingProduct(product.id);
    setProductDraft({
      name: product.name, price_ngn: String(product.price_ngn), compare_at_price_ngn: product.compare_at_price_ngn ? String(product.compare_at_price_ngn) : "",
      category: product.category || "", description: product.description || "", image_url: product.image_url || "", in_stock: product.in_stock
    });
    setProductFormOpen(true);
  }

  const titles: Record<Section, string> = { overview: "Overview", products: "Products", orders: "Orders", settings: "Store settings" };
  const nav = [
    { key: "overview", label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { key: "products", label: "Products", href: "/dashboard/products", icon: Package },
    { key: "orders", label: "Orders", href: "/dashboard/orders", icon: ShoppingBag },
    { key: "settings", label: "Store settings", href: "/dashboard/settings", icon: Settings }
  ] as const;

  if (loading) return <div className="loading-screen"><span className="spinner" /> Loading your storefront…</div>;
  if (configError) return <main className="config-screen"><Brand /><div className="config-card"><span className="feature-icon emerald"><Settings /></span><h1>One quick setup step.</h1><p>{configError}</p><Link className="button button-primary" href="/login">Back to sign in</Link></div></main>;
  if (!store) return null;

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <Brand href="/dashboard" />
        <div className="sidebar-store"><span className="store-avatar">{store.name.slice(0, 1).toUpperCase()}</span><span><b>{store.name}</b><small>Free plan</small></span><ChevronDown size={15} /></div>
        <p className="sidebar-label">WORKSPACE</p>
        <nav className="side-nav">{nav.map(({ key, label, href, icon: Icon }) => <Link key={key} href={href} className={section === key ? "active" : ""}><Icon size={18} />{label}{key === "orders" && orders.filter((order) => order.status === "pending").length > 0 && <span className="nav-count">{orders.filter((order) => order.status === "pending").length}</span>}</Link>)}</nav>
        <div className="sidebar-bottom"><button className="sidebar-store-link" onClick={() => window.open(`/s/${store.slug}`, "_blank")}><ExternalLink size={16} /> View your store</button><div className="sidebar-user"><span className="user-avatar">Z</span><span><b>Your account</b><small>Vendor</small></span><button aria-label="Sign out" onClick={() => void signOut()}><LogOut size={16} /></button></div></div>
      </aside>
      <main className="dashboard-main">
        <header className="dashboard-topbar"><div><p className="breadcrumb">MY STORE <span>/</span> {titles[section].toUpperCase()}</p><h1>{titles[section]}</h1></div><div className="topbar-actions"><ThemeToggle /><a className="button button-quiet button-small" href={`/s/${store.slug}`} target="_blank" rel="noreferrer">View storefront <ArrowUpRight size={15} /></a></div></header>
        {notice && <div className="dashboard-notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {section === "overview" && <section className="dashboard-content">
          <div className="welcome-row"><div><p className="muted">Here’s how your store is doing today.</p></div><button className="button button-primary" onClick={() => { setProductFormOpen(true); setEditingProduct(null); setProductDraft(emptyProduct); }}><Plus size={16} /> Add a product</button></div>
          <div className="store-share-card"><div className="share-store-art"><div className="share-mini-logo">{store.name.slice(0, 1).toUpperCase()}</div><span className="share-spark">✦</span></div><div className="share-copy"><span className="eyebrow">YOUR STORE IS LIVE</span><h2>{store.name} {store.is_pro && <BadgeCheck size={18} className="verified-icon" fill="currentColor" />}</h2><p>Share your store with the world and let the orders roll in.</p><div className="share-url"><span>{storeUrl}</span><button onClick={() => void copyStoreLink()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied!" : "Copy link"}</button></div></div><div className="qr-box"><div className="qr-placeholder"><div className="qr-grid"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div></div><button onClick={() => void downloadQr()}><ArrowDownToLine size={14} /> Download QR</button></div></div>
          <div className="stats-grid"><article className="stat-card"><span>Total orders</span><div><strong>{orders.length}</strong><span className="stat-icon violet"><ShoppingBag size={18} /></span></div><small>{orders.filter((order) => order.status === "pending").length} awaiting action</small></article><article className="stat-card"><span>Total revenue</span><div><strong>{formatNaira(revenue)}</strong><span className="stat-icon emerald"><ArrowUpRight size={18} /></span></div><small>From paid orders</small></article><article className="stat-card"><span>Active products</span><div><strong>{products.length}</strong><span className="stat-icon amber"><Box size={18} /></span></div><small>{products.filter((item) => item.in_stock).length} in stock</small></article></div>
          <div className="dashboard-lower"><article className="panel recent-orders"><div className="panel-heading"><div><h3>Recent orders</h3><p>Your latest customer activity.</p></div><Link href="/dashboard/orders">View all <ArrowRight size={14} /></Link></div>{orders.slice(0, 4).length ? orders.slice(0, 4).map((order) => <div className="order-list-row" key={order.id}><span className="order-avatar">{order.customer_name.slice(0, 1).toUpperCase()}</span><span className="order-person"><b>{order.customer_name}</b><small>{new Date(order.created_at).toLocaleDateString("en-NG")}</small></span><span className={`status-pill ${order.status}`}>{order.status}</span><strong>{formatNaira(order.total_ngn)}</strong></div>) : <div className="empty-inline"><ShoppingBag size={22} /><span>Your first order will show up here.</span></div>}</article><article className="upgrade-card"><span className="plan-icon"><Sparkles size={18} /></span><p className="eyebrow">READY FOR MORE?</p><h3>Make room to grow.</h3><p>Unlock unlimited products, a verified badge, and online checkout.</p><button className="button button-primary full-width" onClick={() => setShowUpgrade(true)}>Explore Zazi Pro <ArrowRight size={15} /></button></article></div>
        </section>}
        {section === "products" && <section className="dashboard-content">
          <div className="page-toolbar"><div><p className="muted">{products.length} of {store.is_pro ? "unlimited" : "8"} products · {products.filter((product) => product.in_stock).length} in stock</p></div><button className="button button-primary" onClick={() => { setEditingProduct(null); setProductDraft(emptyProduct); setProductFormOpen(true); }}><Plus size={16} /> Add product</button></div>
          {!store.is_pro && <div className="limit-banner"><Sparkles size={17} /><span><b>{Math.max(0, 8 - products.length)} free product slots left.</b> Upgrade to Pro for unlimited products.</span><button onClick={() => setShowUpgrade(true)}>See Pro <ArrowRight size={14} /></button></div>}
          <div className="product-table panel">{products.length ? products.map((product) => <article className="product-row" key={product.id}><div className="product-thumb">{product.image_url ? <img src={product.image_url} alt="" /> : <Package size={20} />}</div><div className="product-details"><b>{product.name}</b><small>{product.category || "Uncategorized"}</small></div><strong>{formatNaira(product.price_ngn)}</strong><button className={`stock-toggle ${product.in_stock ? "stock-on" : ""}`} onClick={() => void toggleStock(product)}><span />{product.in_stock ? "In stock" : "Sold out"}</button><button className="row-action" onClick={() => startEdit(product)}>Edit</button><button className="row-action danger" onClick={() => void deleteProduct(product.id)} aria-label={`Delete ${product.name}`}><Trash2 size={16} /></button></article>) : <div className="empty-state"><Package size={30} /><h3>Your shelves are waiting.</h3><p>Add your first product and make your store yours.</p><button className="button button-primary" onClick={() => setProductFormOpen(true)}><Plus size={16} /> Add your first product</button></div>}</div>
          {productFormOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setProductFormOpen(false); }}><form className="edit-modal" onSubmit={(event) => void saveProduct(event)}><button type="button" className="icon-button modal-close" onClick={() => setProductFormOpen(false)} aria-label="Close"><X size={18} /></button><h2>{editingProduct ? "Edit product" : "Add a product"}</h2><p className="muted">The details your customers need to fall in love.</p><label>Product name<input required value={productDraft.name} onChange={(event) => setProductDraft({ ...productDraft, name: event.target.value })} placeholder="e.g. Sunday Studio tote" /></label><div className="two-fields"><label>Price (₦)<input required type="number" min="0" step="1" value={productDraft.price_ngn} onChange={(event) => setProductDraft({ ...productDraft, price_ngn: event.target.value })} /></label><label>Compare at (₦)<input type="number" min="0" step="1" value={productDraft.compare_at_price_ngn} onChange={(event) => setProductDraft({ ...productDraft, compare_at_price_ngn: event.target.value })} /></label></div><label>Category<input value={productDraft.category} onChange={(event) => setProductDraft({ ...productDraft, category: event.target.value })} placeholder="Accessories" /></label><label>Description<textarea rows={3} value={productDraft.description} onChange={(event) => setProductDraft({ ...productDraft, description: event.target.value })} placeholder="Tell your customers a little more…" /></label><label className="upload-field"><Upload size={18} /><span>{productDraft.image_url ? "Image uploaded — choose another" : "Upload product image"}</span><input type="file" accept="image/*" onChange={(event) => void productImageChanged(event)} /></label>{productDraft.image_url && <img className="uploaded-preview" src={productDraft.image_url} alt="Product preview" />}<label className="checkbox-row"><input type="checkbox" checked={productDraft.in_stock} onChange={(event) => setProductDraft({ ...productDraft, in_stock: event.target.checked })} /> Available to order</label><button className="button button-primary full-width" disabled={saving}>{saving ? "Saving…" : editingProduct ? "Save changes" : "Add product"} <ArrowRight size={16} /></button></form></div>}
        </section>}
        {section === "orders" && <section className="dashboard-content"><div className="page-toolbar"><p className="muted">{orders.length} orders total</p></div><div className="orders-table panel">{orders.length ? orders.map((order) => <article className="vendor-order" key={order.id}><div className="vendor-order-head"><div className="order-person"><b>{order.customer_name}</b><small>{new Date(order.created_at).toLocaleString("en-NG")}</small></div><span className={`status-pill ${order.status}`}>{order.status}</span></div><div className="order-contact"><span>{order.customer_phone}</span><span><MapPin size={14} />{order.delivery_address}</span></div><div className="order-items">{(order.items || []).map((item, index) => <span key={`${item.product_id}-${index}`}>{item.quantity} × {item.name}</span>)}</div>{order.delivery_note && <p className="delivery-note">Note: {order.delivery_note}</p>}<div className="vendor-order-foot"><strong>{formatNaira(order.total_ngn)}</strong><div><label className="order-status-select">Update status<select value={order.status} onChange={(event) => void updateOrder(order.id, event.target.value as Order["status"])}><option value="pending">Pending</option><option value="paid">Paid</option><option value="delivered">Delivered</option></select></label><a className="button button-small button-quiet" href={`https://ziza-pay.vercel.app?name=${encodeURIComponent(order.customer_name)}&amount=${encodeURIComponent(order.total_ngn)}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Issue receipt in ZaziPay</a></div></div></article>) : <div className="empty-state"><ShoppingBag size={30} /><h3>No orders just yet.</h3><p>When someone places an order, you’ll find it here.</p><a className="button button-quiet" href={`/s/${store.slug}`} target="_blank" rel="noreferrer">Preview your store <ArrowUpRight size={15} /></a></div>}</div></section>}
        {section === "settings" && <section className="dashboard-content settings-content"><form className="panel settings-panel" onSubmit={(event) => void saveSettings(event)}><div className="panel-heading"><div><h3>Your storefront details</h3><p>Make your shop feel like home.</p></div><button type="submit" className="button button-primary button-small" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div><div className="store-image-settings"><label className="banner-upload" style={store.banner_url ? { backgroundImage: `linear-gradient(90deg,rgba(0,0,0,.25),rgba(0,0,0,.05)),url("${store.banner_url}")` } : undefined}><Upload size={17} /><span>{store.banner_url ? "Change cover image" : "Upload cover image"}</span><input type="file" accept="image/*" onChange={(event) => void uploadStoreImage(event, "banner_url")} /></label><label className="logo-upload">{store.logo_url ? <img src={store.logo_url} alt="Store logo" /> : <span>{store.name.slice(0, 1).toUpperCase()}</span>}<i><Upload size={13} /></i><input type="file" accept="image/*" onChange={(event) => void uploadStoreImage(event, "logo_url")} /></label></div><div className="two-fields"><label>Store name<input required value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} /></label><label>Store handle<div className="input-wrap handle-input"><span>zazi.store/</span><input required pattern="[a-zA-Z0-9][a-zA-Z0-9-]{1,28}[a-zA-Z0-9]" value={settings.slug} onChange={(event) => setSettings({ ...settings, slug: event.target.value })} /></div></label></div><label>About your store<textarea rows={3} maxLength={300} value={settings.bio} onChange={(event) => setSettings({ ...settings, bio: event.target.value })} placeholder="A few words about what makes your brand special…" /></label><div className="two-fields"><label>WhatsApp number<input type="tel" value={settings.whatsapp_number} onChange={(event) => setSettings({ ...settings, whatsapp_number: event.target.value })} placeholder="234 801 234 5678" /></label><label>Location<input value={settings.location} onChange={(event) => setSettings({ ...settings, location: event.target.value })} placeholder="Lagos, Nigeria" /></label></div><div className="two-fields"><label>Store category<input value={settings.category} onChange={(event) => setSettings({ ...settings, category: event.target.value })} placeholder="Fashion & accessories" /></label><label>Delivery fee (₦)<input type="number" min="0" value={settings.delivery_fee_ngn} onChange={(event) => setSettings({ ...settings, delivery_fee_ngn: event.target.value })} /></label></div>        <label>Accent colour<div className="accent-picker"><input type="color" disabled={!store.is_pro} value={settings.accent_color} onChange={(event) => setSettings({ ...settings, accent_color: event.target.value })} /><span>{settings.accent_color}</span>{!store.is_pro && <button type="button" onClick={() => setShowUpgrade(true)}>Unlock more colours with Pro</button>}</div></label></form><aside className="settings-side"><article className="panel"><h3>Your plan</h3><p>{store.is_pro ? "Zazi Pro" : "Free plan"}</p><span className="muted">{store.is_pro ? "All the room you need to grow." : "Up to 8 products, with WhatsApp checkout."}</span>{!store.is_pro && <button className="button button-primary full-width" onClick={() => setShowUpgrade(true)}>Upgrade to Pro <ArrowRight size={15} /></button>}</article><article className="panel setting-tip"><Sparkles size={19} /><h3>A little tip</h3><p>A great cover photo and a clear description make your store feel instantly more you.</p></article></aside></section>}
      </main>
      {showUpgrade && <UpgradeStorefrontModal storeId={store.id} onClose={() => setShowUpgrade(false)} />}
    </div>
  );
}
