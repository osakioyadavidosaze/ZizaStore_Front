import Link from "next/link";
import StorefrontClient from "@/components/StorefrontClient";
import { createClient } from "@/lib/supabase/server";
import { Product, Store } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function StorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return <main className="storefront-missing"><span className="brand-mark">z</span><h1>This storefront is getting ready.</h1><p>The shop owner needs to connect their store database first.</p><Link href="/">Meet Zazi Storefront <span>↗</span></Link></main>;
  }
  const supabase = await createClient();
  const { data: store, error } = await supabase.from("stores").select("*").eq("slug", slug).maybeSingle();
  if (error || !store) {
    return <main className="storefront-missing"><span className="brand-mark">z</span><h1>We can’t find that store.</h1><p>Double-check the link or head back to explore.</p><Link href="/">Explore Zazi Storefront <span>↗</span></Link></main>;
  }
  const { data: products, error: productError } = await supabase.from("products").select("*").eq("store_id", store.id).order("created_at", { ascending: false });
  if (productError) {
    return <main className="storefront-missing"><span className="brand-mark">z</span><h1>This store is taking a moment.</h1><p>Please try again shortly.</p><Link href="/">Back to Zazi Storefront <span>↗</span></Link></main>;
  }
  return <StorefrontClient store={store as Store} products={(products || []) as Product[]} />;
}
