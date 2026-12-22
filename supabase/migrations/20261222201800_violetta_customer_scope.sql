-- Violetta customer enrollment: never enumerate all accounts in shared auth.
begin;
create schema if not exists private;
create table if not exists private.violetta_customer_accounts (
  owner_id uuid not null,
  customer_id uuid not null references auth.users(id) on delete cascade,
  registered_at timestamptz not null default now(),
  source text not null check (source in ('account_login','linked_order')),
  primary key (owner_id, customer_id)
);
alter table private.violetta_customer_accounts enable row level security;
revoke all on table private.violetta_customer_accounts from public, anon, authenticated;

create or replace function private.violetta_store_owner()
returns uuid language sql stable set search_path = ''
as $$
  select case when count(distinct s.owner_id) = 1
    then (array_agg(distinct s.owner_id))[1] else null::uuid end
  from public.storefront_settings s where s.store_slug = 'violetta'
$$;
revoke all on function private.violetta_store_owner() from public, anon, authenticated;

insert into private.violetta_customer_accounts (owner_id, customer_id, registered_at, source)
select o.owner_id, o.customer_user_id, min(o.created_at), 'linked_order'
from public.orders o join auth.users u on u.id = o.customer_user_id
where o.owner_id = private.violetta_store_owner()
  and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null
  and u.id <> o.owner_id
  and not exists (select 1 from public.store_memberships m
    where m.owner_id=o.owner_id and m.user_id=u.id and m.active)
group by o.owner_id, o.customer_user_id
on conflict (owner_id, customer_id) do nothing;

create or replace function public.register_violetta_customer()
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := private.violetta_store_owner();
  v_customer uuid := auth.uid();
begin
  if v_owner is null then
    raise exception 'Loja indisponível ou configuração ambígua' using errcode='42501';
  end if;
  if v_customer is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
     or not exists(select 1 from auth.users u where u.id=v_customer
        and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null) then
    raise exception 'Conta autenticada e e-mail confirmado são necessários' using errcode='42501';
  end if;
  if private.has_store_access(v_owner) then return false; end if;
  insert into private.violetta_customer_accounts(owner_id, customer_id, source)
  values (v_owner, v_customer, 'account_login')
  on conflict (owner_id, customer_id) do nothing;
  return true;
end;
$function$;
revoke all on function public.register_violetta_customer() from public, anon, authenticated;
grant execute on function public.register_violetta_customer() to authenticated;

create or replace function private.violetta_verified_customer_ids(p_owner_id uuid)
returns table(customer_id uuid, registered_at timestamptz)
language sql stable set search_path = ''
as $$
  with evidence as (
    select a.customer_id, a.registered_at from private.violetta_customer_accounts a where a.owner_id=p_owner_id
    union all
    select o.customer_user_id, o.created_at from public.orders o where o.owner_id=p_owner_id and o.customer_user_id is not null
  )
  select e.customer_id, min(e.registered_at)
  from evidence e join auth.users u on u.id=e.customer_id
  where p_owner_id=private.violetta_store_owner()
    and u.id<>p_owner_id and u.email_confirmed_at is not null
    and nullif(btrim(u.email),'') is not null
    and not exists(select 1 from public.store_memberships m where m.owner_id=p_owner_id and m.user_id=u.id and m.active)
  group by e.customer_id
$$;
revoke all on function private.violetta_verified_customer_ids(uuid) from public, anon, authenticated;

create or replace function public.list_violetta_registered_customers()
returns table(customer_id uuid, full_name text, email text, phone text, birthday text, registered_at timestamp with time zone, address_count integer)
language plpgsql security definer set search_path = ''
as $function$
declare v_owner uuid := private.violetta_store_owner();
begin
  if v_owner is null or auth.uid() is null
    or not (auth.uid()=v_owner or exists(select 1 from public.store_memberships m
      where m.owner_id=v_owner and m.user_id=auth.uid() and m.active and m.role in ('owner','seller','developer'))) then
    raise exception 'Acesso não autorizado' using errcode='42501';
  end if;
  return query
  select u.id,
    coalesce(nullif(u.raw_user_meta_data->>'full_name',''), nullif(u.raw_user_meta_data->>'name',''), split_part(u.email,'@',1)),
    u.email::text, coalesce(u.raw_user_meta_data->>'phone',''), coalesce(u.raw_user_meta_data->>'birthday',''),
    c.registered_at,
    case when jsonb_typeof(u.raw_user_meta_data->'saved_addresses')='array'
      then jsonb_array_length(u.raw_user_meta_data->'saved_addresses') else 0 end
  from private.violetta_verified_customer_ids(v_owner) c join auth.users u on u.id=c.customer_id
  order by c.registered_at desc, u.id;
end;
$function$;
revoke all on function public.list_violetta_registered_customers() from public, anon, authenticated;
grant execute on function public.list_violetta_registered_customers() to authenticated;

create or replace function public.list_violetta_customer_purchase_totals()
returns table(customer_id uuid, order_count bigint, products_total numeric, shipping_total numeric, paid_total numeric, last_order_at timestamp with time zone)
language plpgsql security definer set search_path = ''
as $function$
declare v_owner uuid := private.violetta_store_owner();
begin
  if v_owner is null or auth.uid() is null
    or not (auth.uid()=v_owner or exists(select 1 from public.store_memberships m
      where m.owner_id=v_owner and m.user_id=auth.uid() and m.active and m.role in ('owner','seller','developer'))) then
    raise exception 'Acesso não autorizado' using errcode='42501';
  end if;
  return query
  with scoped as (
    select u.id, lower(btrim(u.email)) as verified_email
    from private.violetta_verified_customer_ids(v_owner) c join auth.users u on u.id=c.customer_id
  ), unique_emails as (
    select s.verified_email from scoped s group by s.verified_email having count(*)=1
  )
  select s.id, count(o.id),
    coalesce(sum(greatest(0,o.subtotal_amount-coalesce(o.discount_amount,0))),0),
    coalesce(sum(coalesce(o.shipping_amount,0)),0), coalesce(sum(o.total_amount),0), max(o.created_at)
  from scoped s left join unique_emails e on e.verified_email=s.verified_email
  left join public.orders o on o.owner_id=v_owner
    and (o.customer_user_id=s.id or (o.customer_user_id is null and e.verified_email is not null and lower(btrim(o.customer_email))=e.verified_email))
    and upper(o.payment_status) in ('PAID','APPROVED') and upper(coalesce(o.status,'')) not in ('CANCELLED','REFUNDED')
  group by s.id;
end;
$function$;
revoke all on function public.list_violetta_customer_purchase_totals() from public, anon, authenticated;
grant execute on function public.list_violetta_customer_purchase_totals() to authenticated;
commit;