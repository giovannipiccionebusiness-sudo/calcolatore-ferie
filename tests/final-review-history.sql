begin;
do $$
declare d public.documents;a uuid;old_verified bigint;pending_before integer;pending_after integer;
begin
 select id into a from public.profiles where role='admin' and active limit 1;
 select * into d from public.documents x where category='presenze' and stage='final' and review_status='pending'
 and exists(select 1 from public.documents p where p.worker_id=x.worker_id and p.month=x.month and p.stage='final' and p.review_status='verified') limit 1;
 if d.id is null then raise exception 'Missing corrected-final fixture';end if;
 select count(*) into old_verified from public.documents where worker_id=d.worker_id and month=d.month and stage='final' and review_status='verified';
 pending_before:=(public.get_admin_notification_tasks(a,0)->>'total')::integer;
 insert into public.app_notifications(user_id,event_key,kind,title,body) values(a,'admin_review:'||d.id,'admin_review','Fixture','Fixture') on conflict do nothing;
 update public.app_notifications set read_at=null where user_id=a and event_key='admin_review:'||d.id;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('role','authenticated',true);
 update public.documents set review_status='verified',review_reason=null,reviewed_by=auth.uid(),reviewed_at=now()
 where id=d.id and category=d.category and classification_version=d.classification_version and review_status='pending';
 perform set_config('role','postgres',true);
 if not exists(select 1 from public.documents where id=d.id and review_status='verified' and reviewed_by=a) then raise exception 'New final not verified';end if;
 if (select count(*) from public.documents where worker_id=d.worker_id and month=d.month and stage='final' and review_status='verified')<>old_verified+1 then raise exception 'Old verification lost';end if;
 if exists(select 1 from public.app_notifications where user_id=a and event_key='admin_review:'||d.id and read_at is null) then raise exception 'Completed task alert not resolved';end if;
 pending_after:=(public.get_admin_notification_tasks(a,0)->>'total')::integer;
 if pending_after<>pending_before-1 then raise exception 'Task count not reduced: % -> %',pending_before,pending_after;end if;
end $$;
select 'PASS: authenticated review of corrected monthly final, old verification preserved, task removed and linked alert read' checks;
rollback;
