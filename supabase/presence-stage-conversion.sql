-- Admin-only weekly/final conversion. Preserve original bytes, audit and existing R2 validation.
CREATE OR REPLACE FUNCTION private.validate_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare previous public.documents;recipient_storage uuid;
begin
 if TG_OP='UPDATE' then
  if (new.id,new.worker_id,new.site,new.month,new.file_path,new.file_name,new.note,new.created_at)
    is distinct from (old.id,old.worker_id,old.site,old.month,old.file_path,old.file_name,old.note,old.created_at)
    then raise exception 'Document identity and original content are immutable'; end if;
  if new.category is distinct from old.category
   or (old.category='presenze' and new.category='presenze'
       and ((old.stage in ('weekly','replacement') and new.stage='final')
         or (old.stage='final' and new.stage='weekly'))) then
   if not coalesce(private.is_admin(),false) or new.category not in ('presenze','ferie','rol','legge104','malattia','congedo_parentale') then raise exception 'Cambio sezione non consentito';end if;
   if new.replaces is not null then raise exception 'Il collegamento di sostituzione deve essere rimosso';end if;
   if new.category='presenze' then
    if new.stage not in ('weekly','final') then raise exception 'Indica settimanale o definitivo mensile';end if;
    if new.stage='weekly' and (new.week_ending is null or extract(isodow from new.week_ending)<>5 or to_char(new.week_ending,'YYYY-MM')<>new.month) then raise exception 'Settimana non valida per il mese del documento';end if;
    if new.stage='final' and new.week_ending is not null then raise exception 'Il definitivo mensile non ha una settimana';end if;
   elsif new.stage<>'request' or new.week_ending is not null then raise exception 'Tipologia di richiesta non valida';end if;
   -- Serialize with archive claims; a running external storage operation must finish first.
   perform 1 from public.drive_runtime where singleton for update;
   if exists(select 1 from public.drive_runtime r where r.singleton and r.lease_until>now() and (
    exists(select 1 from public.test_monthly_closures c where c.lease_id=r.lease_id and
     (c.document_id=new.id or exists(select 1 from jsonb_array_elements(c.manifest) i where i->>'id'=new.id::text)))
    or exists(select 1 from public.document_scan_archive_jobs j where j.document_id=new.id and j.lease_id=r.lease_id)))
   then raise exception 'Archiviazione di questo foglio in corso: riprova tra qualche minuto';end if;

   -- Conversion must never make a superseded sheet current or overwrite another upload.
   if old.category='presenze' and new.category='presenze' then
    if exists(select 1 from public.documents x where x.replaces=old.id) then
     raise exception 'Questo foglio è stato sostituito: modifica il caricamento più recente';
    end if;
    if exists(select 1 from public.documents x where x.id<>new.id and x.category='presenze'
      and x.month=new.month and x.worker_id is not distinct from new.worker_id
      and (new.worker_id is not null or x.recipient_person_key is not distinct from new.recipient_person_key)
      and ((new.stage='final' and x.stage='final' and x.review_status<>'rejected')
        or (new.stage='weekly' and x.stage in ('weekly','replacement') and x.week_ending=new.week_ending))
      and not exists(select 1 from public.documents successor where successor.replaces=x.id)) then
     raise exception 'Esiste già un foglio per la destinazione scelta. Controlla i caricamenti prima di spostarlo';
    end if;
   end if;
   -- Remove only this incorrectly classified weekly item from incomplete cleanup manifests.
   update public.test_monthly_closures c set manifest=(select coalesce(jsonb_agg(i),'[]'::jsonb) from jsonb_array_elements(c.manifest) i where i->>'id'<>new.id::text)
    where c.status<>'done' and exists(select 1 from jsonb_array_elements(c.manifest) i where i->>'id'=new.id::text);
   update public.attendance_auto_jobs set status='cancelled',lease=null,message='Documento spostato di sezione' where document_id=new.id;
   new.review_status:='pending';new.review_reason:=null;new.reviewed_by:=null;new.reviewed_at:=null;
   new."authorization":=case when new.category in ('ferie','rol') then 'pending' else 'not_applicable' end;
   new.authorized_at:=null;new.classification_version:=old.classification_version+1;
   insert into public.audit_log(actor_id,action,target_id,details)
   values(auth.uid(),'document_reclassified',new.id,jsonb_build_object(
    'previous_category',old.category,'category',new.category,'previous_stage',old.stage,'stage',new.stage,'previous_week_ending',old.week_ending,'week_ending',new.week_ending,'previous_replaces',old.replaces,'previous_review_status',old.review_status,
    'previous_authorization',old."authorization",'previous_reviewed_by',old.reviewed_by,
    'previous_reviewed_at',old.reviewed_at,'previous_authorized_at',old.authorized_at,
    'previous_review_reason',old.review_reason,'classification_version',new.classification_version,
    'previous_monthly_closure',(select to_jsonb(c) from public.test_monthly_closures c where c.document_id=new.id)));
   -- A sheet converted back to final needs a fresh cleanup manifest, after manual verification.
   if new.category='presenze' and new.stage='final' then
    update public.test_monthly_closures set status='pending',manifest=null,lease_id=null,
     completed_at=null,next_attempt_at=now(),last_error=null,pair_verified_at=null
     where document_id=new.id;
   end if;
   update public.drive_archive_jobs set layout_migrated_at=null,layout_attempted_at=null where document_id=new.id;
   return new;
  end if;
  if (new.stage,new.week_ending,new.replaces) is distinct from (old.stage,old.week_ending,old.replaces) then
   -- A newer weekly replacement stays valid when its misclassified predecessor moves away.
   if coalesce(private.is_admin(),false) and old.stage='replacement' and new.stage='weekly'
    and new.replaces is null and new.week_ending=old.week_ending
    and (new.review_status,new.review_reason,new.reviewed_by,new.reviewed_at,new."authorization",new.authorized_at)
     is not distinct from (old.review_status,old.review_reason,old.reviewed_by,old.reviewed_at,old."authorization",old.authorized_at)
    and exists(select 1 from public.documents p where p.id=old.replaces and p.category<>'presenze') then
    new.classification_version:=old.classification_version+1;
    insert into public.audit_log(actor_id,action,target_id,details) values(auth.uid(),'document_replacement_unlinked',new.id,jsonb_build_object('previous_replaces',old.replaces));
    return new;
   end if;
   raise exception 'Document identity and original content are immutable';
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
  if not exists(select 1 from storage.objects where bucket_id='private-documents' and name=new.file_path) and not exists(select 1 from public.r2_upload_receipts r where r.document_id=new.id and ((r.actor_id=auth.uid() and r.actor_id=new.worker_id) or (auth.uid() is null and auth.jwt()->>'role'='service_role' and r.actor_id=new.submitted_by and exists(select 1 from public.colleague_upload_intents i where i.id=new.id and i.actor=r.actor_id and i.recipient_account is not distinct from new.worker_id and i.recipient_person_key is not distinct from new.recipient_person_key and i.file_path=new.file_path and i.size=r.byte_size and i.mime=r.mime_type and i.finished_at is null and i.created_at>now()-interval '24 hours'))) and r.file_path=new.file_path and r.verified_at is not null) then raise exception 'Upload file first'; end if;
  new.created_at:=now(); new.authorized_at:=null; new.review_reason:=null;
  if new.week_ending is not null and (extract(isodow from new.week_ending)<>5 or to_char(new.week_ending,'YYYY-MM')<>new.month) then raise exception 'Select a Friday in the selected month'; end if;
  if new.stage='replacement' then
   select * into previous from public.documents where id=new.replaces for update;
   if not found or previous.worker_id is distinct from new.worker_id or (new.worker_id is null and previous.recipient_person_key is distinct from new.recipient_person_key) or previous.month<>new.month or previous.week_ending<>new.week_ending or previous.stage not in ('weekly','replacement') or exists(select 1 from public.documents where replaces=previous.id) then raise exception 'Invalid replacement target'; end if;
  elsif new.replaces is not null then raise exception 'Only replacements may link previous files'; end if;
 end if;
 return new;
end $function$
;

create or replace function public.reclassify_document_full(p_document uuid,p_category text,p_stage text,p_week_ending date,p_expected_version integer,p_expected_review text,p_expected_authorization text)
returns public.documents language plpgsql security invoker set search_path='' as $$
declare d public.documents;
begin
 if not coalesce(private.is_admin(),false) then raise exception 'Operazione riservata all’amministratore';end if;
 select * into d from public.documents where id=p_document for update;
 if d.id is null then raise exception 'Documento non disponibile';end if;
 if d.classification_version is distinct from p_expected_version or d.review_status is distinct from p_expected_review
 or d."authorization" is distinct from p_expected_authorization then raise exception 'Documento modificato: aggiorna l’elenco e riprova';end if;
 if p_category is null or p_category not in ('presenze','ferie','rol','legge104','malattia','congedo_parentale') then raise exception 'Sezione non valida';end if;
 if p_category='presenze' and (p_stage is null or p_stage not in ('weekly','final')) then raise exception 'Indica settimanale o definitivo mensile';end if;
 if p_category=d.category and not (d.category='presenze' and
   ((d.stage in ('weekly','replacement') and p_stage='final') or (d.stage='final' and p_stage='weekly'))) then
  raise exception 'Scegli un tipo di foglio diverso da quello attuale';
 end if;
 update public.documents set category=p_category,
  stage=case when p_category='presenze' then p_stage else 'request' end,
  week_ending=case when p_category='presenze' and p_stage='weekly' then p_week_ending else null end,
  replaces=null where id=d.id returning * into d;
 return d;
end $$;
revoke all on function public.reclassify_document_full(uuid,text,text,date,integer,text,text) from public,anon;
grant execute on function public.reclassify_document_full(uuid,text,text,date,integer,text,text) to authenticated;
notify pgrst,'reload schema';
