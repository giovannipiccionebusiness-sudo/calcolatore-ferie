-- Final replacements remain stage=final; originals are linked and retained. Existing weekly and R2 checks are preserved.
create or replace function private.assert_final_replacement_deadline(p_month text,p_today date)
returns void language plpgsql immutable security invoker set search_path='' as $$
begin
 if p_month is null or p_month!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_today is null then raise exception 'Mese o data non validi';end if;
 if p_today>(to_date(p_month||'-01','YYYY-MM-DD')+interval '1 month'-interval '1 day')::date then
  raise exception 'La sostituzione del definitivo è consentita solo fino all’ultimo giorno del mese di riferimento';
 end if;
end $$;
revoke all on function private.assert_final_replacement_deadline(text,date) from public,anon;
grant execute on function private.assert_final_replacement_deadline(text,date) to authenticated,service_role;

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

  if new.category='presenze' and new.stage='final' then
   -- Serialize first sends and replacements for this recipient/month, including colleague uploads.
   perform pg_advisory_xact_lock(hashtextextended('presence-final:'||coalesce(new.worker_id::text,new.recipient_person_key)||':'||new.month,0));
   select d.* into previous from public.documents d
    where d.category='presenze' and d.stage='final' and d.month=new.month
     and d.worker_id is not distinct from new.worker_id
     and (new.worker_id is not null or d.recipient_person_key is not distinct from new.recipient_person_key)
     and not exists(select 1 from public.documents successor where successor.replaces=d.id)
    order by d.created_at desc,d.id desc limit 1 for update;
   if new.replaces is null and previous.id is not null then
    raise exception 'Hai già caricato il definitivo di questo mese. Usa Sostituisci foglio definitivo';
   end if;
   if new.replaces is not null then
    if previous.id is null or previous.id is distinct from new.replaces then
     raise exception 'Definitivo da sostituire non valido o aggiornato: ricarica l’elenco';
    end if;
    perform private.assert_final_replacement_deadline(new.month,(now() at time zone 'Europe/Rome')::date);
    perform 1 from public.drive_runtime where singleton for update;
    if exists(select 1 from public.drive_runtime r join public.test_monthly_closures c on c.lease_id=r.lease_id
      where r.singleton and r.lease_until>now() and c.document_id=previous.id and c.status<>'done') then
     raise exception 'Archiviazione del definitivo in corso: riprova tra qualche minuto';
    end if;
    insert into public.audit_log(actor_id,action,target_id,details)
     values(coalesce(auth.uid(),new.submitted_by),'final_document_replaced',new.id,
      jsonb_build_object('previous_document',new.replaces,'month',new.month,'recipient',coalesce(new.worker_id::text,new.recipient_person_key)));
   end if;
  end if;
  new.created_at:=now(); new.authorized_at:=null; new.review_reason:=null;
  if new.week_ending is not null and (extract(isodow from new.week_ending)<>5 or to_char(new.week_ending,'YYYY-MM')<>new.month) then raise exception 'Select a Friday in the selected month'; end if;
  if new.stage='replacement' then
   select * into previous from public.documents where id=new.replaces for update;
   if not found or previous.worker_id is distinct from new.worker_id or (new.worker_id is null and previous.recipient_person_key is distinct from new.recipient_person_key) or previous.month<>new.month or previous.week_ending<>new.week_ending or previous.stage not in ('weekly','replacement') or exists(select 1 from public.documents where replaces=previous.id) then raise exception 'Invalid replacement target'; end if;
  elsif new.replaces is not null and new.stage<>'final' then raise exception 'Only replacements may link previous files'; end if;
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.colleague_prepare_document(actor uuid, recipient text, period text, week date, kind text, filename text, mimetype text, bytes integer, doc_category text DEFAULT 'presenze'::text, doc_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare target record;key uuid:=gen_random_uuid();previous uuid;path text;ext text;begin
 select * into target from public.colleague_directory(actor) where recipient_key=recipient;if not found then raise exception 'Collega non disponibile nella tua sede';end if;
 if doc_category is null or doc_category not in('presenze','ferie','rol','legge104','malattia','congedo_parentale') or doc_note is null or length(doc_note)>250 then raise exception 'Tipo di documento o note non validi';end if;
 if period is null or kind is null or period!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or (doc_category='presenze' and kind not in('weekly','final')) or (doc_category<>'presenze' and kind<>'request') then raise exception 'Periodo non valido';end if;
 if kind='weekly' and (week is null or extract(isodow from week)<>5 or to_char(week,'YYYY-MM')<>period) then raise exception 'Seleziona un venerdì del mese';end if;
 if kind in('final','request') and week is not null then raise exception 'Il definitivo non ha una settimana';end if;
 if bytes is null or filename is null or mimetype is null or bytes not between 1 and 12582912 or length(filename) not between 1 and 255 or mimetype not in('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'File non valido (massimo 12 MB)';end if;
 select d.id into previous from public.documents d where (target.account_id is not null and d.worker_id=target.account_id or target.account_id is null and d.worker_id is null and d.recipient_person_key=target.person_key) and d.month=period and d.category=doc_category and doc_category='presenze' and (d.review_status<>'rejected' or kind='final') and (kind='final' and d.stage='final' or kind='weekly' and d.stage in('weekly','replacement') and d.week_ending=week) and not exists(select 1 from public.documents x where x.replaces=d.id) order by d.created_at desc,d.id desc limit 1;
 if kind='final' and previous is not null then perform private.assert_final_replacement_deadline(period,(now() at time zone 'Europe/Rome')::date);end if;
 ext:=case mimetype when 'image/jpeg' then 'jpeg' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'pdf' end;path:=target.storage_id::text||'/'||period||'/'||key::text||'.'||ext;
 insert into public.colleague_upload_intents(id,actor,recipient_key,recipient_person_key,recipient_account,recipient_name,workplace,storage_id,month,week_ending,stage,previous_document,file_path,file_name,mime,size,category,note) values(key,actor,recipient,target.person_key,target.account_id,target.full_name,target.workplace,target.storage_id,period,week,kind,previous,path,filename,mimetype,bytes,doc_category,doc_note);
 return jsonb_build_object('id',key,'path',path,'recipient_name',target.full_name,'duplicate',previous is not null);
end $function$
;
CREATE OR REPLACE FUNCTION public.colleague_prepare(actor uuid, recipient text, period text, week date, kind text, filename text, mimetype text, bytes integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare target record;key uuid:=gen_random_uuid();previous uuid;path text;ext text;begin
 select * into target from public.colleague_directory(actor) where recipient_key=recipient;if not found then raise exception 'Collega non disponibile nella tua sede';end if;
 if period!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or kind not in('weekly','final') then raise exception 'Periodo non valido';end if;
 if kind='weekly' and (week is null or extract(isodow from week)<>5 or to_char(week,'YYYY-MM')<>period) then raise exception 'Seleziona un venerdì del mese';end if;
 if kind='final' and week is not null then raise exception 'Il definitivo non ha una settimana';end if;
 if bytes not between 1 and 12582912 or length(filename) not between 1 and 255 or mimetype not in('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'File non valido (massimo 12 MB)';end if;
 select d.id into previous from public.documents d where (target.account_id is not null and d.worker_id=target.account_id or target.account_id is null and d.worker_id is null and d.recipient_person_key=target.person_key) and d.month=period and d.category='presenze' and (d.review_status<>'rejected' or kind='final') and (kind='final' and d.stage='final' or kind='weekly' and d.stage in('weekly','replacement') and d.week_ending=week) and not exists(select 1 from public.documents x where x.replaces=d.id) order by d.created_at desc,d.id desc limit 1;
 if kind='final' and previous is not null then perform private.assert_final_replacement_deadline(period,(now() at time zone 'Europe/Rome')::date);end if;
 ext:=case mimetype when 'image/jpeg' then 'jpeg' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'pdf' end;path:=target.storage_id::text||'/'||period||'/'||key::text||'.'||ext;
 insert into public.colleague_upload_intents(id,actor,recipient_key,recipient_person_key,recipient_account,recipient_name,workplace,storage_id,month,week_ending,stage,previous_document,file_path,file_name,mime,size) values(key,actor,recipient,target.person_key,target.account_id,target.full_name,target.workplace,target.storage_id,period,week,kind,previous,path,filename,mimetype,bytes);
 return jsonb_build_object('id',key,'path',path,'recipient_name',target.full_name,'duplicate',previous is not null);
end $function$
;
CREATE OR REPLACE FUNCTION public.colleague_finish(actor uuid, intent uuid, confirm_duplicate boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare i public.colleague_upload_intents;t record;current_doc uuid;actual_size bigint;actual_mime text;sender text;begin
 select * into i from public.colleague_upload_intents where id=intent and colleague_upload_intents.actor=colleague_finish.actor for update;if not found then raise exception 'Invio non trovato';end if;
 if i.finished_at is not null then return jsonb_build_object('id',i.id,'recipient_name',i.recipient_name,'already_sent',true);end if;
 if i.created_at<now()-interval '24 hours' then raise exception 'Invio scaduto: prepara un nuovo caricamento';end if;
 select * into t from public.colleague_directory(actor) where recipient_key=i.recipient_key;if not found or t.workplace<>i.workplace or t.account_id is distinct from i.recipient_account or t.person_key is distinct from i.recipient_person_key then raise exception 'Sede o associazione del collega cambiate: ripeti la selezione';end if;
 perform pg_advisory_xact_lock(hashtextextended(i.recipient_key||i.month||i.category||coalesce(i.week_ending::text,i.stage),0));
 select d.id into current_doc from public.documents d where (i.recipient_account is not null and d.worker_id=i.recipient_account or i.recipient_account is null and d.worker_id is null and d.recipient_person_key=i.recipient_person_key) and d.month=i.month and d.category=i.category and i.category='presenze' and (d.review_status<>'rejected' or i.stage='final') and (i.stage='final' and d.stage='final' or i.stage='weekly' and d.stage in('weekly','replacement') and d.week_ending=i.week_ending) and not exists(select 1 from public.documents x where x.replaces=d.id) order by d.created_at desc,d.id desc limit 1;
 if current_doc is distinct from i.previous_document then raise exception 'È arrivato un altro foglio: aggiorna prima di inviare';end if;
 if current_doc is not null and not confirm_duplicate then raise exception 'Conferma la sostituzione del foglio già presente';end if;
 select (metadata->>'size')::bigint,metadata->>'mimetype' into actual_size,actual_mime from storage.objects where bucket_id='private-documents' and name=i.file_path;
 if (actual_size is null or actual_size<>i.size or actual_mime is distinct from i.mime) and not exists(select 1 from public.r2_upload_receipts r where r.document_id=i.id and r.actor_id=i.actor and r.file_path=i.file_path and r.byte_size=i.size and r.mime_type=i.mime and r.verified_at is not null) then raise exception 'File assente o diverso da quello selezionato';end if;
 select p.full_name into sender from public.profiles p where p.id=actor;
 insert into public.documents(id,worker_id,recipient_person_key,recipient_name,submitted_by,submitted_name,site,month,category,stage,week_ending,replaces,file_path,file_name,note,"authorization") values(i.id,i.recipient_account,i.recipient_person_key,i.recipient_name,actor,sender,'N153',i.month,i.category,case when i.stage='weekly' and current_doc is not null then 'replacement' else i.stage end,i.week_ending,case when i.stage in ('weekly','final') then current_doc else null end,i.file_path,i.file_name,i.note,case when i.category in('ferie','rol') then 'pending' else 'not_applicable' end);
 update public.colleague_upload_intents set finished_at=now() where id=i.id;
 insert into public.audit_log(actor_id,action,target_id,details) values(actor,'colleague_upload',i.id,jsonb_build_object('recipient_name',i.recipient_name,'recipient_person_key',i.recipient_person_key,'workplace',i.workplace));
 return jsonb_build_object('id',i.id,'recipient_name',i.recipient_name,'already_sent',false);
end $function$
;
notify pgrst,'reload schema';