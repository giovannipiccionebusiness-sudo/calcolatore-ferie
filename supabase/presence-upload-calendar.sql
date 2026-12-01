begin;
-- One Italian calendar shared by the API, upload triggers and reminder queue.
create function private.presence_upload_calendar(p_day date,p_final_only boolean)
returns jsonb language plpgsql immutable set search_path='' as $$
declare first_friday date; friday date; target_month text; mode text; message text;
begin
 first_friday:=date_trunc('month',p_day)::date+1;
 first_friday:=first_friday+((5-extract(isodow from first_friday)::integer+7)%7);
 target_month:=to_char(p_day,'YYYY-MM');
 if extract(day from p_day)=1 then
  mode:='final';target_month:=to_char(p_day-1,'YYYY-MM');message:='Oggi è aperto solo il definitivo mensile di '||target_month||'. Settimanali disattivati.';
 elsif p_day<first_friday then
  mode:='closed';message:='Caricamenti presenze sospesi. Il settimanale riparte venerdì '||to_char(first_friday,'DD/MM/YYYY')||'.';
 elsif p_final_only then
  mode:='final';message:='È aperto solo il definitivo mensile di '||target_month||'. Settimanali disattivati.';
 else
  mode:='weekly';friday:=p_day-((extract(isodow from p_day)::integer+2)%7);
  message:='È caricabile solo la settimana dal '||to_char(friday-4,'DD/MM/YYYY')||' al '||to_char(friday+2,'DD/MM/YYYY')||', fino a giovedì '||to_char(friday+6,'DD/MM/YYYY')||'.';
 end if;
 return jsonb_build_object('mode',mode,'month',target_month,'week',friday,'message',message,'next_open',case when mode='closed' then first_friday end,'today',p_day);
end $$;
revoke all on function private.presence_upload_calendar(date,boolean) from public,anon,authenticated;

create function private.resolve_presence_upload_window(p_site text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare day date:=(now() at time zone 'Europe/Rome')::date; only_final boolean;
begin
 select final_only and to_char(updated_at at time zone 'Europe/Rome','YYYY-MM')=to_char(day,'YYYY-MM') into only_final from public.presence_upload_windows where site=p_site and month=to_char(day,'YYYY-MM');
 return private.presence_upload_calendar(day,coalesce(only_final,false));
end $$;
revoke all on function private.resolve_presence_upload_window(text) from public,anon,authenticated;
create function private.get_presence_upload_window(p_site text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_site is null or p_site not in ('N148','N153','N154') or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and (p.role='admin' or (p.role='worker' and p.site=p_site))) then raise exception 'Accesso non consentito';end if;
 return private.resolve_presence_upload_window(p_site);
end $$;
revoke all on function private.get_presence_upload_window(text) from public,anon;
grant execute on function private.get_presence_upload_window(text) to authenticated;
create function public.get_presence_upload_window(p_site text) returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_presence_upload_window(p_site); $$;
revoke all on function public.get_presence_upload_window(text) from public,anon;
grant execute on function public.get_presence_upload_window(text) to authenticated;

create function private.validate_presence_upload_calendar(w jsonb,p_month text,p_stage text,p_category text,p_week date)
returns void language plpgsql immutable set search_path='' as $$
begin
 if p_category is distinct from 'presenze' then return;end if;
 if p_stage is null or p_stage not in ('weekly','replacement','final') then raise exception 'Tipo di foglio presenze non valido';end if;
 if w->>'mode'='closed' then raise exception '%',w->>'message';end if;
 if p_month is distinct from w->>'month' then raise exception 'Per questo caricamento è consentito solo il mese %.',w->>'month';end if;
 if w->>'mode'='final' and p_stage<>'final' then raise exception '%',w->>'message';end if;
 if w->>'mode'='weekly' then
  if p_stage='final' then raise exception 'Il definitivo mensile è chiuso. %',w->>'message';end if;
  if p_week is distinct from (w->>'week')::date then raise exception '%',w->>'message';end if;
 end if;
end $$;
revoke all on function private.validate_presence_upload_calendar(jsonb,text,text,text,date) from public,anon,authenticated;
create or replace function private.enforce_presence_upload_mode() returns trigger language plpgsql security definer set search_path='' as $$
declare site text;w jsonb;
begin
 if new.category is distinct from 'presenze' then return new;end if;
 if tg_table_name='documents' then site:=new.site;else site:='N153';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('presence-upload:'||site||':'||new.month,0));
 w:=private.resolve_presence_upload_window(site);
 perform private.validate_presence_upload_calendar(w,new.month,new.stage,new.category,new.week_ending);
 return new;
end $$;
revoke all on function private.enforce_presence_upload_mode() from public,anon,authenticated;
-- Preserve the existing view's permissions and columns for admin version leases.
create or replace view public.presence_upload_modes with (security_invoker=true) as
 select site,month,
 case when extract(day from now() at time zone 'Europe/Rome')=1 then month=to_char((now() at time zone 'Europe/Rome')::date-1,'YYYY-MM')
 else final_only and month=to_char(now() at time zone 'Europe/Rome','YYYY-MM') and to_char(updated_at at time zone 'Europe/Rome','YYYY-MM')=month end as final_only,
 version,updated_by,updated_at from public.presence_upload_windows;
create or replace function private.send_missing_presence_reminders(p_month text,p_period text,p_site text,p_workers uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare person record; stamp uuid; saved integer:=0; skipped integer:=0; devices integer:=0; n integer; body text; ref text; actor uuid:=auth.uid(); reference_week date; upload_window jsonb;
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
  upload_window:=private.resolve_presence_upload_window(person.site);if upload_window->>'mode'='closed' or upload_window->>'month'<>p_month or (upload_window->>'mode'='final')<>(p_period='final') or (p_period<>'final' and upload_window->>'week'<>p_period) then skipped:=skipped+1;continue;end if;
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

notify pgrst,'reload schema';
commit;
