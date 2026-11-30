-- MOS1 IMS: Seed akun default untuk 5 role (admin, manager, sales_manager/SPV, sales_admin, sales)
-- Jalankan di Supabase SQL Editor menggunakan akun project owner.
-- Ganti password default di bawah ini segera setelah login pertama kali.

create extension if not exists pgcrypto;

-- Perbarui trigger handle_new_user() agar tidak lagi mengisi role 'sales_consultant'
-- yang melanggar constraint profiles_role_check.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'sales');
  if v_role not in ('admin', 'manager', 'sales_manager', 'sales_admin', 'sales') then
    v_role := 'sales';
  end if;

  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email, ''),
    v_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

do $$
declare
  u record;
  v_user_id uuid;
  v_spv_id uuid;
  v_password_hash text;
begin
  -- Pastikan schema extensions ikut terbaca agar crypt() dan gen_salt() ditemukan di Supabase
  perform set_config('search_path', 'public, extensions, auth', true);
  v_password_hash := crypt('CheryMos123!', gen_salt('bf'));

  for u in
    select * from (
      values
        ('admin@mosamplas.local',         'Administrator MOS',      'admin'),
        ('alex@mosamplas.local',          'Alex',                   'admin')
    ) as t(email, full_name, role)
  loop
    v_user_id := null;

    select id into v_user_id
    from auth.users
    where email = u.email
    limit 1;

    if v_user_id is null then
      v_user_id := gen_random_uuid();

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
        u.email,
        v_password_hash,
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', u.full_name, 'role', u.role),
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
          'email', u.email,
          'email_verified', true,
          'phone_verified', false
        ),
        'email',
        now(),
        now(),
        now()
      );
    end if;

    if u.email = 'manager@mosamplas.local' then
      v_spv_id := v_user_id;
    end if;

    insert into public.profiles (id, full_name, role, reports_to)
    values (
      v_user_id,
      u.full_name,
      u.role,
      case when u.role = 'sales' then v_spv_id else null end
    )
    on conflict (id) do update
      set full_name = excluded.full_name,
          role = excluded.role,
          reports_to = excluded.reports_to;
  end loop;
end $$;
