-- Jalankan file ini di Supabase -> SQL Editor untuk mengaktifkan Edit User, Ganti Password User, dan Hapus User di menu User Management

create or replace function public.admin_update_user(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_reports_to uuid default null,
  p_username text default null,
  p_initials text default null,
  p_dms_sales_code text default null,
  p_phone text default null,
  p_is_active boolean default true,
  p_email text default null,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_caller_role text;
  v_clean_email text;
begin
  select role into v_caller_role
  from public.profiles
  where id = auth.uid();

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak.';
  end if;

  if p_role not in ('admin', 'manager', 'sales_manager', 'sales_admin', 'sales') then
    raise exception 'Role tidak valid.';
  end if;

  update public.profiles
  set full_name = nullif(btrim(p_full_name), ''),
      role = p_role,
      reports_to = p_reports_to,
      username = nullif(btrim(p_username), ''),
      initials = nullif(upper(btrim(p_initials)), ''),
      dms_sales_code = nullif(upper(btrim(p_dms_sales_code)), ''),
      phone = nullif(btrim(p_phone), ''),
      is_active = coalesce(p_is_active, true)
  where id = p_user_id;

  if not found then
    raise exception 'User tidak ditemukan.';
  end if;

  v_clean_email := nullif(lower(btrim(p_email)), '');
  if v_clean_email is not null then
    update auth.users
    set email = v_clean_email,
        updated_at = now()
    where id = p_user_id;
  end if;

  if nullif(p_password, '') is not null then
    if length(p_password) < 6 then
      raise exception 'Password baru minimal 6 karakter.';
    end if;
    update auth.users
    set encrypted_password = crypt(p_password, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = p_user_id;
  end if;

  return jsonb_build_object('ok', true, 'id', p_user_id);
end;
$$;

revoke all on function public.admin_update_user(uuid, text, text, uuid, text, text, text, text, boolean, text, text) from public;
grant execute on function public.admin_update_user(uuid, text, text, uuid, text, text, text, text, boolean, text, text) to authenticated;

create or replace function public.admin_reset_user_password(
  p_user_id uuid,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_caller_role text;
begin
  select role into v_caller_role
  from public.profiles
  where id = auth.uid();

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak.';
  end if;

  if p_new_password is null or length(p_new_password) < 6 then
    raise exception 'Password baru minimal 6 karakter.';
  end if;

  update auth.users
  set encrypted_password = crypt(p_new_password, gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception 'User tidak ditemukan di auth.users.';
  end if;

  return jsonb_build_object('ok', true, 'id', p_user_id);
end;
$$;

revoke all on function public.admin_reset_user_password(uuid, text) from public;
grant execute on function public.admin_reset_user_password(uuid, text) to authenticated;

create or replace function public.admin_delete_user(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_caller_role text;
begin
  select role into v_caller_role
  from public.profiles
  where id = auth.uid();

  if v_caller_role not in ('admin', 'manager', 'sales_manager') then
    raise exception 'Akses ditolak.';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'Tidak bisa menghapus akun yang sedang login.';
  end if;

  delete from public.profiles where id = p_user_id;
  delete from auth.users where id = p_user_id;

  return jsonb_build_object('ok', true, 'id', p_user_id);
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_delete_user(uuid) to authenticated;
