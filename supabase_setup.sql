-- ============================================================
-- Supabase セットアップ（SQL Editor に貼って1回実行。再実行しても安全）
--
-- 管理画面での設定（SQLの前後に手動で）:
--  1. Authentication → Sign In / Providers → Email は有効、「Confirm email」は OFF(SMTPを使わない)
--  2. 同じ画面で Google を有効にし、Client ID / Secret を貼る(Secret はここ以外に書かない)
--     「Allow anonymous sign-ins」は OFF
--  3. Authentication → URL Configuration → Site URL と Redirect URLs に公開URL
--     例: https://lexiweave-app.pages.dev/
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
  for all to authenticated                  -- Google・メールのユーザーは authenticated ロール
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
-- anon ロール(未ログイン)にはポリシーが無いので何も読み書きできない

-- ------------------------------------------------------------
-- 動画字幕の共有キャッシュ: 誰でも読める / ログインした人が新規登録だけできる
-- 変な字幕が登録されたら Table Editor で該当行を削除する(created_by で登録者が分かる)
-- ------------------------------------------------------------
create table if not exists public.video_subtitles (
  video_id   text primary key check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title      text not null default '' check (length(title) <= 200),
  language   text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Za-z]+)?$'),
  segments   jsonb not null check (case when jsonb_typeof(segments) = 'array'
               then jsonb_array_length(segments) between 1 and 3000 and octet_length(segments::text) <= 400000
               else false end),
  source     text not null default 'gemini' check (source = 'gemini'),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now()
);

alter table public.video_subtitles enable row level security;

revoke all on public.video_subtitles from anon, authenticated;
-- created_by は公開しない・指定させない。created_at も指定させない
grant select (video_id, title, language, segments, source, created_at) on public.video_subtitles to anon, authenticated;
grant insert (video_id, title, language, segments, source) on public.video_subtitles to authenticated;

drop policy if exists subtitles_read on public.video_subtitles;
create policy subtitles_read on public.video_subtitles for select to anon, authenticated using (true);
drop policy if exists subtitles_add on public.video_subtitles;
create policy subtitles_add on public.video_subtitles for insert to authenticated
  with check (created_by = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
-- update / delete の権限もポリシーも無いので、一般ユーザーは上書き・削除できない
