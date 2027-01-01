/**
 * plan-store.js — 育成計画の保存と、必要な数の計算（画面は js/plan.js）
 * ============================================================
 * 保存先は localStorage。
 *   gw_plan  … [{ id, level: [今, 目標], normal, skill, burst }]。level は STAGES の番号、ほかは天賦レベル
 *   gw_stock … { 素材のID: 段階ごとの持っている数 }。経験値本は exp、知恵の冠は crown、モラは mora
 * 必要な数のもとは data/plan.json（tools/update-materials.js が作る）。
 * ============================================================
 */
const Plan = (() => {
  /** レベルの段階。「80+」は突破した後。Lv.95 と 100 は素材の種類が違うので、扱わない */
  const STAGES  = ['1', '20', '20+', '40', '40+', '50', '50+', '60', '60+', '70', '70+', '80', '80+', '90'];
  const TALENTS = [['normal', '通常攻撃'], ['skill', '元素スキル'], ['burst', '元素爆発']];
  const MAX_TALENT = 10;
  /** 突破の段階（0〜6）ごとの、上げられる天賦レベル */
  const TALENT_LIMIT = [1, 1, 2, 4, 6, 8, 10];

  const levelAt  = stage => parseInt(STAGES[stage], 10);
  const ascendAt = stage => STAGES.slice(0, stage + 1).filter(s => s.endsWith('+')).length;

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  /** @returns {boolean} 保存できたか */
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  const RANGES  = { level: [0, STAGES.length - 1], normal: [1, MAX_TALENT], skill: [1, MAX_TALENT], burst: [1, MAX_TALENT] };
  const isRange = (pair, [min, max]) => Array.isArray(pair) && pair.length === 2
    && pair.every(n => Number.isInteger(n) && n >= min && n <= max) && pair[0] <= pair[1];
  const create  = id => ({ id, ...structuredClone(RANGES) });

  /** 保存してある計画。形の違うものは捨てる */
  const entries = () => [load('gw_plan', [])].flat().filter(e => e?.id && Object.entries(RANGES).every(([name, range]) => isRange(e[name], range)));
  const saveEntries = list => save('gw_plan', list);

  const count = n => Math.min(999999999, Math.max(0, Math.floor(Number(n) || 0)));
  const stock = () => { const s = load('gw_stock', {}); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; };
  const saveStock = values => save('gw_stock', values);

  /** 1人分の必要な数。{ items: { 素材のID: { 段階: 数 } }, exp, mora, crown } */
  function costsOf(data, entry) {
    const c = data.characters[entry.id];
    const total = { items: {}, exp: 0, mora: 0, crown: 0 };
    const add = step => Object.entries(step).forEach(([id, [tier, n]]) => {
      const tiers = total.items[id] ??= {};
      tiers[tier] = (tiers[tier] || 0) + n;
    });
    const [from, to] = entry.level;
    total.exp   = data.expAt[levelAt(to)] - data.expAt[levelAt(from)];
    total.mora += total.exp / data.expPerMora;
    for (let i = ascendAt(from); i < ascendAt(to); i++) {
      add(c.ascension[i]);
      total.mora += data.mora.ascension[i];
    }
    TALENTS.forEach(([type]) => {
      const steps = (type === 'normal' && c.normal) || c.talent;
      for (let lv = entry[type][0]; lv < entry[type][1]; lv++) {
        add(steps[lv - 1]); // steps の先頭は、Lv.1 から 2 に上げる分
        total.mora  += data.mora.talent[lv - 1];
        total.crown += data.crown[lv - 1];
      }
    });
    return total;
  }

  /**
   * 足りない数。下の段階の余りは、3つで1つ上の段階に合成できるものとして数える
   * @param {number[]} need - 段階ごとの必要な数（先頭が一番上の段階）
   * @param {number[]} own  - 段階ごとの持っている数
   * @returns {{ lack: number, crafted: number }[]} lack … 足りない数、crafted … 合成でまかなう数
   */
  function shortage(need, own) {
    const result = [];
    let fromBelow = 0; // 下の段階の余りから合成できる数
    for (let i = need.length - 1; i >= 0; i--) {
      const gap     = Math.max(0, need[i] - own[i]);
      const crafted = Math.min(gap, fromBelow);
      result[i] = { lack: gap - crafted, crafted };
      fromBelow = Math.floor(Math.max(0, own[i] + fromBelow - need[i]) / 3);
    }
    return result;
  }

  /** 目標のレベルまで突破しても、目標の天賦レベルに届かないとき、必要なレベルを返す */
  function neededStage(entry) {
    const top   = Math.max(...TALENTS.map(([type]) => entry[type][1]));
    const needs = TALENT_LIMIT.findIndex(limit => limit >= top);
    return ascendAt(entry.level[1]) >= needs ? '' : STAGES.filter(s => s.endsWith('+'))[needs - 1];
  }

  return { STAGES, TALENTS, MAX_TALENT, create, entries, saveEntries, stock, saveStock, count, costsOf, shortage, neededStage };
})();
