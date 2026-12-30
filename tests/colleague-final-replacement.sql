begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $test$
declare actor_id uuid; recipient_key text; first_job jsonb; next_job jsonb; receipt jsonb;
begin
 with actors as materialized(select id from public.profiles where active and role='worker' and site='N153' and can_upload_for_colleagues and nullif(public.colleague_workplace(id,null),'') is not null)
 select p.id,t.recipient_key into actor_id,recipient_key from actors p
 cross join lateral public.colleague_directory(p.id) t
 where t.account_id is not null
 and not exists(select 1 from public.documents d where d.worker_id=t.account_id and d.month='2026-12' and d.category='presenze' and d.stage='final')
 limit 1;
 if actor_id is null then raise exception 'Missing colleague fixture';end if;
 first_job:=public.colleague_prepare_document(actor_id,recipient_key,'2026-12',null,'final','test-first.pdf','application/pdf',32,'presenze','');
 insert into storage.objects(bucket_id,name,metadata) values('private-documents',first_job->>'path','{"size":32,"mimetype":"application/pdf"}'::jsonb);
 receipt:=public.colleague_finish(actor_id,(first_job->>'id')::uuid,false);
 next_job:=public.colleague_prepare_document(actor_id,recipient_key,'2026-12',null,'final','test-next.pdf','application/pdf',32,'presenze','');
 if (next_job->>'duplicate')::boolean is not true then raise exception 'Existing final not detected for colleague';end if;
 insert into storage.objects(bucket_id,name,metadata) values('private-documents',next_job->>'path','{"size":32,"mimetype":"application/pdf"}'::jsonb);
 receipt:=public.colleague_finish(actor_id,(next_job->>'id')::uuid,true);
 if not exists(select 1 from public.documents where id=(next_job->>'id')::uuid and stage='final' and replaces=(first_job->>'id')::uuid and review_status='pending') then raise exception 'Colleague final replacement not linked';end if;
 if not exists(select 1 from public.documents where id=(first_job->>'id')::uuid) then raise exception 'Colleague original missing';end if;
end $test$;
rollback;
select 'PASS colleague first final and confirmed replacement preserve originals and predecessor link; all changes rolled back' result;