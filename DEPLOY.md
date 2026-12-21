# 公開と更新（GitHub Pages）
1. GitHub で新規リポジトリ(public)を作る → このフォルダを push
2. Settings → Pages → Branch: main / (root) → 公開URLが出る
3. 更新: `git add . && git commit -m "メモ" && git push`（数分で反映）

# 同期を有効にする（任意）
1. Supabase で無料プロジェクト作成 → SQL Editor で `supabase_setup.sql`（先頭の手順も参照） を実行
2. Authentication → URL Configuration の Site URL に公開URLを入れる
3. `js/config.js` に Project URL と anon public key を貼る → push
※ service_role キーは絶対に貼らない
