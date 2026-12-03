create table if not exists board_images (
  id serial primary key,
  item_id text references board_items (id) on delete cascade,
  comment_id integer references board_comments (id) on delete cascade,
  path text not null,
  type text not null,
  bytes integer not null,
  created timestamptz not null default now()
);
create index if not exists board_images_item_id on board_images (item_id);
