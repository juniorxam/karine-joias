create schema if not exists private;
create table if not exists private.violetta_funnel_sessions(
 owner_id uuid not null, session_id uuid not null, started_at timestamptz not null default now(), last_seen_at timestamptz not null default now(), cart_at timestamptz, checkout_at timestamptz, order_at timestamptz,
 primary key(owner_id,session_id));
create index if not exists violetta_funnel_sessions_owner_started_idx on private.violetta_funnel_sessions(owner_id,started_at);
create table if not exists private.violetta_funnel_product_views(
 owner_id uuid not null,session_id uuid not null,product_id bigint not null,viewed_at timestamptz not null default now(),
 primary key(owner_id,session_id,product_id), foreign key(owner_id,session_id) references private.violetta_funnel_sessions(owner_id,session_id) on delete cascade);
create index if not exists violetta_funnel_views_owner_date_idx on private.violetta_funnel_product_views(owner_id,viewed_at);
create table if not exists private.violetta_funnel_budget(scope text primary key check(scope in('minute','day','cleanup')),bucket_start timestamptz not null,hits integer not null check(hits>0));
alter table private.violetta_funnel_sessions enable row level security;
alter table private.violetta_funnel_product_views enable row level security;
alter table private.violetta_funnel_budget enable row level security;
revoke all on private.violetta_funnel_sessions,private.violetta_funnel_product_views,private.violetta_funnel_budget from public,anon,authenticated;
create or replace function public.record_violetta_funnel(p_session_id uuid,p_kind text,p_product_id bigint default null) returns boolean language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=private.violetta_store_owner();ts timestamptz:=pg_catalog.now();accepted integer;existing private.violetta_funnel_sessions%rowtype;
begin
if v_owner is null or p_session_id is null or p_kind is null or p_kind not in('visit','product','cart','checkout','order') then return false;end if;
if p_kind='product' then
 if p_product_id is null or p_product_id<=0 or not exists(select 1 from public.public_products pp where pp.owner_id=v_owner and pp.store_slug='violetta' and pp.is_published and pp.product_id=p_product_id) then return false;end if;
elsif p_product_id is not null then return false;end if;
select * into existing from private.violetta_funnel_sessions s where s.owner_id=v_owner and s.session_id=p_session_id;
if found then
 if existing.last_seen_at<ts-interval '24 hours' then return false;end if;
 if p_kind='visit' or(p_kind='cart' and existing.cart_at is not null)or(p_kind='checkout' and existing.checkout_at is not null)or(p_kind='order' and existing.order_at is not null)then return true;end if;
 if p_kind='product' and exists(select 1 from private.violetta_funnel_product_views v where v.owner_id=v_owner and v.session_id=p_session_id and v.product_id=p_product_id)then return true;end if;
end if;
insert into private.violetta_funnel_budget as b(scope,bucket_start,hits)values('minute',pg_catalog.date_trunc('minute',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<180 returning hits into accepted;
if not found then return false;end if;
insert into private.violetta_funnel_budget as b(scope,bucket_start,hits)values('day',pg_catalog.date_trunc('day',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<12000 returning hits into accepted;
if not found then return false;end if;
insert into private.violetta_funnel_budget as b(scope,bucket_start,hits)values('cleanup',pg_catalog.date_trunc('day',ts),1)on conflict(scope)do update set bucket_start=excluded.bucket_start,hits=1 where b.bucket_start<>excluded.bucket_start returning hits into accepted;
if found then delete from private.violetta_funnel_sessions where owner_id=v_owner and started_at<ts-interval '90 days';end if;
insert into private.violetta_funnel_sessions as s(owner_id,session_id,started_at,last_seen_at,cart_at,checkout_at,order_at)
 values(v_owner,p_session_id,ts,ts,case when p_kind in('cart','checkout','order')then ts end,case when p_kind in('checkout','order')then ts end,case when p_kind='order'then ts end)
 on conflict(owner_id,session_id)do update set last_seen_at=greatest(s.last_seen_at,excluded.last_seen_at),cart_at=coalesce(s.cart_at,excluded.cart_at),checkout_at=coalesce(s.checkout_at,excluded.checkout_at),order_at=coalesce(s.order_at,excluded.order_at);
if p_kind='product'then
 if (select count(*)from private.violetta_funnel_product_views v where v.owner_id=v_owner and v.session_id=p_session_id)>=50 then return false;end if;
 insert into private.violetta_funnel_product_views(owner_id,session_id,product_id,viewed_at)values(v_owner,p_session_id,p_product_id,ts)on conflict(owner_id,session_id,product_id)do nothing;
end if;
return true;end;$$;
revoke all on function public.record_violetta_funnel(uuid,text,bigint)from public,anon,authenticated;
grant execute on function public.record_violetta_funnel(uuid,text,bigint)to anon;
create or replace function public.get_violetta_business_metrics(p_days integer default 30) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=private.violetta_store_owner();ts timestamptz:=pg_catalog.now();start_ts timestamptz;first_event timestamptz;sessions_n bigint;cart_n bigint;checkout_n bigint;order_n bigint;mature_cart bigint;abandoned bigint;paid_n bigint;paid_total numeric;top_products jsonb;
begin
if v_owner is null or not private.has_store_role(v_owner,array['owner','developer']::text[])then raise exception 'Acesso não autorizado' using errcode='42501';end if;
if p_days is null or p_days not in(7,30)then raise exception 'Período inválido' using errcode='22023';end if;
start_ts:=((pg_catalog.timezone('America/Sao_Paulo',ts)::date-(p_days-1))::timestamp at time zone 'America/Sao_Paulo');
select min(s.started_at)into first_event from private.violetta_funnel_sessions s where s.owner_id=v_owner;
select count(*),count(*)filter(where s.cart_at is not null),count(*)filter(where s.checkout_at is not null),count(*)filter(where s.order_at is not null),count(*)filter(where s.cart_at is not null and s.last_seen_at<=ts-interval '24 hours'),count(*)filter(where s.cart_at is not null and s.last_seen_at<=ts-interval '24 hours' and s.order_at is null)
into sessions_n,cart_n,checkout_n,order_n,mature_cart,abandoned from private.violetta_funnel_sessions s where s.owner_id=v_owner and s.started_at>=start_ts and s.started_at<=ts;
select count(*),coalesce(sum(o.total_amount),0)into paid_n,paid_total from public.orders o where o.owner_id=v_owner and o.created_at>=start_ts and o.created_at<=ts and upper(coalesce(o.payment_status,''))in('PAID','APPROVED') and upper(coalesce(o.status,''))not in('CANCELLED','REFUNDED');
select coalesce(jsonb_agg(to_jsonb(t)order by t.views desc,t.product_id),'[]'::jsonb)into top_products from(select v.product_id,coalesce(max(pp.name),'Produto removido')as name,count(*)as views from private.violetta_funnel_product_views v left join public.public_products pp on pp.owner_id=v.owner_id and pp.product_id=v.product_id and pp.store_slug='violetta' where v.owner_id=v_owner and v.viewed_at>=start_ts and v.viewed_at<=ts group by v.product_id order by views desc,v.product_id limit 10)t;
return jsonb_build_object('period_start',start_ts,'first_observed_at',first_event,'sessions',sessions_n,'cart_sessions',cart_n,'checkout_sessions',checkout_n,'order_sessions',order_n,'mature_cart_sessions',mature_cart,'abandoned_cart_sessions',abandoned,'paid_orders',paid_n,'paid_total',paid_total,'average_ticket',case when paid_n>0 then pg_catalog.round(paid_total/paid_n,2)else null end,'top_products',top_products);
end;$$;
revoke all on function public.get_violetta_business_metrics(integer) from public,anon,authenticated;
grant execute on function public.get_violetta_business_metrics(integer)to authenticated;