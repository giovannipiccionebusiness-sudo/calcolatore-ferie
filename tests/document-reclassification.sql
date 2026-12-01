-- Exercise real triggers/RPCs inside a transaction. No document, queue or audit changes persist.
begin;
do $$
declare d public.documents; moved public.documents; admin_id uuid; supervisor_id uuid; outsider uuid;
 original_path text; audit_before bigint; notices_before bigint; blocked boolean;
begin
 select id into admin_id from public.profiles where role='admin' and active limit 1;
 select user_id into supervisor_id from public.supervisor_assignments where site='N153' limit 1;
 select id into outsider from public.profiles where role='worker' and active and id<>supervisor_id limit 1;
 select * into d from public.documents where category='ferie' and site='N153' and worker_id<>supervisor_id
 and worker_id in(select id from public.profiles where role='worker' and site='N153')
 order by ("authorization"='approved') desc limit 1;
 if d.id is null or admin_id is null or outsider is null then raise exception 'Missing fixtures';end if;
 original_path:=d.file_path;
 select count(*) into notices_before from public.app_notifications;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select * into moved from public.reclassify_document(d.id,'legge104',d.classification_version,d.review_status,d.authorization);
 if moved.category<>'legge104' or moved.review_status<>'pending' or moved.authorization<>'not_applicable'
 or moved.reviewed_at is not null or moved.authorized_at is not null or moved.reviewed_by is not null
 or moved.file_path<>original_path or moved.created_at<>d.created_at or moved.classification_version<>d.classification_version+1
 then raise exception 'Classification changed identity or retained a decision';end if;
 if not exists(select 1 from public.audit_log where target_id=d.id and action='document_reclassified'
 and details->>'previous_category'='ferie' and details->>'previous_authorization'=d.authorization) then raise exception 'Audit missing';end if;
 if (select count(*) from public.app_notifications)<>notices_before then raise exception 'Implicit outcome notification';end if;
 blocked:=false;begin perform public.reclassify_document(d.id,'rol',d.classification_version,d.review_status,d.authorization);exception when others then blocked:=sqlerrm like 'Documento modificato%';end;
 if not blocked then raise exception 'Stale classification accepted';end if;
 blocked:=false;begin perform public.supervisor_decide_classified(supervisor_id,d.id,'approved',null,d.classification_version);exception when others then blocked:=sqlerrm like 'La sezione%';end;
 if not blocked then raise exception 'Stale supervisor decision accepted';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 blocked:=false;begin perform public.reclassify_document(d.id,'rol',moved.classification_version,'pending','not_applicable');exception when others then blocked:=sqlerrm like 'Operazione riservata%';end;
 if not blocked then raise exception 'Worker classification accepted';end if;
 perform public.supervisor_verify_classified(supervisor_id,d.id,moved.classification_version);
 if not exists(select 1 from public.documents where id=d.id and category='legge104' and review_status='verified' and reviewed_by=supervisor_id) then raise exception 'Correct supervisor workflow unavailable';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select * into moved from public.reclassify_document(d.id,'rol',moved.classification_version,'verified','not_applicable');
 if moved.review_status<>'pending' or moved.authorization<>'pending' then raise exception 'ROL not awaiting authorization';end if;
 blocked:=false;begin perform public.reclassify_document(d.id,'presenze',moved.classification_version,'pending','pending');exception when others then blocked:=sqlerrm='Sezione non valida';end;
 if not blocked then raise exception 'Attendance conversion accepted';end if;
 blocked:=false;begin update public.documents set file_path='changed' where id=d.id;exception when others then blocked:=sqlerrm='Document identity and original content are immutable';end;
 if not blocked then raise exception 'Original not protected';end if;
end $$;
select 'PASS: original preserved, workflow reset, audit retained, no automatic decision/notification, stale/worker blocked, supervisor current-category verification, ROL authorization' as checks;
rollback;
