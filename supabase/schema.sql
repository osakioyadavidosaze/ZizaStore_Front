create extension if not exists pgcrypto;

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  bio text,
  location text,
  whatsapp_number text,
  delivery_fee_ngn integer not null default 0 check (delivery_fee_ngn >= 0),
  logo_url text,
  banner_url text,
  category text,
  is_pro boolean not null default false,
  accent_color text not null default '#10b981',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  price_ngn integer not null check (price_ngn >= 0),
  compare_at_price_ngn integer check (compare_at_price_ngn is null or compare_at_price_ngn >= 0),
  image_url text,
  category text,
  in_stock boolean not null default true,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  delivery_note text,
  items jsonb not null default '[]'::jsonb,
  total_ngn integer not null check (total_ngn >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'delivered')),
  paystack_reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.storefront_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  amount_ngn integer not null check (
    (plan = 'monthly' and amount_ngn = 2500)
    or (plan = 'yearly' and amount_ngn = 22000)
  ),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  paystack_reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_store_id_created_at_idx on public.products (store_id, created_at desc);
create index if not exists orders_store_id_created_at_idx on public.orders (store_id, created_at desc);
create index if not exists storefront_payments_owner_id_idx on public.storefront_payments (owner_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists stores_set_updated_at on public.stores;
create trigger stores_set_updated_at before update on public.stores
for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at before update on public.orders
for each row execute function public.set_updated_at();

drop trigger if exists storefront_payments_set_updated_at on public.storefront_payments;
create trigger storefront_payments_set_updated_at before update on public.storefront_payments
for each row execute function public.set_updated_at();

create or replace function public.create_store_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_handle text;
  requested_name text;
begin
  requested_handle := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'handle', ''), '[^a-z0-9-]', '-', 'g'));
  requested_handle := trim(both '-' from requested_handle);
  if length(requested_handle) < 3 then
    requested_handle := 'store-' || substring(new.id::text, 1, 8);
  end if;
  requested_handle := substring(requested_handle, 1, 30);
  if exists (select 1 from public.stores s where s.slug = requested_handle) then
    requested_handle := substring(requested_handle, 1, 24) || '-' || substring(new.id::text, 1, 5);
  end if;
  requested_name := coalesce(nullif(trim(new.raw_user_meta_data->>'store_name'), ''), initcap(replace(requested_handle, '-', ' ')));

  insert into public.stores (owner_id, name, slug)
  values (new.id, requested_name, requested_handle)
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_store on auth.users;
create trigger on_auth_user_created_store
after insert on auth.users
for each row execute function public.create_store_for_new_user();

create or replace function public.protect_store_pro_status()
returns trigger
language plpgsql
as $$
begin
  if new.is_pro is distinct from old.is_pro and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Store plan changes must be verified by the payment service';
  end if;
  if not old.is_pro and new.accent_color is distinct from old.accent_color
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Custom accent colours are available with Zazi Pro';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_store_pro_status_trigger on public.stores;
create trigger protect_store_pro_status_trigger before update on public.stores
for each row execute function public.protect_store_pro_status();

create or replace function public.enforce_free_product_limit()
returns trigger
language plpgsql
as $$
declare
  product_count integer;
  store_is_pro boolean;
begin
  if tg_op = 'UPDATE' and new.store_id = old.store_id then
    return new;
  end if;
  select s.is_pro into store_is_pro from public.stores s where s.id = new.store_id for update;
  if store_is_pro then
    return new;
  end if;
  select count(*) into product_count from public.products p where p.store_id = new.store_id;
  if product_count >= 8 then
    raise exception 'Free stores can have up to 8 products. Upgrade to Zazi Pro for unlimited products.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_free_product_limit_trigger on public.products;
create trigger enforce_free_product_limit_trigger before insert or update of store_id on public.products
for each row execute function public.enforce_free_product_limit();

alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.storefront_payments enable row level security;

drop policy if exists "Public can view storefronts" on public.stores;
create policy "Public can view storefronts" on public.stores
for select using (true);

drop policy if exists "Owners can create their store" on public.stores;
create policy "Owners can create their store" on public.stores
for insert with check (auth.uid() = owner_id and is_pro = false and accent_color = '#10b981');

drop policy if exists "Owners can update their store" on public.stores;
create policy "Owners can update their store" on public.stores
for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "Public can view products" on public.products;
create policy "Public can view products" on public.products
for select using (true);

drop policy if exists "Owners can add products" on public.products;
create policy "Owners can add products" on public.products
for insert with check (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
));

drop policy if exists "Owners can update products" on public.products;
create policy "Owners can update products" on public.products
for update using (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
)) with check (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
));

drop policy if exists "Owners can delete products" on public.products;
create policy "Owners can delete products" on public.products
for delete using (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
));

drop policy if exists "Customers can create pending orders" on public.orders;
create policy "Customers can create pending orders" on public.orders
for insert with check (
  status = 'pending'
  and exists (select 1 from public.stores s where s.id = store_id)
);

drop policy if exists "Owners can view their orders" on public.orders;
create policy "Owners can view their orders" on public.orders
for select using (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
));

drop policy if exists "Owners can update their orders" on public.orders;
create policy "Owners can update their orders" on public.orders
for update using (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
)) with check (exists (
  select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()
));

drop policy if exists "Owners can view their storefront payments" on public.storefront_payments;
create policy "Owners can view their storefront payments" on public.storefront_payments
for select using (auth.uid() = owner_id);

drop policy if exists "Owners can create their storefront payments" on public.storefront_payments;
create policy "Owners can create their storefront payments" on public.storefront_payments
for insert with check (
  auth.uid() = owner_id
  and status = 'pending'
  and exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
);

grant select on public.stores, public.products to anon, authenticated;
grant insert, update on public.stores to authenticated;
grant insert, update, delete on public.products to authenticated;
grant insert on public.orders to anon;
grant select, insert, update on public.orders to authenticated;
grant select, insert on public.storefront_payments to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('storefront-media', 'storefront-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view storefront media" on storage.objects;
create policy "Public can view storefront media" on storage.objects
for select using (bucket_id = 'storefront-media');

drop policy if exists "Store owners can upload media" on storage.objects;
create policy "Store owners can upload media" on storage.objects
for insert with check (
  bucket_id = 'storefront-media'
  and exists (
    select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1]
      and s.owner_id = auth.uid()
  )
);

drop policy if exists "Store owners can update media" on storage.objects;
create policy "Store owners can update media" on storage.objects
for update using (
  bucket_id = 'storefront-media'
  and exists (
    select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1]
      and s.owner_id = auth.uid()
  )
);

drop policy if exists "Store owners can delete media" on storage.objects;
create policy "Store owners can delete media" on storage.objects
for delete using (
  bucket_id = 'storefront-media'
  and exists (
    select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1]
      and s.owner_id = auth.uid()
  )
);

grant select, insert, update, delete on storage.objects to anon, authenticated;
