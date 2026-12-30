begin;
-- Only this transaction sees the weekly setting; the administrator's saved mode is preserved.
update public.presence_upload_windows set final_only=false where site='N153' and month=to_char(now() at time zone 'Europe/Rome','YYYY-MM');
create temporary table weekly_single_fixture as
 select p.id worker_id,gen_random_uuid() first_id,gen_random_uuid() next_id,gen_random_uuid() stale_id,
 private.resolve_presence_upload_window('N153')->>'month' as period_month,
 (private.resolve_presence_upload_window('N153')->>'week')::date as week_ending
 from public.profiles p where p.role='worker' and p.active and p.site='N153'
 and not exists(select 1 from public.documents d where d.worker_id=p.id and d.category='presenze' and d.stage in ('weekly','replacement') and d.week_ending=(private.resolve_presence_upload_window('N153')->>'week')::date)
 limit 1;
grant select on weekly_single_fixture to authenticated;
insert into storage.objects(bucket_id,name)
 select 'private-documents',f.worker_id::text||'/'||f.period_month||'/'||key::text||'.pdf'
 from weekly_single_fixture f cross join lateral unnest(array[f.first_id,f.next_id,f.stale_id]) key;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',worker_id,'role','authenticated')::text from weekly_single_fixture),true);
set local role authenticated;
do $test$
declare f record;blocked boolean;
begin
 select * into strict f from weekly_single_fixture;
 if f.week_ending is null then raise exception 'Fixture requires an open weekly calendar';end if;
 insert into public.documents(id,worker_id,site,month,category,stage,week_ending,file_path,file_name,"authorization")
 values(f.first_id,f.worker_id,'N153',f.period_month,'presenze','weekly',f.week_ending,f.worker_id::text||'/'||f.period_month||'/'||f.first_id::text||'.pdf','test-first.pdf','not_applicable');
 blocked:=false;
 begin
  insert into public.documents(id,worker_id,site,month,category,stage,week_ending,file_path,file_name,"authorization")
  values(f.next_id,f.worker_id,'N153',f.period_month,'presenze','weekly',f.week_ending,f.worker_id::text||'/'||f.period_month||'/'||f.next_id::text||'.pdf','test-duplicate.pdf','not_applicable');
 exception when others then if sqlerrm like 'Hai già caricato il foglio presenze%' then blocked:=true;else raise;end if;end;
 if not blocked then raise exception 'Duplicate weekly initial accepted';end if;
 insert into public.documents(id,worker_id,site,month,category,stage,week_ending,replaces,file_path,file_name,"authorization")
 values(f.next_id,f.worker_id,'N153',f.period_month,'presenze','replacement',f.week_ending,f.first_id,f.worker_id::text||'/'||f.period_month||'/'||f.next_id::text||'.pdf','test-replacement.pdf','not_applicable');
 blocked:=false;
 begin
  insert into public.documents(id,worker_id,site,month,category,stage,week_ending,replaces,file_path,file_name,"authorization")
  values(f.stale_id,f.worker_id,'N153',f.period_month,'presenze','replacement',f.week_ending,f.first_id,f.worker_id::text||'/'||f.period_month||'/'||f.stale_id::text||'.pdf','test-stale.pdf','not_applicable');
 exception when others then if sqlerrm='Invalid replacement target' then blocked:=true;else raise;end if;end;
 if not blocked then raise exception 'Stale weekly replacement accepted';end if;
 if not exists(select 1 from public.documents where id=f.first_id) or not exists(select 1 from public.documents where id=f.next_id and replaces=f.first_id) then raise exception 'Weekly original or link lost';end if;
end $test$;
rollback;
select 'PASS: one initial weekly upload, duplicate refused, replacement accepted with original retained, stale replacement refused. All fixture and mode changes rolled back.' result;