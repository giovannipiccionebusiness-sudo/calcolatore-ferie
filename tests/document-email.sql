select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='admin' and active limit 1),true);
set local role authenticated;
do $$declare r jsonb;v integer;begin
 if not exists(select 1 from public.document_email_recipients where site='N153' and lower(to_email)='jaku@dussmann.it' and recipient_name='Marije') then raise exception 'Missing N153 default';end if;
 select version into v from public.document_email_recipients where site='N153';
 r:=public.set_document_email_recipient('N153','test@example.test','Prova',v);
 if (r->>'version')::integer<>v+1 then raise exception 'Version not incremented';end if;
 begin perform public.set_document_email_recipient('N153','other@example.test','Prova',v);raise exception 'Stale write accepted';exception when others then if sqlerrm not like 'Destinatario modificato%' then raise;end if;end;
 begin perform public.set_document_email_recipient('N153','test@example.test'||chr(10)||'Bcc: other@example.test','Prova',v+1);raise exception 'Email injection';exception when others then if sqlerrm not like 'Destinatario non valido%' then raise;end if;end;
 if exists(select 1 from public.document_email_recipients where site='N148') then raise exception 'CDC setting leaked';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='worker' and active limit 1),true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.document_email_recipients) then raise exception 'Worker read recipient';end if;
 begin perform public.set_document_email_recipient('N148','other@example.test','Prova',0);raise exception 'Worker changed recipient';exception when others then if sqlerrm not like 'Operazione riservata%' then raise;end if;end;
end $$;
reset role;
select 'PASS N153 Marije default, persisted admin setting, CAS, CDC isolation, injection rejection and worker denial' as result;
rollback;
