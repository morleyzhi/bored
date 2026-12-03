do $$ begin
  create type board_priority as enum ('critical', 'high', 'medium', 'low');
exception when duplicate_object then null;
end $$;
do $$ begin
  create type board_impact as enum ('low', 'medium', 'high');
exception when duplicate_object then null;
end $$;
