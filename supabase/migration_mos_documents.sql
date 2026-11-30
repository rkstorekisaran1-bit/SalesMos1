-- Tabel penyimpanan data dokumen generator MOS (ringan, hanya JSON isian ~1-2 KB per baris)
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.

create table if not exists public.mos_generated_documents (
  id uuid primary key default gen_random_uuid(),
  mos_template_id integer not null,
  template_name text not null,
  applicant_name text not null,
  spk_no text,
  vehicle_info text,
  sales_name text,
  form_values jsonb not null default '{}'::jsonb,
  form_fields jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mos_gen_docs_created_by on public.mos_generated_documents(created_by);
create index if not exists idx_mos_gen_docs_created_at on public.mos_generated_documents(created_at desc);
create index if not exists idx_mos_gen_docs_spk_no on public.mos_generated_documents(spk_no);

alter table public.mos_generated_documents enable row level security;

drop policy if exists "mos_gen_docs_select_by_role" on public.mos_generated_documents;
create policy "mos_gen_docs_select_by_role" on public.mos_generated_documents
for select to authenticated
using (
  public.current_role() in ('admin', 'sales_manager', 'sales_admin')
  or created_by = auth.uid()
);

drop policy if exists "mos_gen_docs_insert_authenticated" on public.mos_generated_documents;
create policy "mos_gen_docs_insert_authenticated" on public.mos_generated_documents
for insert to authenticated
with check (created_by = auth.uid());

drop policy if exists "mos_gen_docs_update_owner_or_staff" on public.mos_generated_documents;
create policy "mos_gen_docs_update_owner_or_staff" on public.mos_generated_documents
for update to authenticated
using (
  public.current_role() in ('admin', 'sales_manager', 'sales_admin')
  or created_by = auth.uid()
)
with check (
  public.current_role() in ('admin', 'sales_manager', 'sales_admin')
  or created_by = auth.uid()
);

drop policy if exists "mos_gen_docs_delete_management" on public.mos_generated_documents;
create policy "mos_gen_docs_delete_management" on public.mos_generated_documents
for delete to authenticated
using (
  public.current_role() in ('admin', 'sales_manager')
  or created_by = auth.uid()
);
