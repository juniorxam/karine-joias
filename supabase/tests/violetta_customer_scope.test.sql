-- Execute only on a disposable local Supabase database.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(10);
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data) values
('ce8f43ab-e553-4328-b1b6-111111111111','violetta-scope-member@example.invalid',now(),'{"full_name":"Violetta Test Member","saved_addresses":[]}'::jsonb,'{}'::jsonb),
('ce8f43ab-e553-4328-b1b6-222222222222','violetta-scope-outsider@example.invalid',now(),'{"full_name":"Other System Test","saved_addresses":[],"store_slug":"violetta"}'::jsonb,'{}'::jsonb),
('ce8f43ab-e553-4328-b1b6-333333333333','violetta-scope-owner@example.invalid',now(),'{}'::jsonb,'{}'::jsonb),
('ce8f43ab-e553-4328-b1b6-444444444444','violetta-scope-unconfirmed@example.invalid',null,'{}'::jsonb,'{}'::jsonb);
do $$ begin
 if not exists(select 1 from public.storefront_settings where store_slug='violetta') then
  insert into public.storefront_settings(owner_id,store_slug) values ('ce8f43ab-e553-4328-b1b6-333333333333','violetta');
 end if;
 if private.violetta_store_owner() is null then raise exception 'Local fixture must have exactly one Violetta owner'; end if;
 perform set_config('test.violetta_scope_owner',private.violetta_store_owner()::text,true);
end $$;
select ok(not has_table_privilege('authenticated','private.violetta_customer_accounts','SELECT'),'Client cannot read enrollment table');
select ok(not has_table_privilege('authenticated','private.violetta_customer_accounts','INSERT'),'Client cannot write enrollment table');
select ok(not has_function_privilege('anon','public.register_violetta_customer()','EXECUTE'),'Anonymous role cannot enroll');
select set_config('request.jwt.claims','{"sub":"ce8f43ab-e553-4328-b1b6-222222222222","role":"authenticated","is_anonymous":false}',true);
set local role authenticated;
select throws_ok('select * from public.list_violetta_registered_customers()','42501','Acesso não autorizado','Ordinary user cannot list clients');
select throws_ok('select * from public.list_violetta_customer_purchase_totals()','42501','Acesso não autorizado','Ordinary user cannot list totals');
reset role;
select set_config('request.jwt.claims','{"sub":"ce8f43ab-e553-4328-b1b6-444444444444","role":"authenticated","is_anonymous":false}',true);
set local role authenticated;
select throws_ok('select public.register_violetta_customer()','42501','Conta autenticada e e-mail confirmado são necessários','Unconfirmed email cannot enroll');
reset role;
select set_config('request.jwt.claims','{"sub":"ce8f43ab-e553-4328-b1b6-111111111111","role":"authenticated","is_anonymous":false}',true);
set local role authenticated;
select ok(public.register_violetta_customer(),'Confirmed account enrolls itself');
select ok(public.register_violetta_customer(),'Repeated login idempotent');
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.violetta_scope_owner'),'role','authenticated','is_anonymous',false)::text,true);
set local role authenticated;
select ok((select count(*) from public.list_violetta_registered_customers() where customer_id in ('ce8f43ab-e553-4328-b1b6-111111111111','ce8f43ab-e553-4328-b1b6-222222222222'))=1 and exists(select 1 from public.list_violetta_registered_customers() where customer_id='ce8f43ab-e553-4328-b1b6-111111111111'),'Member visible, unrelated metadata lookalike excluded');
select ok(exists(select 1 from public.list_violetta_customer_purchase_totals() where customer_id='ce8f43ab-e553-4328-b1b6-111111111111' and order_count=0) and not exists(select 1 from public.list_violetta_customer_purchase_totals() where customer_id='ce8f43ab-e553-4328-b1b6-222222222222'),'Totals only for verified directory customers');
reset role;
select * from finish();
rollback;