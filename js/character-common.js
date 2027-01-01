/* character-common.js — キャラの詳細ページと比較ページで、レベルと倍率の見せ方をそろえる */

/** レベルの段階。「80+」は突破した後（tools/panel-stats.js の STAGES と同じ並び） */
const STAT_STAGES = ['1', '20', '20+', '40', '40+', '50', '50+', '60', '60+', '70', '70+', '80', '80+', '90', '95', '100'];
const stageText = stage => stage.replace('+', '（突破後）');

/** 突破ステータスの値。bonus は data/damage/{id}.json のもの、i は STAT_STAGES の番号 */
const bonusText = (bonus, i) => (bonus.to === 'em'
  ? String(Math.round(bonus.v[i])) : `${Number((bonus.v[i] * 100 + 1e-6).toFixed(1))}%`);

/** 表示する天賦レベルの上限（値が入っている最後のレベル。到達できないレベルはデータに入れない） */
function talentMaxLevel(talent) {
  return Math.max(1, ...talent.multipliers.map(m => m.values.findLastIndex(v => v != null) + 1));
}

/**
 * 倍率をフォーマットする
 * @param {number|null} v - 値（null なら "—" を返す）
 * @param {boolean} usePercent - % を付けるか（デフォルト true）
 */
function fmtMult(v, usePercent = true) {
  if (v === null || v === undefined || v === '—') return '—';
  const n = Number(v);
  if (isNaN(n)) return String(v).replace(/(.)\+/g, '$1<wbr>+'); // 長い式は、スマホでは + の前で折り返せるようにする
  const formatted = String(Math.round(n * 100) / 100); // 小数は最大2桁（例: HP上限の6.26%）
  return usePercent ? `${formatted}%` : formatted;
}
