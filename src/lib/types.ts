export type Store = {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  bio: string | null;
  location: string | null;
  whatsapp_number: string | null;
  delivery_fee_ngn: number;
  logo_url: string | null;
  banner_url: string | null;
  category: string | null;
  is_pro: boolean;
  accent_color: string;
};

export type Product = {
  id: string;
  store_id: string;
  name: string;
  price_ngn: number;
  compare_at_price_ngn: number | null;
  image_url: string | null;
  category: string | null;
  in_stock: boolean;
  description: string | null;
};

export type Order = {
  id: string;
  store_id: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_note: string | null;
  items: Array<{ product_id: string; name: string; quantity: number; price_ngn: number }>;
  total_ngn: number;
  status: "pending" | "paid" | "delivered";
  created_at: string;
};

export const formatNaira = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0
  }).format(amount);
