-- Apply in one transaction after migration; never publish fixtures.
do $$declare w jsonb;d date;first_friday date;begin
 w:=private.presence_upload_calendar('2026-12-01',false);if w->>'mode'<>'final' or w->>'month'<>'2026-11' then raise exception 'Day 1';end if;
 for d in select generate_series(date '2026-12-02',date '2026-12-03',interval '1 day')::date loop
  w:=private.presence_upload_calendar(d,true);if w->>'mode'<>'closed' then raise exception 'Blackout';end if;
 end loop;
 for d in select generate_series(date '2026-12-04',date '2026-12-10',interval '1 day')::date loop
  w:=private.presence_upload_calendar(d,false);if w->>'mode'<>'weekly' or w->>'week'<>'2026-12-04' then raise exception 'Week window %',d;end if;
  perform private.validate_presence_upload_calendar(w,'2026-12','weekly','presenze','2026-12-04');
  perform private.validate_presence_upload_calendar(w,'2026-12','replacement','presenze','2026-12-04');
  begin perform private.validate_presence_upload_calendar(w,'2026-12','weekly','presenze','2026-11-27');raise exception 'Old week allowed';exception when others then if sqlerrm='Old week allowed' then raise;end if;end;
  begin perform private.validate_presence_upload_calendar(w,'2026-12','weekly','presenze','2026-12-11');raise exception 'Future week allowed';exception when others then if sqlerrm='Future week allowed' then raise;end if;end;
 end loop;
 if private.presence_upload_calendar('2026-12-11',false)->>'week'<>'2026-12-11' then raise exception 'Next Friday';end if;
 if private.presence_upload_calendar('2027-04-02',false)->>'mode'<>'weekly' then raise exception 'Day 2 Friday';end if;
 if private.presence_upload_calendar('2027-01-01',false)->>'month'<>'2026-12' then raise exception 'Year rollover';end if;
 if private.presence_upload_calendar('2027-01-02',false)->>'mode'<>'closed' then raise exception 'Friday day 1 must not open next Saturday';end if;
 if private.presence_upload_calendar('2027-01-08',false)->>'week'<>'2027-01-08' then raise exception 'First Friday >=2';end if;
 if private.presence_upload_calendar('2026-12-20',true)->>'mode'<>'final' then raise exception 'Admin monthly';end if;
 perform private.validate_presence_upload_calendar(private.presence_upload_calendar('2026-12-02',false),'2026-01','request','malattia',null);
 -- Across several years every weekly window advances only on Friday, including DST/leap boundaries.
 for d in select generate_series(date '2026-01-01',date '2029-12-31',interval '1 day')::date loop
  w:=private.presence_upload_calendar(d,false);
  if w->>'mode'='weekly' and (extract(isodow from (w->>'week')::date)<>5 or d-(w->>'week')::date not between 0 and 6) then raise exception 'Invalid range %',d;end if;
 end loop;
end $$;
-- Exercise both real trigger paths using disposable tables and server date.
create temporary table documents(site text,month text,stage text,category text,week_ending date);
create trigger guard before insert on pg_temp.documents for each row execute function private.enforce_presence_upload_mode();
create temporary table colleague_upload_intents(month text,stage text,category text,week_ending date);
create trigger guard before insert on pg_temp.colleague_upload_intents for each row execute function private.enforce_presence_upload_mode();
do $$declare w jsonb:=private.resolve_presence_upload_window('N153');stage text;begin
 stage:=case when w->>'mode'='final' then 'final' else 'weekly' end;
 if w->>'mode'<>'closed' then
 insert into pg_temp.documents values('N153',w->>'month',stage,'presenze',(w->>'week')::date);
 insert into pg_temp.colleague_upload_intents values(w->>'month',stage,'presenze',(w->>'week')::date);
 end if;
 begin insert into pg_temp.documents values('N153','2025-01','weekly','presenze','2025-01-03');raise exception 'Old client bypassed';exception when others then if sqlerrm='Old client bypassed' then raise;end if;end;
 begin insert into pg_temp.colleague_upload_intents values('2025-01','weekly','presenze','2025-01-03');raise exception 'Colleague bypassed';exception when others then if sqlerrm='Colleague bypassed' then raise;end if;end;
 insert into pg_temp.documents values('N153','2025-01','request','ferie',null);
end $$;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='worker' and active and site='N153' limit 1),true);
set local role authenticated;
do $$begin
 perform public.get_presence_upload_window('N153');
 begin perform public.get_presence_upload_window('N148');raise exception 'Other site exposed';exception when others then if sqlerrm not like 'Accesso non consentito%' then raise;end if;end;
end $$;
reset role;
select 'PASS calendar boundaries, weekly range, year/DST/leap transitions, admin monthly, both trigger paths, other documents and RPC access' as result;
rollback;
