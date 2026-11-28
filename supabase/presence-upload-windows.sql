begin;
create table public.presence_upload_windows(
 site text not null check(site in ('N153','N148','N154')),
 month text not null check(month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 final_only boolean not null default false,
 version integer not null default 1 check(version>0),
 updated_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now(),
 primary key(site,month)
);
alter table public.presence_upload_windows enable row level security;
revoke all on public.presence_upload_windows from public,anon,authenticated;
grant select,insert,update on public.presence_upload_windows to authenticated;
grant all on public.presence_upload_windows to service_role;
create policy presence_upload_window_read on public.presence_upload_windows for select to authenticated using(
 (select private.is_admin()) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role='worker' and p.site=presence_upload_windows.site)
);
create policy presence_upload_window_insert on public.presence_upload_windows for insert to authenticated with check((select private.is_admin()) and updated_by=(select auth.uid()));
create policy presence_upload_window_update on public.presence_upload_windows for update to authenticated using((select private.is_admin())) with check((select private.is_admin()) and updated_by=(select auth.uid()));

create function public.set_presence_upload_window(p_month text,p_site text,p_final_only boolean,p_expected_versions jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare target text; targets text[]; previous_version integer; expected integer; result jsonb;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_final_only is null or jsonb_typeof(p_expected_versions) is distinct from 'object' then raise exception 'Mese o modalità non validi';end if;
 if nullif(p_site,'') is null then targets:=array['N148','N153','N154'];
 elsif p_site in ('N153','N148','N154') then targets:=array[p_site];
 else raise exception 'CDC non valido';end if;
 foreach target in array targets loop
  perform pg_advisory_xact_lock(hashtextextended('presence-upload:'||target||':'||p_month,0));
  select version into previous_version from public.presence_upload_windows where site=target and month=p_month for update;
  previous_version:=coalesce(previous_version,0);expected:=coalesce((p_expected_versions->>target)::integer,0);
  if previous_version<>expected then raise exception 'Modalità modificata da un altro dispositivo: aggiorna e riprova';end if;
  insert into public.presence_upload_windows(site,month,final_only,version,updated_by,updated_at)
  values(target,p_month,p_final_only,previous_version+1,auth.uid(),now())
  on conflict(site,month) do update set final_only=excluded.final_only,version=excluded.version,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 end loop;
 select jsonb_agg(to_jsonb(w) order by w.site) into result from public.presence_upload_windows w where w.month=p_month and w.site=any(targets);
 return result;
end $$;
revoke all on function public.set_presence_upload_window(text,text,boolean,jsonb) from public,anon;
grant execute on function public.set_presence_upload_window(text,text,boolean,jsonb) to authenticated;

-- Private trigger code reads the configuration even for delegated service uploads.
create function private.assert_presence_upload_mode(p_site text,p_month text,p_stage text,p_category text)
returns void language plpgsql security definer set search_path='' as $$
declare only_final boolean;
begin
 if p_category is distinct from 'presenze' then return;end if;
 if p_stage is null or p_stage not in ('weekly','replacement','final') then raise exception 'Tipo di foglio presenze non valido';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('presence-upload:'||p_site||':'||p_month,0));
 select final_only into only_final from public.presence_upload_windows where site=p_site and month=p_month;
 if coalesce(only_final,false) and p_stage in ('weekly','replacement') then
  raise exception 'Per il mese % il responsabile ha aperto solo il foglio mensile definitivo. I caricamenti settimanali sono chiusi.',p_month;
 elsif not coalesce(only_final,false) and p_stage='final' then
  raise exception 'Per il mese % è attivo il caricamento settimanale. Il foglio mensile definitivo non è ancora aperto dal responsabile.',p_month;
 end if;
end $$;
revoke all on function private.assert_presence_upload_mode(text,text,text,text) from public,anon,authenticated;
create function private.enforce_presence_upload_mode() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='documents' then
  perform private.assert_presence_upload_mode(new.site,new.month,new.stage,new.category);
 else
  -- Colleague uploads are currently limited to N153 by colleague_directory.
  perform private.assert_presence_upload_mode('N153',new.month,new.stage,new.category);
 end if;
 return new;
end $$;
revoke all on function private.enforce_presence_upload_mode() from public,anon,authenticated;
create trigger enforce_presence_upload_mode before insert on public.documents for each row execute function private.enforce_presence_upload_mode();
create trigger enforce_presence_upload_mode before insert on public.colleague_upload_intents for each row execute function private.enforce_presence_upload_mode();
create function private.audit_presence_upload_mode() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_log(actor_id,action,target_id,details) values(auth.uid(),'presence_upload_mode',null,jsonb_build_object('site',new.site,'month',new.month,'final_only',new.final_only,'version',new.version));
 return new;
end $$;
revoke all on function private.audit_presence_upload_mode() from public,anon,authenticated;
create trigger audit_presence_upload_mode after insert or update on public.presence_upload_windows for each row execute function private.audit_presence_upload_mode();
commit;
