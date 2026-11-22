-- Chery Sales Admin / MOS Amplas
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null default 'sales' check (role in ('admin','sales_manager','sales_admin','sales')),
  created_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  nik text,
  birth_place text,
  birth_date date,
  occupation text,
  address text,
  phone text,
  email text,
  sales_name text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  model text, variant text, color text, year text, vin text, engine_no text, spk_no text,
  created_at timestamptz not null default now()
);
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  price numeric(16,2), discount numeric(16,2), down_payment numeric(16,2),
  payment_method text, leasing text, receipt_no text,
  created_at timestamptz not null default now()
);
create table if not exists public.document_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  document_key text not null unique,
  file_path text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.generated_documents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  template_id uuid references public.document_templates(id) on delete set null,
  file_path text,
  generated_by uuid references auth.users(id),
  generated_at timestamptz not null default now()
);

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.vehicles enable row level security;
alter table public.payments enable row level security;
alter table public.document_templates enable row level security;
alter table public.generated_documents enable row level security;

create policy "profiles read own or manager" on public.profiles for select to authenticated
using (id = auth.uid() or public.current_role() in ('admin','sales_manager','sales_admin'));
create policy "customers read authenticated" on public.customers for select to authenticated using (true);
create policy "customers insert authenticated" on public.customers for insert to authenticated with check (true);
create policy "customers update authenticated" on public.customers for update to authenticated using (public.current_role() in ('admin','sales_manager','sales_admin') or created_by = auth.uid());
create policy "customers delete admin" on public.customers for delete to authenticated using (public.current_role() in ('admin','sales_manager'));
create policy "vehicles read authenticated" on public.vehicles for select to authenticated using (true);
create policy "vehicles insert authenticated" on public.vehicles for insert to authenticated with check (true);
create policy "vehicles update admin staff" on public.vehicles for update to authenticated using (public.current_role() in ('admin','sales_manager','sales_admin'));
create policy "vehicles delete admin" on public.vehicles for delete to authenticated using (public.current_role() in ('admin','sales_manager'));
create policy "payments read authenticated" on public.payments for select to authenticated using (true);
create policy "payments insert authenticated" on public.payments for insert to authenticated with check (true);
create policy "payments update staff" on public.payments for update to authenticated using (public.current_role() in ('admin','sales_manager','sales_admin'));
create policy "payments delete admin" on public.payments for delete to authenticated using (public.current_role() in ('admin','sales_manager'));
create policy "templates read authenticated" on public.document_templates for select to authenticated using (true);
create policy "templates manage admin" on public.document_templates for all to authenticated using (public.current_role() = 'admin') with check (public.current_role() = 'admin');
create policy "generated docs read authenticated" on public.generated_documents for select to authenticated using (true);
create policy "generated docs insert authenticated" on public.generated_documents for insert to authenticated with check (true);

-- Trigger updated_at
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists customers_updated_at on public.customers;
create trigger customers_updated_at before update on public.customers for each row execute function public.set_updated_at();

-- Catatan: buat user melalui Authentication > Users, lalu buat baris profiles dengan id yang sama.
-- Untuk produksi, verifikasi role dan kebijakan RLS oleh administrator teknis sebelum mengundang seluruh sales.
