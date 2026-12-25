-- ============================================================
-- Supabase セットアップ（SQL Editor に貼って1回実行。再実行しても安全）
--
-- 管理画面での設定（SQLの前後に手動で）:
--  1. Authentication → Sign In / Providers → 「Allow anonymous sign-ins」を ON（匿名ログイン用）
--  2. 同じ画面で Email を有効のまま、「Confirm email」は ON（メール紐付けの確認に必要）
--  3. Authentication → URL Configuration → Site URL に公開URL、
--     Redirect URLs にも同じ公開URLを追加
--     例: https://yamakou27321.github.io/lexiweave/
--  4. Project Settings → API から Project URL と anon public key を js/config.js へ
--     （service_role キーは絶対に使わない・貼らない）
-- ============================================================

create table if not exists public.user_words (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null default '{}',   -- { cards, history, tombs }
  updated_at timestamptz not null default now()
);

alter table public.user_words enable row level security;

-- 「新しいテーブルを自動でAPI公開」がOFFのプロジェクトでは権限付与が必要
grant select, insert, update, delete on public.user_words to authenticated;
grant select on public.user_words to anon;   -- keep-alive用。RLSにより行は返らない

drop policy if exists own on public.user_words;
create policy own on public.user_words
  for all to authenticated                  -- 匿名ログインのユーザーも authenticated ロール
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
-- anon ロール(未ログイン)にはポリシーが無いので何も読み書きできない
