# UID の中継サーバー

UID を入れるだけでキャラと聖遺物を読み込めるようにするための、小さなプログラムです（Cloudflare Workers の無料枠で動きます）。

- Cloudflare の「kaityooo-github-io」という Worker がこのリポジトリにつながっていて、main が更新されると、リポジトリの一番上の `wrangler.jsonc` のとおりに `worker.js` が置き直されます
- 使えるのは `worker.js` の `ALLOWED_ORIGINS` に書いたサイトからだけです
- URL は `js/artifact-ui.js` の `UID_RELAY` に入れます
