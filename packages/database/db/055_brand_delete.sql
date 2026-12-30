-- Script drafts are deleted with their topic, so one that never became a video can't keep its brand from being deleted.
alter table script_requests drop constraint script_requests_tip_id_fkey,
  add constraint script_requests_tip_id_fkey foreign key (tip_id) references tips on delete cascade;
