# 公開と更新（Cloudflare Pages: https://lexiweave-app.pages.dev ）
1. コードを直したら `npm test`
2. `npm run deploy`（公開ファイルだけを dist/ に集めて公開）
3. `git add . && git commit -m "メモ" && git push`

※ `wrangler pages deploy .` のようにフォルダ直下を出さないこと

# 同期を有効にする（任意）
1. Supabase で無料プロジェクト作成 → SQL Editor で `supabase_setup.sql`（先頭の手順も参照） を実行
2. Authentication → URL Configuration の Site URL に公開URLを入れる
3. `js/config.js` に Project URL と anon public key を貼る → push
※ service_role キーは絶対に貼らない
