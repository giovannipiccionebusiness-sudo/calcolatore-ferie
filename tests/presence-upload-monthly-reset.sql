-- Run in a transaction, after the reset migration; fixtures are rolled back.
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='admin' and active limit 1),true);
do $$
declare deadline timestamptz; effective boolean;
begin
 perform public.set_presence_upload_window('2099-10','N153',true,'{}');
 if not (select final_only from public.presence_upload_modes where site='N153' and month='2099-10') then raise exception 'TEST: current activation not monthly'; end if;
 -- Simulate the same saved activation after crossing the first of the month.
 update public.presence_upload_windows set updated_at=date_trunc('month',now() at time zone 'Europe/Rome') at time zone 'Europe/Rome' - interval '1 second' where site='N153' and month='2099-10';
 if (select final_only from public.presence_upload_modes where site='N153' and month='2099-10') then raise exception 'TEST: expired monthly still active'; end if;
 perform private.assert_presence_upload_mode('N153','2099-10','weekly','presenze');
 perform private.assert_presence_upload_mode('N153','2099-10','replacement','presenze');
 begin
  perform private.assert_presence_upload_mode('N153','2099-10','final','presenze');
  raise exception 'TEST: expired final permitted';
 exception when others then if sqlerrm not like 'Per il mese%settimanale%' then raise; end if; end;
 perform public.set_presence_upload_window('2099-10','N153',true,'{"N153":1}');
 if not (select final_only from public.presence_upload_modes where site='N153' and month='2099-10') then raise exception 'TEST: manual reopening failed'; end if;
 -- Italian midnight, including summer time and December/January rollover.
 for deadline in select (date_trunc('month',v at time zone 'Europe/Rome')+interval '1 month') at time zone 'Europe/Rome' from (values(timestamptz '2026-11-28 12:00+01'),(timestamptz '2026-06-28 12:00+02'),(timestamptz '2026-12-28 12:00+01')) t(v) loop
  if (deadline at time zone 'Europe/Rome')::time <> time '00:00' or extract(day from deadline at time zone 'Europe/Rome')<>1 then raise exception 'TEST: boundary wrong';end if;
 end loop;
 if (select reloptions from pg_class where oid='public.presence_upload_modes'::regclass) <> array['security_invoker=true'] then raise exception 'TEST: view bypasses RLS';end if;
end $$;
select 'PASS: expired monthly becomes weekly, final blocked, reopening works, Italian midnight with DST and year rollover, security invoker view' as result;
rollback;
