-- Remove a duplicate from the active registry, retaining original bytes and audit metadata.
-- No direct DELETE grant: the checked operation is the only authenticated entry point.
create or replace function private.delete_duplicate_document(p_document uuid,p_expected_version integer,p_expected_review text,p_expected_authorization text)
returns uuid language plpgsql security definer set search_path='' as $$
declare d public.documents; drive jsonb;
begin
 if auth.uid() is null or not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 select * into d from public.documents where id=p_document for update;
 if not found then raise exception 'Caricamento non disponibile: aggiorna l’elenco';end if;
 if d.classification_version is distinct from p_expected_version or d.review_status is distinct from p_expected_review or d."authorization" is distinct from p_expected_authorization then raise exception 'Documento modificato: aggiorna l’elenco e riprova';end if;
 if exists(select 1 from public.documents where replaces=d.id)
 or exists(select 1 from public.colleague_upload_intents where previous_document=d.id)
 or exists(select 1 from public.test_monthly_closures where document_id=d.id)
 or exists(select 1 from public.hour_budget_days where document_id=d.id)
 or exists(select 1 from public.leave_ledger where document_id=d.id)
 or exists(select 1 from public.leave_document_links where document_id=d.id)
 or exists(select 1 from public.worker_week_changes where document_id=d.id)
 or exists(select 1 from public.test_worker_week_changes where document_id=d.id)
 then raise exception 'Il documento è collegato a sostituzioni, presenze, conteggi o chiusure. Rimuovi prima questi collegamenti oppure elimina l’altro duplicato.';end if;
 select to_jsonb(j) into drive from public.drive_archive_jobs j where document_id=d.id for update;
 insert into public.audit_log(actor_id,action,target_id,details)
 values(auth.uid(),'document_deleted',d.id,jsonb_build_object('reason','duplicate_or_incorrect_upload','document',to_jsonb(d),'drive_archive',drive,'original_preserved',true));
 update public.app_notifications n set read_at=now()
 where n.read_at is null and n.kind in ('admin_review','admin_authorization')
 and (n.event_key=n.kind||':'||d.id::text or n.event_key like n.kind||':'||d.id::text||':%');
 delete from public.test_push_queue q where q.kind in ('admin_review','admin_authorization')
 and (q.event_key=q.kind||':'||d.id::text or q.event_key like q.kind||':'||d.id::text||':%');
 delete from public.drive_archive_jobs where document_id=d.id;
 delete from public.documents where id=d.id;
 return d.id;
end $$;
revoke all on function private.delete_duplicate_document(uuid,integer,text,text) from public,anon;
grant execute on function private.delete_duplicate_document(uuid,integer,text,text) to authenticated;
create or replace function public.delete_duplicate_document(p_document uuid,p_expected_version integer,p_expected_review text,p_expected_authorization text)
returns uuid language sql security invoker set search_path='' as $$
 select private.delete_duplicate_document(p_document,p_expected_version,p_expected_review,p_expected_authorization);
$$;
revoke all on function public.delete_duplicate_document(uuid,integer,text,text) from public,anon;
grant execute on function public.delete_duplicate_document(uuid,integer,text,text) to authenticated;
notify pgrst,'reload schema';
