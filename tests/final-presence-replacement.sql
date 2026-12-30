begin;
create temporary table final_replacement_fixture as
 select p.id worker_id,gen_random_uuid() first_id,gen_random_uuid() next_id,gen_random_uuid() stale_id
 from public.profiles p where p.role='worker' and p.active and p.site='N153'
 and not exists(select 1 from public.documents d where d.worker_id=p.id and d.month='2026-12' and d.category='presenze' and d.stage='final')
 limit 1;
grant select on final_replacement_fixture to authenticated;
insert into storage.objects(bucket_id,name)
 select 'private-documents',f.worker_id::text||'/2026-12/'||key::text||'.pdf'
 from final_replacement_fixture f cross join lateral unnest(array[f.first_id,f.next_id,f.stale_id]) key;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',worker_id,'role','authenticated')::text from final_replacement_fixture),true);
set local role authenticated;
do $test$
declare f record;blocked boolean;
begin
 select * into strict f from final_replacement_fixture;
 insert into public.documents(id,worker_id,site,month,category,stage,file_path,file_name,"authorization")
 values(f.first_id,f.worker_id,'N153','2026-12','presenze','final',f.worker_id::text||'/2026-12/'||f.first_id::text||'.pdf','test-first.pdf','not_applicable');
 blocked:=false;
 begin
  insert into public.documents(id,worker_id,site,month,category,stage,file_path,file_name,"authorization")
  values(f.next_id,f.worker_id,'N153','2026-12','presenze','final',f.worker_id::text||'/2026-12/'||f.next_id::text||'.pdf','test-duplicate.pdf','not_applicable');
 exception when others then if sqlerrm like 'Hai già caricato il definitivo%' then blocked:=true;else raise;end if;end;
 if not blocked then raise exception 'Unlinked duplicate final accepted';end if;
 insert into public.documents(id,worker_id,site,month,category,stage,replaces,file_path,file_name,"authorization")
 values(f.next_id,f.worker_id,'N153','2026-12','presenze','final',f.first_id,f.worker_id::text||'/2026-12/'||f.next_id::text||'.pdf','test-replacement.pdf','not_applicable');
 if not exists(select 1 from public.documents where id=f.first_id) or not exists(select 1 from public.documents where id=f.next_id and stage='final' and replaces=f.first_id and review_status='pending') then raise exception 'Replacement did not preserve original and pending review';end if;
 blocked:=false;
 begin
  insert into public.documents(id,worker_id,site,month,category,stage,replaces,file_path,file_name,"authorization")
  values(f.stale_id,f.worker_id,'N153','2026-12','presenze','final',f.first_id,f.worker_id::text||'/2026-12/'||f.stale_id::text||'.pdf','test-stale.pdf','not_applicable');
 exception when others then if sqlerrm like 'Definitivo da sostituire non valido%' then blocked:=true;else raise;end if;end;
 if not blocked then raise exception 'Stale predecessor accepted';end if;
 perform private.assert_final_replacement_deadline('2026-12','2026-12-31');
 perform private.assert_final_replacement_deadline('2028-02','2028-02-29');
 blocked:=false;
 begin perform private.assert_final_replacement_deadline('2026-12','2027-01-01');
 exception when others then if sqlerrm like 'La sostituzione del definitivo%' then blocked:=true;else raise;end if;end;
 if not blocked then raise exception 'Replacement after month end accepted';end if;
end $test$;
rollback;
select 'PASS final first send, linked replacement, original preserved, pending review, duplicate/stale rejection and month-end deadline. All fixture changes rolled back.' result;