begin;
create table public.presence_reminder_history (
 worker_id uuid not null references public.profiles(id),
 month text not null check(month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 period text not null,
 channel text not null check(channel in ('push','whatsapp')),
 actor_id uuid not null references public.profiles(id),
 request_id uuid not null default gen_random_uuid(),
 created_at timestamptz not null default now(),
 primary key(worker_id,month,period,channel),
 check(period='final' or (period ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' and left(period,7)=month))
);
alter table public.presence_reminder_history enable row level security;
revoke all on public.presence_reminder_history from public,anon,authenticated;
grant select,insert on public.presence_reminder_history to authenticated;
grant all on public.presence_reminder_history to service_role;
create policy reminder_history_read on public.presence_reminder_history for select to authenticated using((select private.is_admin()));
create policy reminder_history_whatsapp on public.presence_reminder_history for insert to authenticated with check((select private.is_admin()) and actor_id=(select auth.uid()) and channel='whatsapp');

-- All recipients are rechecked in the same transaction. The unique history key
-- prevents repeat sends from retries, other devices and other administrators.
create function private.send_missing_presence_reminders(p_month text,p_period text,p_site text,p_workers uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare person record; stamp uuid; saved integer:=0; skipped integer:=0; devices integer:=0; n integer; body text; ref text; actor uuid:=auth.uid(); reference_week date;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_period is null or p_workers is null or cardinality(p_workers)>500 or (nullif(p_site,'') is not null and p_site not in ('N148','N153','N154')) then raise exception 'Periodo o destinatari non validi';end if;
 if p_period='final' then ref:='mensile definitivo di '||p_month;
 else
  if p_period !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or left(p_period,7)<>p_month or extract(isodow from p_period::date)<>5 then raise exception 'Settimana non valida';end if;
  reference_week:=p_period::date;ref:='della settimana dal '||to_char(p_period::date-4,'DD/MM/YYYY')||' al '||to_char(p_period::date+2,'DD/MM/YYYY');
 end if;
 for person in select id,site from public.profiles where id=any(p_workers) and active and role='worker' and (nullif(p_site,'') is null or site=p_site) order by id loop
  perform pg_advisory_xact_lock(hashtextextended('presence-reminder:'||person.id||':'||p_month||':'||p_period,0));
  if exists(select 1 from public.documents d where d.worker_id=person.id and d.category='presenze' and d.month=p_month and d.review_status<>'rejected' and ((p_period='final' and d.stage='final') or (p_period<>'final' and d.stage in ('weekly','replacement') and d.week_ending=reference_week))) then skipped:=skipped+1;continue;end if;
  -- Do not request a type of sheet that is currently closed.
  if coalesce((select final_only from public.presence_upload_modes where site=person.site and month=p_month),false) <> (p_period='final') then skipped:=skipped+1;continue;end if;
  stamp:=gen_random_uuid();
  insert into public.presence_reminder_history(worker_id,month,period,channel,actor_id,request_id) values(person.id,p_month,p_period,'push',actor,stamp) on conflict do nothing;
  get diagnostics n=row_count;if n=0 then skipped:=skipped+1;continue;end if;
  body:='Ti ricordo di caricare il foglio presenze '||ref||', compilato e firmato, su Lavoro Facile. Grazie!';
  insert into public.app_notifications(user_id,event_key,kind,title,body,created_by) values(person.id,'admin:'||stamp,'custom','Sollecito foglio presenze',body,actor);
  insert into public.test_push_queue(subscription_id,kind,event_key,message,target_month,created_by)
   select s.id,'custom','admin:'||stamp,body,null,actor from public.test_push_subscriptions s where s.user_id=person.id and s.app_scope='production' and s.push_keys is not null on conflict do nothing;
  get diagnostics n=row_count;devices:=devices+n;saved:=saved+1;
 end loop;
 return jsonb_build_object('saved',saved,'skipped',skipped,'queued_devices',devices);
end $$;
revoke all on function private.send_missing_presence_reminders(text,text,text,uuid[]) from public,anon;
grant execute on function private.send_missing_presence_reminders(text,text,text,uuid[]) to authenticated;
create function public.send_missing_presence_reminders(p_month text,p_period text,p_site text,p_workers uuid[]) returns jsonb language sql security invoker set search_path='' as $$ select private.send_missing_presence_reminders(p_month,p_period,p_site,p_workers); $$;
revoke all on function public.send_missing_presence_reminders(text,text,text,uuid[]) from public,anon;
grant execute on function public.send_missing_presence_reminders(text,text,text,uuid[]) to authenticated;

create function private.presence_service_notification_report(p_day date,p_site text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 if p_day is null or (nullif(p_site,'') is not null and p_site not in ('N148','N153','N154')) then raise exception 'Filtro non valido';end if;
 select coalesce(jsonb_agg(to_jsonb(r) order by r.notice_at desc),'[]'::jsonb) into result from (
 select p.full_name as name,p.site,n.title,n.created_at as notice_at,n.read_at as opened_at,h.month,h.period,
 (select count(*) from public.test_push_subscriptions s where s.user_id=p.id and s.app_scope='production' and s.push_keys is not null) as devices,
 (select jsonb_build_object('sent',count(*) filter(where q.state='sent'),'failed',count(*) filter(where q.state='failed'),'pending',count(*) filter(where q.state in ('pending','sending')),'skipped',count(*) filter(where q.state='skipped')) from public.test_push_queue q join public.test_push_subscriptions s on s.id=q.subscription_id where q.event_key=n.event_key and s.user_id=n.user_id) as push
 from public.app_notifications n join public.profiles p on p.id=n.user_id
 left join public.presence_reminder_history h on n.event_key='admin:'||h.request_id::text and h.worker_id=n.user_id and h.channel='push'
 where n.created_by is not null and n.kind in ('custom','monthly_request')
 and n.created_at >= (p_day::timestamp at time zone 'Europe/Rome') and n.created_at < ((p_day+1)::timestamp at time zone 'Europe/Rome')
 and (nullif(p_site,'') is null or p.site=p_site)
 order by n.created_at desc limit 500
 ) r;
 return result;
end $$;
revoke all on function private.presence_service_notification_report(date,text) from public,anon;
grant execute on function private.presence_service_notification_report(date,text) to authenticated;
create function public.presence_service_notification_report(p_day date,p_site text) returns jsonb language sql security invoker set search_path='' as $$ select private.presence_service_notification_report(p_day,p_site); $$;
revoke all on function public.presence_service_notification_report(date,text) from public,anon;
grant execute on function public.presence_service_notification_report(date,text) to authenticated;
notify pgrst,'reload schema';
commit;
