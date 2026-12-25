// 同期を使うときだけ Supabase の「Project URL」と「anon public key」を入れる。
// anon キーは公開前提の鍵(RLSで守る)。service_role キーは絶対にここへ書かない。
window.SYNC_CONFIG = { url: 'https://yrdddzgnafhuoljocvso.supabase.co', anonKey: 'sb_publishable_iq6kuZE7gIEdft5aiAC5Qg_xUavBo05' };

// AI: AI_SETUP.md で作った Worker の URL(APIキーは書かない)
window.AI_CONFIG = { endpoint: 'https://lexiweave-ai.1127yamakou.workers.dev' };
