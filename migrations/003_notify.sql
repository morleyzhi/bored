create or replace function board_items_notify() returns trigger language plpgsql as $$
begin
  perform pg_notify('board_changes', json_build_object('table', 'board_items', 'itemId', coalesce(new.id, old.id))::text);
  return null;
end $$;
create or replace function board_comments_notify() returns trigger language plpgsql as $$
begin
  perform pg_notify('board_changes', json_build_object('table', 'board_comments', 'op', tg_op, 'itemId', coalesce(new.item_id, old.item_id),
    'commentId', coalesce(new.id, old.id), 'author', coalesce(new.author, old.author))::text);
  return null;
end $$;
create or replace trigger board_items_notify after insert or update or delete on board_items for each row execute function board_items_notify();
create or replace trigger board_comments_notify after insert or update or delete on board_comments for each row execute function board_comments_notify();
