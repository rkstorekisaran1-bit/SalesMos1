-- Fix: Table privileges (permission denied) untuk role authenticated + RPC Manajemen Pengguna
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.

begin;

create extension if not exists pgcrypto;

-- 1. Berikan hak akses schema & tabel public ke role authenticated
--    (Keamanan baris tetap dijaga oleh Row Level Security / RLS masing-masing tabel)
grant usage on schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

do $$
declare
  t record;
begin
  for t in
    select tablename
    from pg_tables
    where schemaname = 'public'
  loop
    execute format(
      'grant select, insert, update, delete on table public.%I to authenticated',
      t.tablename
    );
  end loop;
end $$;

-- 2. Pastikan seluruh kolom mos_generated_documents lengkap & role 'manager' punya akses penuh
alter table public.mos_generated_documents
  add column if not exists vehicle_info text,
  add column if not exists sales_name text,
  add column if not exists form_values jsonb not null default '{}'::jsonb,
  add column if not exists form_fields jsonb not null default '[]'::jsonb,
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

drop policy if exists "mos_gen_docs_update_owner_or_staff" on public.mos_generated_documents;
create policy "mos_gen_docs_update_owner_or_staff" on public.mos_generated_documents
for update to authenticated
using (
  public.current_role() in ('admin', 'manager', 'sales_manager', 'sales_admin')
  or created_by = auth.uid()
)
with check (
  public.current_role() in ('admin', 'manager', 'sales_manager', 'sales_admin')
  or created_by = auth.uid()
);

drop policy if exists "mos_gen_docs_delete_management" on public.mos_generated_documents;
create policy "mos_gen_docs_delete_management" on public.mos_generated_documents
for delete to authenticated
using (
  public.current_role() in ('admin', 'manager', 'sales_manager')
  or created_by = auth.uid()
);

-- 3. RPC untuk mengambil daftar pengguna (menggantikan kebutuhan Edge Function list-users)
create or replace function public.admin_list_users()
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  reports_to uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_caller_role text;
begin
  v_caller_role := public.current_role();

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak: hanya Admin, Manager, atau SPV yang dapat melihat daftar pengguna.';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    p.reports_to,
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where
    v_caller_role in ('admin', 'manager')
    or (
      v_caller_role = 'sales_manager'
      and (p.id = auth.uid() or p.reports_to = auth.uid())
    )
  order by p.created_at desc;
end;
$$;

revoke all on function public.admin_list_users() from public;
grant execute on function public.admin_list_users() to authenticated;

-- 4. RPC untuk menambah pengguna baru sesuai hierarki role (menggantikan kebutuhan Edge Function create-user)
create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text,
  p_reports_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_caller_role text;
  v_email text;
  v_full_name text;
  v_role text;
  v_reports_to uuid;
  v_user_id uuid;
  v_password_hash text;
begin
  v_caller_role := public.current_role();
  v_email := lower(trim(coalesce(p_email, '')));
  v_full_name := trim(coalesce(p_full_name, ''));
  v_role := trim(coalesce(p_role, ''));
  v_reports_to := p_reports_to;

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak: Anda tidak memiliki izin menambah pengguna.';
  end if;

  if v_full_name = '' or v_email = '' or coalesce(p_password, '') = '' then
    raise exception 'Nama lengkap, email, dan password wajib diisi.';
  end if;

  if position('@' in v_email) = 0 then
    v_email := v_email || '@mosamplas.local';
  end if;

  if length(p_password) < 8 then
    raise exception 'Password minimal 8 karakter.';
  end if;

  if v_role not in ('admin', 'manager', 'sales_manager', 'sales_admin', 'sales') then
    raise exception 'Role tidak valid.';
  end if;

  -- Validasi hierarki pembuatan role
  if v_caller_role = 'manager' and v_role not in ('sales_manager', 'sales') then
    raise exception 'Manager hanya dapat menambahkan SPV (sales_manager) atau Sales Consultant (sales).';
  end if;

  if v_caller_role = 'sales_manager' then
    if v_role <> 'sales' then
      raise exception 'SPV hanya dapat menambahkan Sales Consultant (sales).';
    end if;
    v_reports_to := auth.uid();
  end if;

  if v_role = 'sales' and v_reports_to is null then
    raise exception 'Pilih SPV / Sales Manager untuk Sales Consultant.';
  end if;

  if v_role <> 'sales' then
    v_reports_to := null;
  end if;

  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Email % sudah terdaftar.', v_email;
  end if;

  v_user_id := gen_random_uuid();
  v_password_hash := crypt(p_password, gen_salt('bf'));

  insert into auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
  ) values (
    v_user_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    v_email,
    v_password_hash,
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', v_full_name, 'role', v_role),
    now(),
    now(),
    '',
    '',
    '',
    ''
  );

  insert into auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) values (
    gen_random_uuid(),
    v_user_id,
    v_user_id::text,
    jsonb_build_object(
      'sub', v_user_id::text,
      'email', v_email,
      'email_verified', true,
      'phone_verified', false
    ),
    'email',
    now(),
    now(),
    now()
  );

  insert into public.profiles (id, full_name, role, reports_to)
  values (v_user_id, v_full_name, v_role, v_reports_to)
  on conflict (id) do update
    set full_name = excluded.full_name,
        role = excluded.role,
        reports_to = excluded.reports_to;

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_user_id,
      'full_name', v_full_name,
      'email', v_email,
      'role', v_role,
      'reports_to', v_reports_to
    )
  );
end;
$$;

revoke all on function public.admin_create_user(text, text, text, text, uuid) from public;
grant execute on function public.admin_create_user(text, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
