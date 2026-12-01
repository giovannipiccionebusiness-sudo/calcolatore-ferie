begin;
create table public.document_email_recipients(
 site text primary key check(site in ('N148','N153','N154')),
 to_email text not null check(to_email ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
 recipient_name text not null default '' check(length(recipient_name)<=80 and recipient_name !~ '[\r\n]'),
 version integer not null default 1 check(version>0),
 updated_by uuid references public.profiles(id),updated_at timestamptz not null default now()
);
alter table public.document_email_recipients enable row level security;
revoke all on public.document_email_recipients from public,anon,authenticated;
grant select,insert,update on public.document_email_recipients to authenticated;
grant all on public.document_email_recipients to service_role;
create policy document_email_read on public.document_email_recipients for select to authenticated using((select private.is_admin()));
create policy document_email_insert on public.document_email_recipients for insert to authenticated with check((select private.is_admin()) and updated_by=(select auth.uid()));
create policy document_email_update on public.document_email_recipients for update to authenticated using((select private.is_admin())) with check((select private.is_admin()) and updated_by=(select auth.uid()));
insert into public.document_email_recipients(site,to_email,recipient_name) values('N153','Jaku@dussmann.it','Marije');
create function public.set_document_email_recipient(p_site text,p_email text,p_name text,p_version integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous integer; r public.document_email_recipients;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 if p_site is null or p_site not in ('N148','N153','N154') or p_email is null or trim(p_email) !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' or p_name is null or length(p_name)>80 or p_name ~ '[\r\n]' then raise exception 'Destinatario non valido';end if;
 perform pg_advisory_xact_lock(hashtextextended('document-email:'||p_site,0));
 select version into previous from public.document_email_recipients where site=p_site for update;
 if coalesce(previous,0) is distinct from p_version then raise exception 'Destinatario modificato da un altro dispositivo: aggiorna e riprova';end if;
 insert into public.document_email_recipients(site,to_email,recipient_name,version,updated_by,updated_at) values(p_site,trim(p_email),trim(p_name),coalesce(previous,0)+1,auth.uid(),now())
 on conflict(site) do update set to_email=excluded.to_email,recipient_name=excluded.recipient_name,version=excluded.version,updated_by=excluded.updated_by,updated_at=excluded.updated_at returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.set_document_email_recipient(text,text,text,integer) from public,anon;
grant execute on function public.set_document_email_recipient(text,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
