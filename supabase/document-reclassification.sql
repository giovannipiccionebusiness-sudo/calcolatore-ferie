-- Change classification independently from review/authorization; preserve original and audit history.
alter table public.documents add column if not exists classification_version integer not null default 1 check(classification_version>0);
CREATE OR REPLACE FUNCTION private.validate_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare previous public.documents;recipient_storage uuid;
begin
 if TG_OP='UPDATE' then
  if (new.id,new.worker_id,new.site,new.month,new.stage,new.week_ending,new.replaces,new.file_path,new.file_name,new.note,new.created_at)
    is distinct from (old.id,old.worker_id,old.site,old.month,old.stage,old.week_ending,old.replaces,old.file_path,old.file_name,old.note,old.created_at)
    then raise exception 'Document identity and original content are immutable'; end if;
  if new.category is distinct from old.category then
   if not coalesce(private.is_admin(),false) or old.stage<>'request'
    or new.category not in ('ferie','rol','legge104','malattia','congedo_parentale')
    or old.category='presenze' then raise exception 'Cambio sezione non consentito';end if;
   new.review_status:='pending';new.review_reason:=null;new.reviewed_by:=null;new.reviewed_at:=null;
   new."authorization":=case when new.category in ('ferie','rol') then 'pending' else 'not_applicable' end;
   new.authorized_at:=null;new.classification_version:=old.classification_version+1;
   insert into public.audit_log(actor_id,action,target_id,details)
   values(auth.uid(),'document_reclassified',new.id,jsonb_build_object(
    'previous_category',old.category,'category',new.category,'previous_review_status',old.review_status,
    'previous_authorization',old."authorization",'previous_reviewed_by',old.reviewed_by,
    'previous_reviewed_at',old.reviewed_at,'previous_authorized_at',old.authorized_at,
    'previous_review_reason',old.review_reason,'classification_version',new.classification_version));
   update public.drive_archive_jobs set layout_migrated_at=null,layout_attempted_at=null where document_id=new.id;
   return new;
  end if;
  if new.classification_version is distinct from old.classification_version then raise exception 'Versione sezione immutabile';end if;
  if new.review_status is distinct from old.review_status then
   new.reviewed_by:=auth.uid(); new.reviewed_at:=now();
   if new.review_status='rejected' and nullif(trim(new.review_reason),'') is null then raise exception 'Rejection reason required'; end if;
   if new.review_status<>'verified' and old."authorization" in ('approved','denied') then raise exception 'Authorized document cannot be unverified'; end if;
  end if;
  if new."authorization" is distinct from old."authorization" then
   if new.category not in ('ferie','rol') or new.review_status<>'verified' or new."authorization" not in ('approved','denied') then raise exception 'Authorization requires a verified request'; end if;
   new.authorized_at:=now();
  end if;
 else
  new.classification_version:=1;
  if new.worker_id is null then select delegate_storage_id into recipient_storage from public.hour_budget_registry where person_key=new.recipient_person_key;if recipient_storage is null then raise exception 'Invalid recipient';end if;else recipient_storage:=new.worker_id;end if;
  if new.file_path !~ ('^'||recipient_storage::text||'/'||new.month||'/'||new.id::text||'\.(pdf|jpeg|png|webp)$') then raise exception 'Invalid file path'; end if;
  if not exists(select 1 from storage.objects where bucket_id='private-documents' and name=new.file_path) then raise exception 'Upload file first'; end if;
  new.created_at:=now(); new.authorized_at:=null; new.review_reason:=null;
  if new.week_ending is not null and (extract(isodow from new.week_ending)<>5 or to_char(new.week_ending,'YYYY-MM')<>new.month) then raise exception 'Select a Friday in the selected month'; end if;
  if new.stage='replacement' then
   select * into previous from public.documents where id=new.replaces for update;
   if not found or previous.worker_id is distinct from new.worker_id or (new.worker_id is null and previous.recipient_person_key is distinct from new.recipient_person_key) or previous.month<>new.month or previous.week_ending<>new.week_ending or previous.stage not in ('weekly','replacement') or exists(select 1 from public.documents where replaces=previous.id) then raise exception 'Invalid replacement target'; end if;
  elsif new.replaces is not null then raise exception 'Only replacements may link previous files'; end if;
 end if;
 return new;
end $function$;

create or replace function public.reclassify_document(p_document uuid,p_category text,p_expected_version integer,p_expected_review text,p_expected_authorization text)
returns public.documents language plpgsql security invoker set search_path='' as $$
declare d public.documents;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 select * into d from public.documents where id=p_document for update;
 if d.id is null then raise exception 'Documento non disponibile';end if;
 if d.classification_version is distinct from p_expected_version or d.review_status is distinct from p_expected_review
 or d."authorization" is distinct from p_expected_authorization then raise exception 'Documento modificato: aggiorna l’elenco e riprova';end if;
 if p_category is null or p_category not in ('ferie','rol','legge104','malattia','congedo_parentale')
 or d.stage<>'request' then raise exception 'Sezione non valida';end if;
 if d.category=p_category then raise exception 'Il documento è già in questa sezione';end if;
 update public.documents set category=p_category where id=d.id returning * into d;
 return d;
end $$;
revoke all on function public.reclassify_document(uuid,text,integer,text,text) from public,anon;
grant execute on function public.reclassify_document(uuid,text,integer,text,text) to authenticated;

-- Called only by the authenticated supervisor Edge Function using its service role.
-- Lock first, then compare the version seen in the dialog before making a decision.
create or replace function public.supervisor_decide_classified(p_actor uuid,p_document uuid,p_decision text,p_reason text,p_expected_version integer)
returns jsonb language plpgsql set search_path='' as $$
declare v integer;
begin
 select classification_version into v from public.documents where id=p_document for update;
 if v is null or v is distinct from p_expected_version then raise exception 'La sezione del documento è cambiata: aggiorna l’elenco';end if;
 return public.supervisor_decide(p_actor,p_document,p_decision,p_reason);
end $$;
create or replace function public.supervisor_verify_classified(p_actor uuid,p_document uuid,p_expected_version integer)
returns jsonb language plpgsql set search_path='' as $$
declare v integer;
begin
 select classification_version into v from public.documents where id=p_document for update;
 if v is null or v is distinct from p_expected_version then raise exception 'La sezione del documento è cambiata: aggiorna l’elenco';end if;
 return public.supervisor_verify(p_actor,p_document);
end $$;
revoke all on function public.supervisor_decide_classified(uuid,uuid,text,text,integer) from public,anon,authenticated;
revoke all on function public.supervisor_verify_classified(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.supervisor_decide_classified(uuid,uuid,text,text,integer) to service_role;
grant execute on function public.supervisor_verify_classified(uuid,uuid,integer) to service_role;
notify pgrst,'reload schema';

CREATE OR REPLACE FUNCTION private.audit_document_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if TG_OP='UPDATE' and new.category is distinct from old.category then return new;end if;
 insert into public.audit_log(actor_id,action,target_id,details)
 values(auth.uid(),case when TG_OP='INSERT' then 'upload' else 'review' end,new.id,jsonb_build_object('status',new.review_status,'authorization',new."authorization",'stage',new.stage));
 return new;
end; $function$;
