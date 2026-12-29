# UID の中継サーバー

ダメージ計算ページで、UID を入れるだけでキャラと聖遺物を読み込めるようにするための、小さなプログラムです（Cloudflare Workers の無料枠で動きます）。

1. [この画面](https://deploy.workers.cloudflare.com/?url=https://github.com/kaityooo/kaityooo.github.io/tree/main/tools/uid-relay) を開き、Cloudflare のアカウントを作るかログインして、案内に沿って「デプロイ」まで進む
2. 終わると表示される `https://uid-relay.○○.workers.dev` という URL を、`js/artifact-ui.js` の `UID_RELAY` に入れる

別のサイトで使うときは、`worker.js` の `ALLOWED_ORIGINS` を変えてください。
