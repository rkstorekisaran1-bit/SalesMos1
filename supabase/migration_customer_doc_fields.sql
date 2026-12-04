-- Menambahkan kolom JSONB doc_fields pada tabel customers untuk menyimpan seluruh field dokumen (73 tag template)
alter table public.customers
  add column if not exists doc_fields jsonb not null default '{}'::jsonb;
