begin;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',id,'role','authenticated')::text from public.profiles where role='admin' and active limit 1),true);
set local role authenticated;
do $test$
declare original public.documents; converted public.documents; returned public.documents; refused boolean;
begin
 select d.* into strict original from public.documents d where d.category='presenze' and d.stage='weekly'
 and not exists(select 1 from public.documents x where x.replaces=d.id or (x.worker_id is not distinct from d.worker_id and (d.worker_id is not null or x.recipient_person_key is not distinct from d.recipient_person_key) and x.month=d.month and x.category='presenze' and x.stage='final' and x.review_status<>'rejected'))
 order by d.created_at desc limit 1;
 converted:=public.reclassify_document_full(original.id,'presenze','final',null,original.classification_version,original.review_status,original."authorization");
 if converted.stage<>'final' or converted.week_ending is not null or converted.review_status<>'pending'
 or converted.classification_version<>original.classification_version+1 or converted.file_path<>original.file_path then raise exception 'weekly to final failed';end if;
 refused:=false;
 begin
  perform public.reclassify_document_full(original.id,'presenze','weekly',original.week_ending,original.classification_version,original.review_status,original."authorization");
 exception when others then if sqlerrm like 'Documento modificato:%' then refused:=true;else raise;end if;end;
 if not refused then raise exception 'stale version accepted';end if;
 refused:=false;
 begin
  perform public.reclassify_document_full(original.id,'presenze','weekly',original.week_ending+1,converted.classification_version,converted.review_status,converted."authorization");
 exception when others then if sqlerrm='Settimana non valida per il mese del documento' then refused:=true;else raise;end if;end;
 if not refused then raise exception 'invalid week accepted';end if;
 returned:=public.reclassify_document_full(original.id,'presenze','weekly',original.week_ending,converted.classification_version,converted.review_status,converted."authorization");
 if returned.stage<>'weekly' or returned.week_ending<>original.week_ending or returned.file_path<>original.file_path or returned.review_status<>'pending' or returned.classification_version<>original.classification_version+2 then raise exception 'final to weekly failed';end if;
 refused:=false;
 begin
  perform public.reclassify_document_full(original.id,'presenze','weekly',original.week_ending,returned.classification_version,returned.review_status,returned."authorization");
 exception when others then if sqlerrm='Scegli un tipo di foglio diverso da quello attuale' then refused:=true;else raise;end if;end;
 if not refused then raise exception 'no-op accepted';end if;
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 refused:=false;
 begin
  perform public.reclassify_document_full(original.id,'presenze','final',null,returned.classification_version,returned.review_status,returned."authorization");
 exception when others then if sqlerrm='Operazione riservata all’amministratore' then refused:=true;else raise;end if;end;
 if not refused then raise exception 'non-admin accepted';end if;
end $test$;
rollback;
select 'PASS: weekly/final round trip, original preserved, stale/no-op/invalid-week/non-admin rejected; all changes rolled back' result;