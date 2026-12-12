-- Migration: Sistem Monitoring Aktivitas Sales Dinamis (Pengganti AppSheet) + Storage WebP
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.

begin;

create extension if not exists pgcrypto;

-- 1. Tabel definisi jenis event/monitoring (dinamis, bisa tambah form baru tanpa ubah DB)
create table if not exists public.monitoring_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text,
  fields jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Tabel data hasil input aktivitas sales (1 tabel untuk semua jenis event)
create table if not exists public.monitoring_entries (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.monitoring_templates(id) on delete set null,
  template_slug text not null,
  sales_code text,
  sales_name text,
  spv_name text,
  activity_date timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_monitoring_entries_slug_date
  on public.monitoring_entries (template_slug, activity_date desc);

create index if not exists idx_monitoring_entries_sales_code
  on public.monitoring_entries (upper(sales_code));

-- 3. Permissions & RLS Policies
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.monitoring_templates to authenticated;
grant select, insert, update, delete on table public.monitoring_entries to authenticated;

alter table public.monitoring_templates enable row level security;
alter table public.monitoring_entries enable row level security;

drop policy if exists "monitoring_templates_read" on public.monitoring_templates;
create policy "monitoring_templates_read"
  on public.monitoring_templates for select to authenticated using (true);

drop policy if exists "monitoring_templates_manage" on public.monitoring_templates;
create policy "monitoring_templates_manage"
  on public.monitoring_templates for all to authenticated
  using (public.current_role() in ('admin', 'manager', 'sales_manager'))
  with check (public.current_role() in ('admin', 'manager', 'sales_manager'));

drop policy if exists "monitoring_entries_read" on public.monitoring_entries;
create policy "monitoring_entries_read"
  on public.monitoring_entries for select to authenticated using (true);

drop policy if exists "monitoring_entries_insert" on public.monitoring_entries;
create policy "monitoring_entries_insert"
  on public.monitoring_entries for insert to authenticated with check (true);

drop policy if exists "monitoring_entries_update" on public.monitoring_entries;
create policy "monitoring_entries_update"
  on public.monitoring_entries for update to authenticated
  using (created_by = auth.uid() or public.current_role() in ('admin', 'manager', 'sales_manager'));

drop policy if exists "monitoring_entries_delete" on public.monitoring_entries;
create policy "monitoring_entries_delete"
  on public.monitoring_entries for delete to authenticated
  using (created_by = auth.uid() or public.current_role() in ('admin', 'manager', 'sales_manager'));

-- 4. Bucket publik untuk foto aktivitas .webp (link permanen)
insert into storage.buckets (id, name, public)
values ('monitoring-media', 'monitoring-media', true)
on conflict (id) do update set public = true;

drop policy if exists "monitoring_media_public_read" on storage.objects;
create policy "monitoring_media_public_read"
  on storage.objects for select to public
  using (bucket_id = 'monitoring-media');

drop policy if exists "monitoring_media_auth_insert" on storage.objects;
create policy "monitoring_media_auth_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'monitoring-media');

-- 5. Seed 5 template awal sesuai AppSheet MOS 1
insert into public.monitoring_templates (slug, title, description, sort_order, fields)
values
  (
    'livestream',
    'Livestream',
    'Laporan sesi livestream TikTok / Instagram / platform lainnya',
    1,
    '[
      {"key":"nama_sales_2","label":"Nama Sales 2 (Partner)","type":"text"},
      {"key":"platform","label":"Platform","type":"select","options":["Tiktok","Instagram","Facebook","YouTube"],"required":true},
      {"key":"nama_akun","label":"Nama Akun","type":"text","required":true},
      {"key":"link_livestream","label":"Link Livestream","type":"url"},
      {"key":"durasi","label":"Durasi Livestream (HH:MM:SS)","type":"text","placeholder":"01:30:00"},
      {"key":"jumlah_leads","label":"Jumlah Leads","type":"number"},
      {"key":"lokasi","label":"Lokasi Livestream","type":"text"},
      {"key":"dokumentasi","label":"Foto Dokumentasi","type":"image_webp"}
    ]'::jsonb
  ),
  (
    'walkin',
    'Walk In',
    'Data tamu walk-in showroom beserta foto & lokasi',
    2,
    '[
      {"key":"nama_konsumen","label":"Nama Konsumen","type":"text","required":true},
      {"key":"alamat","label":"Alamat","type":"text"},
      {"key":"tipe_kendaraan","label":"Tipe Kendaraan","type":"text","required":true},
      {"key":"warna","label":"Warna","type":"text"},
      {"key":"status_prospek","label":"Status Prospek","type":"select","options":["LEADS","PROSPECT","HOT","SPK","DO"]},
      {"key":"tagging_location","label":"Tagging Location (GPS)","type":"location"},
      {"key":"foto_konsumen","label":"Foto Konsumen","type":"image_webp"},
      {"key":"foto_test_drive","label":"Foto Konsumen Test Drive","type":"image_webp"}
    ]'::jsonb
  ),
  (
    'walkin_cp',
    'Walk In CP',
    'Data Walk In CP & Test Drive',
    3,
    '[
      {"key":"nama_konsumen","label":"Nama Konsumen","type":"text","required":true},
      {"key":"alamat","label":"Alamat","type":"text"},
      {"key":"tipe_kendaraan","label":"Tipe Kendaraan","type":"text","required":true},
      {"key":"warna","label":"Warna","type":"text"},
      {"key":"status_prospek","label":"Status Prospek","type":"select","options":["LEADS","PROSPECT","HOT","SPK","DO"]},
      {"key":"foto_test_drive","label":"Foto Konsumen Test Drive","type":"image_webp"}
    ]'::jsonb
  ),
  (
    'visit',
    'Visit & Canvassing',
    'Aktivitas reguler visit, canvassing, dan engagement lapangan',
    4,
    '[
      {"key":"aktifitas","label":"Aktifitas","type":"select","options":["REGULER VISIT","CANVASSING","EXHIBITION","FOLLOW UP"],"required":true},
      {"key":"lokasi_engagement","label":"Lokasi Engagement","type":"text","required":true},
      {"key":"nama_konsumen","label":"Nama Konsumen","type":"text","required":true},
      {"key":"alamat","label":"Alamat","type":"text"},
      {"key":"tipe_kendaraan","label":"Tipe Kendaraan","type":"text"},
      {"key":"status_prospek","label":"Status Prospek","type":"select","options":["LEADS","PROSPECT","HOT","SPK","DO"]},
      {"key":"tagging_location","label":"Tagging Location (GPS)","type":"location"},
      {"key":"foto_konsumen","label":"Foto Konsumen","type":"image_webp"},
      {"key":"foto_test_drive","label":"Foto Konsumen Test Drive","type":"image_webp"}
    ]'::jsonb
  ),
  (
    'content',
    'Content Chery',
    'Laporan upload konten video / reels / foto media sosial',
    5,
    '[
      {"key":"platform","label":"Platform","type":"select","options":["INSTAGRAM","TIKTOK","FACEBOOK","YOUTUBE"],"required":true},
      {"key":"nama_akun","label":"Nama Akun","type":"text","required":true},
      {"key":"link_content","label":"Link Content","type":"url","required":true},
      {"key":"jenis_content","label":"Jenis Content","type":"select","options":["SELFIE","REVIEW UNIT","PROMO","TESTIMONI","EDUKASI","LAINNYA"]},
      {"key":"jumlah_leads","label":"Jumlah Leads","type":"number"}
    ]'::jsonb
  )
on conflict (slug) do nothing;

notify pgrst, 'reload schema';

commit;
