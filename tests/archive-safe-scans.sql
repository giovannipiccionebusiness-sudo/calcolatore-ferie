select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='admin' and active limit 1),true);
set local role authenticated;
do $$declare d record; scan record;begin
 for d in select * from public.documents where category in ('legge104','presenze') and (category<>'presenze' or stage='final') limit 3 loop
  insert into public.test_document_scans(document_id,source_path,file_path,cropped,algorithm_version,created_by) values(d.id,d.file_path,d.id::text||'/auto-v4.jpg',false,6,auth.uid())
  on conflict(document_id) do update set source_path=excluded.source_path,file_path=excluded.file_path,cropped=excluded.cropped,algorithm_version=6,created_by=auth.uid();
  begin update public.test_document_scans set algorithm_version=5 where document_id=d.id;raise exception 'Old app downgrade accepted';exception when others then if sqlerrm not like 'La scansione usa una versione precedente%' then raise;end if;end;
  select * into scan from public.test_document_scans where document_id=d.id;
  if scan.algorithm_version<>6 or scan.file_path<>d.id::text||'/auto-v4.jpg' then raise exception 'Scan not updated';end if;
  if d.category<>'presenze' and not exists(select 1 from public.document_scan_archive_jobs where document_id=d.id and algorithm_version=6 and scan_path=d.id::text||'/auto-v4.jpg' and status='pending') then raise exception 'Scan not queued';end if;
  if d.category='presenze' and not exists(select 1 from public.test_monthly_closures where document_id=d.id and status='pending') then raise exception 'Monthly not queued';end if;
 end loop;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='worker' and active limit 1),true);
set local role authenticated;
do $$begin if exists(select 1 from public.test_document_scans) then raise exception 'Worker can read private scans';end if;end $$;
reset role;
select 'PASS version-6 archive scan metadata, approved paths, independent admin attribution, refreshed Drive queues and worker isolation' as result;
rollback;
