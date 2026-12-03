create table if not exists board_config (key text primary key, value jsonb not null, updated timestamptz not null default now());
insert into board_config (key, value) values ('approvals_enabled', 'false') on conflict (key) do nothing;

create table if not exists board_pair_codes (
  code_hash text primary key,
  created timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create table if not exists board_pairings (
  id serial primary key,
  secret_hash text not null unique,
  user_agent text,
  created timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists board_approval_requests (
  id serial primary key,
  item_id text not null references board_items (id),
  comment_id integer references board_comments (id),
  action text not null,
  target text not null,
  created_by text not null,
  created timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'approved', 'declined'))
);

create table if not exists board_approvals (
  id serial primary key,
  request_id integer not null unique references board_approval_requests (id),
  decision text not null check (decision in ('approve', 'decline')),
  action text not null,
  target text not null,
  pairing_id integer not null references board_pairings (id),
  created timestamptz not null default now(),
  used_at timestamptz
);

create or replace function board_approvals_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'board_approvals rows are never deleted'; end if;
  if old.used_at is not null or new.used_at is null
    or (new.request_id, new.decision, new.action, new.target, new.pairing_id, new.created)
       is distinct from (old.request_id, old.decision, old.action, old.target, old.pairing_id, old.created) then
    raise exception 'board_approvals rows only change once, to set used_at';
  end if;
  return new;
end $$;
create or replace trigger board_approvals_guard before update or delete on board_approvals for each row execute function board_approvals_guard();

create or replace function board_pairings_notify() returns trigger language plpgsql as $$
begin
  perform pg_notify('board_changes', json_build_object('table', 'board_pairings', 'op', tg_op, 'pairingId', new.id)::text);
  return null;
end $$;
create or replace trigger board_pairings_notify after insert on board_pairings for each row execute function board_pairings_notify();
