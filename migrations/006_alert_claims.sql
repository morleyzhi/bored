alter table board_alerts add column if not exists retry_at timestamptz;
