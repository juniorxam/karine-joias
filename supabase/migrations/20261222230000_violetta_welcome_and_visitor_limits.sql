create schema if not exists private;
create table if not exists private.violetta_welcome_deliveries(user_id uuid primary key references auth.users(id) on delete cascade, attempts integer not null default 0 check(attempts>=0), first_attempt_at timestamptz,last_attempt_at timestamptz,claim_token uuid,sent_at timestamptz);
alter table private.violetta_welcome_deliveries enable row level security;
revoke all on private.violetta_welcome_deliveries from public,anon,authenticated;
create table if not exists private.violetta_welcome_budget(scope text primary key check(scope in('minute','day')),bucket_start timestamptz not null,hits integer not null check(hits>0));
alter table private.violetta_welcome_budget enable row level security;
revoke all on private.violetta_welcome_budget from public,anon,authenticated;
create or replace function public.claim_violetta_welcome_email(p_user_id uuid,p_claim_token uuid) returns text language plpgsql security definer set search_path='' as $$
declare previous_sent boolean; delivery private.violetta_welcome_deliveries%rowtype; ts timestamptz:=pg_catalog.now(); accepted integer;
begin
if p_user_id is null or p_claim_token is null then return 'denied'; end if;
select (coalesce(u.raw_user_meta_data->>'welcome_email_sent','false')='true') into previous_sent from auth.users u where u.id=p_user_id and u.email_confirmed_at is not null and u.email is not null and exists(select 1 from private.violetta_customer_accounts a where a.customer_id=u.id and a.owner_id=private.violetta_store_owner());
if not found then return 'denied'; end if;
if previous_sent then return 'sent'; end if;
insert into private.violetta_welcome_deliveries(user_id) values(p_user_id) on conflict(user_id) do nothing;
select * into strict delivery from private.violetta_welcome_deliveries where user_id=p_user_id for update;
if delivery.sent_at is not null then return 'sent'; end if;
if delivery.last_attempt_at is not null and delivery.last_attempt_at>ts-interval '2 minutes' then return 'busy';end if;
if delivery.attempts>=3 or(delivery.first_attempt_at is not null and ts>=delivery.first_attempt_at+interval '23 hours')then return 'rate_limited';end if;
insert into private.violetta_welcome_budget as b(scope,bucket_start,hits)values('minute',pg_catalog.date_trunc('minute',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<8 returning hits into accepted;
if not found then return 'rate_limited';end if;
insert into private.violetta_welcome_budget as b(scope,bucket_start,hits)values('day',pg_catalog.date_trunc('day',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<80 returning hits into accepted;
if not found then return 'rate_limited';end if;
update private.violetta_welcome_deliveries set attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,ts),last_attempt_at=ts,claim_token=p_claim_token where user_id=p_user_id;
return 'claimed';end;$$;
create or replace function public.finish_violetta_welcome_email(p_user_id uuid,p_claim_token uuid)returns boolean language plpgsql security definer set search_path='' as $$begin update private.violetta_welcome_deliveries set sent_at=pg_catalog.now(),claim_token=null where user_id=p_user_id and claim_token=p_claim_token and sent_at is null;return found;end;$$;
revoke all on function public.claim_violetta_welcome_email(uuid,uuid)from public,anon,authenticated;
revoke all on function public.finish_violetta_welcome_email(uuid,uuid)from public,anon,authenticated;
grant execute on function public.claim_violetta_welcome_email(uuid,uuid)to service_role;
grant execute on function public.finish_violetta_welcome_email(uuid,uuid)to service_role;

create table if not exists public.violetta_daily_visitors(visit_day date not null,visitor_id uuid not null,page_views integer not null default 1,last_seen_at timestamptz not null default pg_catalog.now(),primary key(visit_day,visitor_id));
alter table public.violetta_daily_visitors enable row level security;
revoke all on public.violetta_daily_visitors from anon,authenticated;
create table if not exists private.violetta_visitor_budget(scope text primary key check(scope in('minute','day')),bucket_start timestamptz not null,hits integer not null check(hits>0));
alter table private.violetta_visitor_budget enable row level security;
revoke all on private.violetta_visitor_budget from public,anon,authenticated;
create or replace function public.record_violetta_visit(p_visitor_id uuid)returns void language plpgsql security definer set search_path='' as $$declare ts timestamptz:=pg_catalog.now();local_visit_day date:=pg_catalog.timezone('America/Sao_Paulo',ts)::date;accepted integer;begin
if p_visitor_id is null then return;end if;
if exists(select 1 from public.violetta_daily_visitors v where v.visit_day=local_visit_day and v.visitor_id=p_visitor_id and(v.last_seen_at>ts-interval '20 seconds' or v.page_views>=500))then return;end if;
insert into private.violetta_visitor_budget as b(scope,bucket_start,hits)values('minute',pg_catalog.date_trunc('minute',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<180 returning hits into accepted;
if not found then return;end if;
insert into private.violetta_visitor_budget as b(scope,bucket_start,hits)values('day',pg_catalog.date_trunc('day',ts),1)on conflict(scope)do update set hits=case when b.bucket_start=excluded.bucket_start then b.hits+1 else 1 end,bucket_start=excluded.bucket_start where b.bucket_start<>excluded.bucket_start or b.hits<12000 returning hits into accepted;
if not found then return;end if;
insert into public.violetta_daily_visitors as v(visit_day,visitor_id,page_views,last_seen_at)values(local_visit_day,p_visitor_id,1,ts)on conflict(visit_day,visitor_id)do update set page_views=least(v.page_views+1,500),last_seen_at=ts where v.last_seen_at<=ts-interval '20 seconds' and v.page_views<500;end;$$;
revoke all on function public.record_violetta_visit(uuid)from public;
grant execute on function public.record_violetta_visit(uuid)to anon,authenticated;
-- Existing live notification ledger; reproducible clean install.
create table if not exists public.order_email_notifications(order_id uuid not null references public.orders(id) on delete cascade,event_type text not null check(event_type in('created','paid')),attempts integer not null default 1,sent_at timestamptz,primary key(order_id,event_type));
alter table public.order_email_notifications enable row level security;
revoke all on public.order_email_notifications from anon,authenticated;
grant select,insert,update,delete on public.order_email_notifications to service_role;