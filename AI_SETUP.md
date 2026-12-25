# AI機能のセットアップ（Cloudflare Workers + Gemini 無料枠）

利用者はAPIキー不要。キーは Worker のシークレットにだけ置きます。

## 事前に用意
- Cloudflare の無料アカウント: https://dash.cloudflare.com/sign-up
- Gemini API キー: https://aistudio.google.com/apikey （**課金を有効にしていないプロジェクト**で作る。無料枠を超えても請求されないようにするため）

## 手順（PowerShell）

1. Worker のフォルダへ移動
```powershell
cd "C:\Users\1127y\Desktop\google AI app\英単語暗記\worker"
```
2. Cloudflare にログイン（ブラウザが開くので Allow）
```powershell
npx wrangler@latest login
```
3. 公開（初回は workers.dev のサブドメイン名を聞かれることがあります）
```powershell
npx wrangler@latest deploy
```
表示される `https://lexiweave-ai.<あなたの名前>.workers.dev` を控えます。

4. APIキーを登録（貼り付けて Enter。画面には表示されません。**チャットやコードに貼らないこと**）
```powershell
npx wrangler@latest secret put GEMINI_API_KEY
```
5. `js/config.js` の `AI_CONFIG.endpoint` に手順3のURLを入れる
```js
window.AI_CONFIG = { endpoint: 'https://lexiweave-ai.xxxx.workers.dev' };
```
6. 公開
```powershell
cd ..
git add js/config.js
git commit -m "AI endpoint を設定"
git push
```
7. 公開ページの 設定 → AI → 接続テスト。右下に `☁️ Cloud AI` と出れば成功。

## 仕様
| 項目 | 内容 |
|---|---|
| 許可オリジン | `wrangler.toml` の `ALLOWED_ORIGINS` |
| レート制限 | IPごとに60秒で10回（Cloudflare拠点ごとのおおよその数） |
| 文字数 | 入力2,000字・指示文3,000字まで。超える分はブラウザ内AIへ |
| モデル | `GEMINI_MODEL`（変更したら再 deploy） |
| 切り替え | 429・5xx・通信失敗・オフライン・ローカルAIモードでブラウザ内AI |
| ブラウザ内AI | Chrome組み込みAI → Qwen2.5-0.5B（初回数百MB、確認してからダウンロード） |

## 限界
- CORS とオリジン確認は、ブラウザ以外からの偽装を防げません。全体の利用量上限もありません。
- `yamakou27321.github.io` を許可すると、同じアカウントの他の Pages サイトからも使えます。
- 小型のローカルモデルは日本語の品質が低めで、JSON生成に失敗することがあります。
- 画像の読み取りはクラウドプロキシ非対応（無料OCRを使います）。
- 入力した文は Gemini（Google）に送られます。無料枠ではGoogleの製品改善に使われる場合があるので、個人情報は入れないでください。
