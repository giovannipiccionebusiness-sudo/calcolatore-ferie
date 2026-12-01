begin;
alter table public.test_document_scans drop constraint test_scan_path;
alter table public.test_document_scans add constraint test_scan_path check(file_path in (
 document_id::text||'/auto-v1.jpg',document_id::text||'/auto-v2.jpg',document_id::text||'/auto-v2.pdf',document_id::text||'/auto-v3.jpg',document_id::text||'/auto-v3.pdf',document_id::text||'/auto-v4.jpg',document_id::text||'/auto-v4.pdf'));
alter policy test_scan_image_insert on storage.objects with check(
 bucket_id='document-scans-test' and (select private.is_admin()) and exists(select 1 from public.documents d where name in (
 d.id::text||'/auto-v1.jpg',d.id::text||'/auto-v2.jpg',d.id::text||'/auto-v2.pdf',d.id::text||'/auto-v3.jpg',d.id::text||'/auto-v3.pdf',d.id::text||'/auto-v4.jpg',d.id::text||'/auto-v4.pdf')));
alter policy test_scan_image_update on storage.objects with check(
 bucket_id='document-scans-test' and (select private.is_admin()) and exists(select 1 from public.documents d where name in (
 d.id::text||'/auto-v1.jpg',d.id::text||'/auto-v2.jpg',d.id::text||'/auto-v2.pdf',d.id::text||'/auto-v3.jpg',d.id::text||'/auto-v3.pdf',d.id::text||'/auto-v4.jpg',d.id::text||'/auto-v4.pdf')));
-- A still-open old app must not replace a corrected scan with the old crop.
create function private.require_safe_archive_scan() returns trigger language plpgsql set search_path='' as $$
begin
 if coalesce(new.algorithm_version,0)<6 then raise exception 'La scansione usa una versione precedente. Chiudi e riapri Lavoro Facile per rigenerarla.';end if;
 return new;
end $$;
revoke all on function private.require_safe_archive_scan() from public,anon,authenticated;
create trigger require_safe_archive_scan before insert or update on public.test_document_scans for each row execute function private.require_safe_archive_scan();
notify pgrst,'reload schema';
commit;
