-- Migration: Kolom lengkap Manajemen Pengguna (sesuai struktur MOS) + helper login username
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.

begin;

create extension if not exists pgcrypto;

-- 1. Tambah kolom baru pada public.profiles
alter table public.profiles
  add column if not exists username text,
  add column if not exists initials text,
  add column if not exists dms_sales_code text,
  add column if not exists phone text,
  add column if not exists is_active boolean not null default true,
  add column if not exists last_login_at timestamptz;

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username))
  where username is not null and btrim(username) <> '';

-- 2. Helper untuk resolve email dari username saat login
create or replace function public.resolve_login_email(p_identifier text)
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (
      select u.email::text
      from public.profiles p
      join auth.users u on u.id = p.id
      where lower(btrim(p.username)) = lower(btrim(p_identifier))
        and coalesce(p.is_active, true) = true
      limit 1
    ),
    (
      select u.email::text
      from auth.users u
      where lower(u.email) = lower(btrim(p_identifier))
      limit 1
    )
  );
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 3. Perbarui admin_list_users() dengan semua kolom MOS
drop function if exists public.admin_list_users();

create or replace function public.admin_list_users()
returns table (
  id uuid,
  full_name text,
  username text,
  initials text,
  dms_sales_code text,
  email text,
  phone text,
  role text,
  reports_to uuid,
  is_active boolean,
  last_login_at timestamptz,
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
    p.username,
    p.initials,
    p.dms_sales_code,
    u.email::text,
    p.phone,
    p.role,
    p.reports_to,
    coalesce(p.is_active, true) as is_active,
    coalesce(p.last_login_at, u.last_sign_in_at) as last_login_at,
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

-- 4. Perbarui admin_create_user() agar mendukung kolom MOS lengkap
drop function if exists public.admin_create_user(text, text, text, text, uuid);

create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text,
  p_reports_to uuid default null,
  p_username text default null,
  p_initials text default null,
  p_dms_sales_code text default null,
  p_phone text default null,
  p_is_active boolean default true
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
  v_username text;
  v_initials text;
  v_dms_code text;
  v_phone text;
  v_is_active boolean;
  v_user_id uuid;
  v_password_hash text;
begin
  v_caller_role := public.current_role();
  v_email := lower(trim(coalesce(p_email, '')));
  v_full_name := trim(coalesce(p_full_name, ''));
  v_role := trim(coalesce(p_role, ''));
  v_reports_to := p_reports_to;
  v_username := nullif(lower(trim(coalesce(p_username, ''))), '');
  v_initials := nullif(upper(trim(coalesce(p_initials, ''))), '');
  v_dms_code := nullif(trim(coalesce(p_dms_sales_code, '')), '');
  v_phone := nullif(trim(coalesce(p_phone, '')), '');
  v_is_active := coalesce(p_is_active, true);

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak: Anda tidak memiliki izin menambah pengguna.';
  end if;

  if v_full_name = '' or v_email = '' or coalesce(p_password, '') = '' then
    raise exception 'Nama lengkap, email, dan password wajib diisi.';
  end if;

  if position('@' in v_email) = 0 then
    if v_username is null then
      v_username := v_email;
    end if;
    v_email := v_email || '@mosamplas.local';
  elsif v_username is null then
    v_username := split_part(v_email, '@', 1);
  end if;

  if length(p_password) < 8 then
    raise exception 'Password minimal 8 karakter.';
  end if;

  if v_role not in ('admin', 'manager', 'sales_manager', 'sales_admin', 'sales') then
    raise exception 'Role tidak valid.';
  end if;

  if v_caller_role = 'manager' and v_role not in ('sales_manager', 'sales') then
    raise exception 'Manager hanya dapat menambahkan SPV (sales_manager) atau Sales Consultant (sales).';
  end if;

  if v_caller_role = 'sales_manager' then
    if v_role <> 'sales' then
      raise exception 'SPV hanya dapat menambahkan Sales Consultant (sales).';
    end if;
    v_reports_to := auth.uid();
  end if;

  if v_role <> 'sales' then
    v_reports_to := null;
  end if;

  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Email % sudah terdaftar.', v_email;
  end if;

  if v_username is not null and exists (select 1 from public.profiles where lower(username) = v_username) then
    raise exception 'Nama login % sudah terdaftar.', v_username;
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

  insert into public.profiles (
    id,
    full_name,
    username,
    initials,
    dms_sales_code,
    phone,
    role,
    reports_to,
    is_active
  )
  values (
    v_user_id,
    v_full_name,
    v_username,
    v_initials,
    v_dms_code,
    v_phone,
    v_role,
    v_reports_to,
    v_is_active
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        username = excluded.username,
        initials = excluded.initials,
        dms_sales_code = excluded.dms_sales_code,
        phone = excluded.phone,
        role = excluded.role,
        reports_to = excluded.reports_to,
        is_active = excluded.is_active;

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_user_id,
      'full_name', v_full_name,
      'username', v_username,
      'initials', v_initials,
      'dms_sales_code', v_dms_code,
      'email', v_email,
      'phone', v_phone,
      'role', v_role,
      'reports_to', v_reports_to,
      'is_active', v_is_active
    )
  );
end;
$$;

revoke all on function public.admin_create_user(text, text, text, text, uuid, text, text, text, text, boolean) from public;
grant execute on function public.admin_create_user(text, text, text, text, uuid, text, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
