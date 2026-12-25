// 公開に必要なファイルだけを dist/ に集めて Cloudflare Pages へ出す。
// wrangler はフォルダを丸ごと上げるので、リポジトリ直下は絶対にデプロイしない。
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const FILES = ['index.html', 'yt-player.html', 'privacy.html', 'styles.css', 'sw.js', 'manifest.webmanifest',
  'icon.svg', 'icon-192.png', 'icon-512.png'];
const root = path.join(__dirname, '..');

function build() {
  const dist = path.join(root, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(path.join(dist, 'js'), { recursive: true });
  // fs.cpSync は日本語を含むパスで Node ごと落ちることがあるので copyFileSync を使う
  const js = fs.readdirSync(path.join(root, 'js')).filter((n) => n.endsWith('.js')).map((n) => path.join('js', n));
  for (const f of FILES.concat(js)) fs.copyFileSync(path.join(root, f), path.join(dist, f));
  return dist;
}

module.exports = { build };
if (require.main === module) {
  build();
  if (!process.argv.includes('--build-only')) {
    execSync('npx --yes wrangler@latest pages deploy dist --project-name lexiweave-app --branch main', { cwd: root, stdio: 'inherit' });
  }
}
