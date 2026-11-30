-- MOS1 IMS Phase 1: role-aware access and customer ownership
-- Review and run in Supabase SQL Editor using the project owner account.
-- Existing customer rows with created_by IS NULL need an explicit ownership assignment
-- before Sales users can see them under the new policy.

begin;

-- Remove broad policies from the initial schema so they do not override the new rules.
drop policy if exists "customers read authenticated" on public.customers;
drop policy if exists "customers insert authenticated" on public.customers;
drop policy if exists "customers update authenticated" on public.customers;
drop policy if exists "customers delete admin" on public.customers;
drop policy if exists "vehicles read authenticated" on public.vehicles;
drop policy if exists "vehicles insert authenticated" on public.vehicles;
drop policy if exists "vehicles update admin staff" on public.vehicles;
drop policy if exists "vehicles delete admin" on public.vehicles;
drop policy if exists "payments read authenticated" on public.payments;
drop policy if exists "payments insert authenticated" on public.payments;
drop policy if exists "payments update staff" on public.payments;
drop policy if exists "payments delete admin" on public.payments;
drop policy if exists "generated docs read authenticated" on public.generated_documents;
drop policy if exists "generated docs insert authenticated" on public.generated_documents;
drop policy if exists "profiles read own or manager" on public.profiles;

-- Role helper: SECURITY DEFINER avoids recursive profile RLS checks.
create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.can_access_customer(target_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.customers c
    where c.id = target_customer_id
      and (
        public.current_role() in ('admin','sales_manager','sales_admin')
        or c.created_by = auth.uid()
      )
  )
$$;

alter table public.customers add column if not exists created_by uuid references auth.users(id);
alter table public.customers add column if not exists updated_at timestamptz not null default now();

-- Profiles: users can read their own profile; privileged roles can read the team.
create policy "profiles_select_self_or_management" on public.profiles
for select to authenticated
using (id = auth.uid() or public.current_role() in ('admin','sales_manager','sales_admin'));

-- Customers: Sales sees and edits only records they created. Admin, Sales Admin,
-- Supervisor/Management can read and update all records. Delete is restricted.
create policy "customers_select_by_role" on public.customers
for select to authenticated
using (public.current_role() in ('admin','sales_manager','sales_admin') or created_by = auth.uid());

create policy "customers_insert_own" on public.customers
for insert to authenticated
with check (created_by = auth.uid());

create policy "customers_update_by_role" on public.customers
for update to authenticated
using (public.current_role() in ('admin','sales_manager','sales_admin') or created_by = auth.uid())
with check (public.current_role() in ('admin','sales_manager','sales_admin') or created_by = auth.uid());

create policy "customers_delete_management" on public.customers
for delete to authenticated
using (public.current_role() in ('admin','sales_manager'));

-- Vehicle rows inherit the access rights of their parent customer.
create policy "vehicles_select_parent_access" on public.vehicles
for select to authenticated using (public.can_access_customer(customer_id));
create policy "vehicles_insert_parent_access" on public.vehicles
for insert to authenticated with check (public.can_access_customer(customer_id));
create policy "vehicles_update_parent_access" on public.vehicles
for update to authenticated
using (public.can_access_customer(customer_id))
with check (public.can_access_customer(customer_id));
create policy "vehicles_delete_management" on public.vehicles
for delete to authenticated
using (public.current_role() in ('admin','sales_manager'));

-- Payment rows inherit the access rights of their parent customer.
create policy "payments_select_parent_access" on public.payments
for select to authenticated using (public.can_access_customer(customer_id));
create policy "payments_insert_parent_access" on public.payments
for insert to authenticated with check (public.can_access_customer(customer_id));
create policy "payments_update_parent_access" on public.payments
for update to authenticated
using (public.can_access_customer(customer_id))
with check (public.can_access_customer(customer_id));
create policy "payments_delete_management" on public.payments
for delete to authenticated
using (public.current_role() in ('admin','sales_manager'));

-- Templates are visible to authenticated users; only Admin manages templates.
create policy "templates_select_authenticated" on public.document_templates
for select to authenticated using (auth.uid() is not null);
drop policy if exists "templates manage admin" on public.document_templates;
create policy "templates_manage_admin" on public.document_templates
for all to authenticated
using (public.current_role() = 'admin')
with check (public.current_role() = 'admin');

-- Generated-document history follows customer access; records can be created by users.
create policy "generated_docs_select_customer_access" on public.generated_documents
for select to authenticated
using (customer_id is null or public.can_access_customer(customer_id));
create policy "generated_docs_insert_authenticated" on public.generated_documents
for insert to authenticated
with check (generated_by = auth.uid() and (customer_id is null or public.can_access_customer(customer_id)));

commit;

-- IMPORTANT: assign legacy rows to their correct owner before enabling Sales accounts.
-- Example only; replace UUIDs with verified user IDs and do not assign all rows blindly:
-- update public.customers set created_by = '<verified-auth-user-uuid>' where id in (...);
