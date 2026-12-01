begin;
do $$
declare d public.documents;m public.documents;a uuid;w uuid;lease uuid:=gen_random_uuid();friday date;blocked boolean;
begin
 select id into a from public.profiles where role='admin' and active limit 1;
 select id into w from public.profiles where role='worker' and active limit 1;
 select * into d from public.documents where category='ferie' and not exists(select 1 from public.documents z where z.worker_id=documents.worker_id and z.month=documents.month and z.category='presenze' and z.stage='final' and (z.created_at,z.id)>(documents.created_at,documents.id)) order by month desc limit 1;
 select day::date into friday from generate_series((d.month||'-01')::date,(d.month||'-01')::date+interval '1 month'-interval '1 day',interval '1 day') day where extract(isodow from day)=5 limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 blocked:=false;begin perform public.reclassify_document_full(d.id,'presenze','weekly',null,d.classification_version,d.review_status,d.authorization);exception when others then blocked:=sqlerrm='Settimana non valida per il mese del documento';end;
 if not blocked then raise exception 'Missing week accepted';end if;
 blocked:=false;begin perform public.reclassify_document_full(d.id,'presenze','weekly',friday+1,d.classification_version,d.review_status,d.authorization);exception when others then blocked:=sqlerrm='Settimana non valida per il mese del documento';end;
 if not blocked then raise exception 'Invalid week accepted';end if;
 select * into m from public.reclassify_document_full(d.id,'presenze','weekly',friday,d.classification_version,d.review_status,d.authorization);
 if m.stage<>'weekly' or m.week_ending<>friday or m.review_status<>'pending' or m.authorization<>'not_applicable' or m.file_path<>d.file_path then raise exception 'Weekly conversion failed';end if;
 select * into m from public.reclassify_document_full(d.id,'rol',null,null,m.classification_version,m.review_status,m.authorization);
 if m.stage<>'request' or m.week_ending is not null or m.replaces is not null or m.authorization<>'pending' or m.review_status<>'pending' then raise exception 'Attendance to ROL failed';end if;
 select * into m from public.reclassify_document_full(d.id,'presenze','final',null,m.classification_version,m.review_status,m.authorization);
 if m.stage<>'final' or m.week_ending is not null or m.review_status<>'pending' then raise exception 'Monthly conversion failed';end if;
 update public.drive_runtime set lease_id=lease,lease_until=now()+interval '10 minutes' where singleton;
 insert into public.test_monthly_closures(document_id,lease_id,manifest) values(d.id,lease,'[]'::jsonb) on conflict(document_id) do update set lease_id=excluded.lease_id,manifest=excluded.manifest;
 if public.test_monthly_guard(d.id,lease) then raise exception 'Pending converted final cleanup allowed';end if;
 update public.documents set review_status='verified' where id=d.id;
 if not public.test_monthly_guard(d.id,lease) then raise exception 'Verified converted final cannot proceed';end if;
 perform set_config('request.jwt.claim.sub',w::text,true);
 blocked:=false;begin perform public.reclassify_document_full(d.id,'ferie',null,null,m.classification_version,m.review_status,m.authorization);exception when others then blocked:=sqlerrm like 'Operazione riservata%';end;
 if not blocked then raise exception 'Worker conversion accepted';end if;
end $$;
do $$
declare parent public.documents; child public.documents; moved public.documents;a uuid;
begin
 select id into a from public.profiles where active and role='admin' limit 1;
 select * into parent from public.documents where category='presenze' and exists(select 1 from public.documents x where x.replaces=documents.id) limit 1;
 if parent.id is null then raise exception 'Missing replacement chain fixture';end if;
 select * into child from public.documents where replaces=parent.id limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select * into moved from public.reclassify_document_full(parent.id,'ferie',null,null,parent.classification_version,parent.review_status,parent.authorization);
 if moved.stage<>'request' or moved.week_ending is not null or moved.replaces is not null then raise exception 'Misfiled parent metadata retained';end if;
 if not exists(select 1 from public.documents x where x.id=child.id and x.replaces is null and x.stage='weekly' and x.week_ending=child.week_ending and x.review_status=child.review_status and x.file_path=child.file_path) then raise exception 'Valid replacement damaged or hidden';end if;
end $$;
select 'PASS: documents to weekly/monthly and weekly to ROL; mandatory valid week, pending workflow, original preserved and worker blocked' checks;
rollback;
