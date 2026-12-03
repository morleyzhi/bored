create or replace function board_approvals_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'board_approvals rows are never deleted'; end if;
  if tg_op = 'TRUNCATE' then raise exception 'board_approvals rows are never deleted'; end if;
  if old.used_at is not null or new.used_at is null or old.decision <> 'approve'
    or (new.id, new.request_id, new.decision, new.action, new.target, new.pairing_id, new.created)
       is distinct from (old.id, old.request_id, old.decision, old.action, old.target, old.pairing_id, old.created) then
    raise exception 'board_approvals rows only change once, to set used_at';
  end if;
  return new;
end $$;
create or replace trigger board_approvals_truncate_guard before truncate on board_approvals for each statement execute function board_approvals_guard();
