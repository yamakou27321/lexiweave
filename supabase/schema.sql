-- Supabase の SQL Editor で1回実行する
create table if not exists user_words(
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table user_words enable row level security;
create policy own on user_words for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
