begin;
-- Effective mode expires at the first Italian midnight of the next month.
-- Evaluated by the database on every read and upload: no open app or scheduler required.
create view public.presence_upload_modes with (security_invoker=true) as
 select site,month,
 final_only and now() < ((date_trunc('month',updated_at at time zone 'Europe/Rome') + interval '1 month') at time zone 'Europe/Rome') as final_only,
 version,updated_by,updated_at
 from public.presence_upload_windows;
revoke all on public.presence_upload_modes from public,anon,authenticated;
grant select on public.presence_upload_modes to authenticated,service_role;
create or replace function private.assert_presence_upload_mode(p_site text,p_month text,p_stage text,p_category text)
returns void language plpgsql security definer set search_path='' as $$
declare only_final boolean;
begin
 if p_category is distinct from 'presenze' then return;end if;
 if p_stage is null or p_stage not in ('weekly','replacement','final') then raise exception 'Tipo di foglio presenze non valido';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('presence-upload:'||p_site||':'||p_month,0));
 select final_only into only_final from public.presence_upload_modes where site=p_site and month=p_month;
 if coalesce(only_final,false) and p_stage in ('weekly','replacement') then
  raise exception 'Per il mese % il responsabile ha aperto solo il foglio mensile definitivo. I caricamenti settimanali sono chiusi.',p_month;
 elsif not coalesce(only_final,false) and p_stage='final' then
  raise exception 'Per il mese % è attivo il caricamento settimanale. Il foglio mensile definitivo non è ancora aperto dal responsabile.',p_month;
 end if;
end $$;
revoke all on function private.assert_presence_upload_mode(text,text,text,text) from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
