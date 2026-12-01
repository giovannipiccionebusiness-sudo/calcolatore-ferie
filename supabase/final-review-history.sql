-- A worker may submit a corrected monthly final after a previous one was reviewed.
-- Verification belongs to each uploaded document; newest-final selection remains
-- ordered by created_at/id in the existing archive and presence viewers.
drop index if exists public.one_verified_final_per_month;
create index if not exists documents_verified_finals on public.documents(worker_id,month,created_at desc,id desc)
 where category='presenze' and stage='final' and review_status='verified';

create or replace function private.resolve_document_task_notifications()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.app_notifications n set read_at=now()
 where n.read_at is null and n.kind in ('admin_review','admin_authorization')
 and (n.event_key=n.kind||':'||new.id::text or n.event_key like n.kind||':'||new.id::text||':%')
 and case when n.kind='admin_review' then new.category in ('ferie','rol') or new.review_status<>'pending'
  else new.category not in ('ferie','rol') or new."authorization"<>'pending' or new.review_status='rejected' end;
 return new;
end $$;
revoke all on function private.resolve_document_task_notifications() from public,anon,authenticated;
create trigger resolve_document_task_notifications after update of review_status,"authorization",category on public.documents
 for each row execute function private.resolve_document_task_notifications();

-- Reconcile historical task alerts with the current saved state. Other messages
-- and still-pending document tasks remain unread.
update public.app_notifications n set read_at=now() from public.documents d
 where n.read_at is null and n.kind in ('admin_review','admin_authorization')
 and (n.event_key=n.kind||':'||d.id::text or n.event_key like n.kind||':'||d.id::text||':%')
 and case when n.kind='admin_review' then d.category in ('ferie','rol') or d.review_status<>'pending'
  else d.category not in ('ferie','rol') or d."authorization"<>'pending' or d.review_status='rejected' end;
