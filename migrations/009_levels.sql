do $$ begin
  if (select udt_name from information_schema.columns where table_schema = current_schema() and table_name = 'board_items' and column_name = 'priority') <> 'board_priority' then
    alter table board_items alter column priority type board_priority using (
      case when priority is null then null when priority <= 1 then 'critical' when priority = 2 then 'high' when priority = 3 then 'medium' else 'low' end
    )::board_priority;
  end if;
  if (select udt_name from information_schema.columns where table_schema = current_schema() and table_name = 'board_items' and column_name = 'impact') <> 'board_impact' then
    alter table board_items alter column impact type board_impact using (
      case when impact is null then null when impact >= 7 then 'high' when impact >= 4 then 'medium' else 'low' end
    )::board_impact;
  end if;
end $$;
