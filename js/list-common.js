/**
 * list-common.js — 一覧ページ（キャラ・武器・聖遺物）の共通処理
 */

/** 検索用に、空白を除いて小文字にし、ひらがなをカタカナにそろえる */
function toSearchText(s) {
  return s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
    .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

/* 詳細ページから戻ったときのために、検索と絞り込みをタブを閉じるまで覚えておく */
const listStateKey = `gw_list_${location.pathname}`;

function loadListState() {
  try { return JSON.parse(sessionStorage.getItem(listStateKey)) || {}; } catch { return {}; }
}

function saveListState(state) {
  try { sessionStorage.setItem(listStateKey, JSON.stringify(state)); } catch { /* 保存できなくても絞り込みはできる */ }
}
