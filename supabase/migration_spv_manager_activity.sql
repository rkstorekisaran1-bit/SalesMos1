-- Migration: Hierarki SPV (sales_manager), Manager (manager), dan Log Aktivitas Sales
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.

begin;

-- 1. Tambah kolom reports_to pada profiles (menghubungkan Sales -> SPV)
alter table public.profiles
  add column if not exists reports_to uuid references auth.users(id);

create index if not exists idx_profiles_reports_to on public.profiles(reports_to);

-- 2. Perbarui constraint role agar mendukung role 'manager' (lihat semua SPV & Sales)
--    dan 'sales_manager' sebagai SPV (lihat kelompok sales di bawahnya)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'manager', 'sales_manager', 'sales_admin', 'sales'));

-- 3. Fungsi helper akses tim (SPV hanya lihat timnya; Manager/Admin lihat semua)
create or replace function public.can_view_sales_user(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_role() in ('admin', 'manager', 'sales_admin')
    or target_user_id = auth.uid()
    or (
      public.current_role() = 'sales_manager'
      and exists (
        select 1 from public.profiles p
        where p.id = target_user_id
          and p.reports_to = auth.uid()
      )
    )
$$;

-- 4. Perbarui RLS mos_generated_documents agar SPV hanya melihat dokumen timnya, Manager/Admin melihat semua
drop policy if exists "mos_gen_docs_select_by_role" on public.mos_generated_documents;
create policy "mos_gen_docs_select_by_role" on public.mos_generated_documents
for select to authenticated
using (public.can_view_sales_user(created_by));

-- 5. Tabel log aktivitas sales (ringan, untuk monitoring SPV & Manager)
create table if not exists public.sales_activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_name text,
  spv_id uuid references auth.users(id) on delete set null,
  action text not null,
  template_name text,
  applicant_name text,
  spk_no text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_activity_user_id on public.sales_activity_logs(user_id);
create index if not exists idx_sales_activity_spv_id on public.sales_activity_logs(spv_id);
create index if not exists idx_sales_activity_created_at on public.sales_activity_logs(created_at desc);

alter table public.sales_activity_logs enable row level security;

drop policy if exists "sales_activity_select_by_hierarchy" on public.sales_activity_logs;
create policy "sales_activity_select_by_hierarchy" on public.sales_activity_logs
for select to authenticated
using (
  public.can_view_sales_user(user_id)
  or (public.current_role() = 'sales_manager' and spv_id = auth.uid())
);

drop policy if exists "sales_activity_insert_own" on public.sales_activity_logs;
create policy "sales_activity_insert_own" on public.sales_activity_logs
for insert to authenticated
with check (user_id = auth.uid());

commit;
