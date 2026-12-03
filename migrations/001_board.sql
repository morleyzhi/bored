create table if not exists board_items (
  id text primary key,
  kind text not null default 'task' check (kind in ('task', 'note')),
  state text not null check (state in ('you', 'work', 'backlog', 'done')),
  priority integer,
  impact numeric,
  area text,
  title text not null,
  why text,
  ask text,
  outcome text,
  action text,
  context text,
  cmd text,
  links jsonb not null default '[]',
  holder text,
  waiting_on text,
  done_at date,
  parent_id text references board_items (id),
  created_by text,
  position integer,
  extra jsonb not null default '{}',
  updated timestamptz not null default now()
);

create table if not exists board_comments (
  id serial primary key,
  item_id text not null references board_items (id),
  author text not null,
  body text not null,
  created timestamptz not null default now()
);
create index if not exists board_comments_item on board_comments (item_id, created);

create table if not exists board_alerts (
  id serial primary key,
  item_id text not null,
  message text not null,
  created timestamptz not null default now(),
  delivered_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index if not exists board_alerts_pending on board_alerts (id) where delivered_at is null;
