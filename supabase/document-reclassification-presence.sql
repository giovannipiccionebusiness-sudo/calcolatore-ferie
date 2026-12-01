-- Extend controlled classification changes to and from attendance sheets. Original bytes/path/month remain immutable.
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
  if new.category is distinct from old.category then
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
    'previous_review_reason',old.review_reason,'classification_version',new.classification_version));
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
 if p_category=d.category then raise exception 'Il documento è già in questa sezione';end if;
 if p_category='presenze' and (p_stage is null or p_stage not in ('weekly','final')) then raise exception 'Indica settimanale o definitivo mensile';end if;
 update public.documents set category=p_category,
  stage=case when p_category='presenze' then p_stage else 'request' end,
  week_ending=case when p_category='presenze' and p_stage='weekly' then p_week_ending else null end,
  replaces=null where id=d.id returning * into d;
 return d;
end $$;
revoke all on function public.reclassify_document_full(uuid,text,text,date,integer,text,text) from public,anon;
grant execute on function public.reclassify_document_full(uuid,text,text,date,integer,text,text) to authenticated;

create or replace function private.detach_reclassified_replacements() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.category='presenze' and new.category<>'presenze' then
  update public.documents set replaces=null,stage='weekly' where replaces=new.id and category='presenze' and stage='replacement';
 end if;
 return new;
end $$;
revoke all on function private.detach_reclassified_replacements() from public,anon,authenticated;
create trigger detach_reclassified_replacements after update of category on public.documents for each row when(old.category is distinct from new.category) execute function private.detach_reclassified_replacements();

CREATE OR REPLACE FUNCTION public.test_monthly_claim(p_document uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.test_monthly_closures; d public.documents; lease uuid; items jsonb;
begin
 update public.drive_runtime set lease_id=gen_random_uuid(),lease_until=now()+interval '10 minutes' where singleton and (lease_until is null or lease_until<now()) returning lease_id into lease;
 if lease is null then return null;end if;
 select c.* into j from public.test_monthly_closures c join public.documents x on x.id=c.document_id join public.drive_archive_jobs a on a.document_id=x.id
 where c.status<>'done' and c.next_attempt_at<=now() and a.status='archived' and x.category='presenze' and x.stage='final' and x.review_status<>'rejected' and (x.classification_version=1 or x.review_status='verified') and (p_document is null or x.id=p_document)
 and not exists(select 1 from public.documents z where z.worker_id=x.worker_id and z.month=x.month and z.category='presenze' and z.stage='final' and (z.created_at,z.id)>(x.created_at,x.id))
 order by c.created_at for update of c skip locked limit 1;
 if not found then update public.drive_runtime set lease_until=null where singleton and lease_id=lease;return null;end if;
 select * into d from public.documents where id=j.document_id;
 if j.manifest is null then
  select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'path',w.file_path,'google_id',a.google_file_id,'sha256',a.sha256,'done',false)),'[]'::jsonb) into items
  from public.documents w left join public.drive_archive_jobs a on a.document_id=w.id
  where w.worker_id=d.worker_id and w.month=d.month and w.category='presenze' and w.stage in ('weekly','replacement') and w.created_at<=d.created_at;
  j.manifest:=items;
 end if;
 update public.test_monthly_closures set status='processing',lease_id=lease,manifest=j.manifest,next_attempt_at=now()+interval '10 minutes' where document_id=j.document_id returning * into j;
 return jsonb_build_object('lease',lease,'job',to_jsonb(j));
end $function$;
CREATE OR REPLACE FUNCTION public.test_monthly_guard(p_document uuid, p_lease uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from public.test_monthly_closures c join public.documents d on d.id=c.document_id join public.drive_runtime r on r.singleton
 where c.document_id=p_document and c.lease_id=p_lease and r.lease_id=p_lease and r.lease_until>now() and d.category='presenze' and d.stage='final' and d.review_status<>'rejected' and (d.classification_version=1 or d.review_status='verified')
 and not exists(select 1 from public.documents z where z.worker_id=d.worker_id and z.month=d.month and z.category='presenze' and z.stage='final' and (z.created_at,z.id)>(d.created_at,d.id))
 and not exists(select 1 from public.documents w where w.replaces in(select (i->>'id')::uuid from jsonb_array_elements(c.manifest) i) and w.id not in(select (i->>'id')::uuid from jsonb_array_elements(c.manifest) i)))
$function$;

notify pgrst,'reload schema';
