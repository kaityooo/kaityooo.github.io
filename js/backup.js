/**
 * backup.js — この端末のブラウザに保存した内容を、まとめてファイルに保存し、戻す（使うページ: settings.html、my-artifacts.html）
 * ============================================================
 * 対象は localStorage の gw_ で始まるもの全部（チーム、キャラごとの入力、ローテーション、バフ、聖遺物、お気に入り、育成計画、設定）。
 * 戻すときは、今の内容をファイルの内容に置き換える。途中で保存できなくなったら、元の内容に戻す。
 * ファイルの形: { app, version, saved: 保存した日時, data: { 名前: 保存してある文字 } }
 * ============================================================
 */
const Backup = (() => {
  const APP  = 'genshin-wiki-backup';
  const SKIP = new Set(['gw_fonts', 'gw_team_undo']); // この端末の中だけで使うもの
  const isOurs = key => key.startsWith('gw_') && !SKIP.has(key);

  /** 今の内容 */
  function read() {
    return Object.fromEntries(Object.keys(localStorage).filter(isOurs).sort().map(key => [key, localStorage.getItem(key)]));
  }

  /** 何が入っているか。{ teams, chars, relics, favorites, plans } の数 */
  function summary(data) {
    const count = key => { try { return JSON.parse(data[key]).length || 0; } catch { return 0; } };
    const chars = Object.keys(data).filter(key => /^gw_damage_(?!mate_|enemy$|last$|watch$)/.test(key)).length;
    return { teams: count('gw_teams'), chars, relics: count('gw_artifacts'), favorites: count('gw_favorites'), plans: count('gw_plan') };
  }

  const toText = () => JSON.stringify({ app: APP, version: 1, saved: new Date().toISOString(), data: read() });

  /** @returns {{ data, saved }} 形が違うときは、理由を書いたエラーを投げる */
  function parse(text) {
    let file;
    try { file = JSON.parse(text); } catch { file = null; }
    if (Array.isArray(file?.artifacts) || file?.artifact) throw new Error('聖遺物だけのファイルです。「聖遺物」の画面の「UIDや画像から読み込む」から読み込んでください。');
    if (file?.app !== APP || !file.data || typeof file.data !== 'object') throw new Error('このサイトのバックアップではありません。設定の「ファイルに保存する」で作ったファイルを選んでください。');
    if (file.version > 1) throw new Error('新しい形のバックアップです。ページを読み込み直してから、もう一度試してください。');
    return { saved: file.saved, data: Object.fromEntries(Object.entries(file.data).filter(([key, value]) => isOurs(key) && typeof value === 'string')) };
  }

  function replace(data) {
    Object.keys(localStorage).filter(isOurs).forEach(key => localStorage.removeItem(key));
    Object.entries(data).forEach(([key, value]) => localStorage.setItem(key, value));
  }
  /** 内容を置き換える。@returns {object|null} 元の内容。保存できなかったときは、元に戻して null */
  function restore(data) {
    const before = read();
    try { replace(data); return before; } catch { /* 端末の空きが足りない */ }
    replace(before);
    return null;
  }

  const stamp = (date = new Date()) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('');
  /** ファイルを保存してもらう。ホーム画面のアプリでは、ダウンロードの代わりに共有の画面を出す。@returns {boolean} 共有の画面を閉じて、保存しなかったときは false */
  async function download(name, text) {
    const file = new File([text], `${name}_${stamp()}.json`, { type: 'application/json' });
    if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    return true;
  }

  return { summary, read, toText, parse, restore, download };
})();
