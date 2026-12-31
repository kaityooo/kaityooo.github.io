/**
 * character-extras.js — 固有天賦や命ノ星座などで増える攻撃を、ダメージ計算用に書き直した表（手書き）
 * ============================================================
 * update-damage.js が読み取り、data/damage/{id}.json の hits の後ろに足す。ページでは「追加の攻撃」の欄に出る。
 * 新しいキャラが増えたら、ここに足す。書き忘れていそうな説明文があると「要確認」を出す（増えない場合は CHECKED に足す）。
 *
 * 入れるもの: 追加で発生する攻撃（ネフェルの第6重など）と、ふだんの攻撃と別に、ときどき出る強化された攻撃（夜蘭の第6重の矢など）。
 * しばらく続く強化は character-effects.js に書く。
 *
 * 1件の書き方:  '出どころ|名前|種類|倍率|そのほか'
 *   出どころ … B（元素爆発の間だけの攻撃）、P1〜（固有天賦の順番）、PU（任務で解放される固有天賦）、C1〜C6（命ノ星座）。<4 U ! は character-effects.js と同じ
 *   名前     … $ は、もとの攻撃の名前。もとの攻撃が2ヒットなら、終わりに「（1ヒット目）」を付ける
 *   種類     … na ca pa sk bu（ダメージバフの種類）、- はどれでもない、lc lb lcr sc ss は月反応・星反応、= はもとの攻撃と同じ
 *   倍率     … 'atk=100%,em=250%' か、もとの攻撃の 'n/名前*156%'（n s b は天賦の種類、名前は正規表現）。
 *              '+atk=60%' を続けると、もとの攻撃に足す。値を '&b名前' にすると、その天賦（n s b）の、名前が合う倍率をレベルごとに使う
 *   そのほか … x2（2回当たる）、conv（変化した元素）、phys（物理）、own（キャラの元素）、
 *              n s b（天賦の種類。character-effects.js の {s/名前} のバフを乗せるとき）、
 *              hide=s/名前（この攻撃に置き換わって、出なくなる攻撃）、
 *              gift（仲間の攻撃でも出て、その仲間が自分の能力値と元素で与えたことになる攻撃。仲間のページにも出す）
 *
 * ダメージの種類は説明文に従う。書かれていないものは、公開されている計算ツール gcsim の扱いに合わせた。
 * ============================================================
 */
const EXTRAS = {
  danica: ['C2|$（掃討命令）|=|s/^「掃討の意思」*150%'],
  anastasya: ['C6|$（慈愛・次に切り替えた時）|=|b/^「凱旋」*200%', 'C6|$（栄光・次の元素スキル）|=|b/^「殲滅」三段目*250%'],
  mitya: ['C4|検知コアの追加攻撃|sc|em=300%'],
  vesna: ['C6|飛翔の剣・変の1撃目|sk|atk=150%|s', 'C6|飛翔の剣・変の霊剣|sk|atk=200%|s', 'C6|飛翔の剣・変の霊剣（星拡散）|ss|atk=200%|s'],
  odette: ['C1|踊りの後の追加攻撃（星電導）|sc|atk=300%', 'C1|踊りの後の追加攻撃（星拡散）|ss|atk=450%', 'C4|追加攻撃（星電導）|sc|atk=66%', 'C4|追加攻撃（星拡散）|ss|atk=99%'],
  sandrone: ['P1|$（演算負荷50超えの2発目）|=|s/^プリズム弾.*星*400%', 'C4|プリズム共振砲（星電導）|sc|atk=125%', 'C4|プリズム共振砲（星拡散）|ss|atk=187.5%',
    'C6|集束型冷却ビーム|ca|atk=100%|x4', 'C6|集束型冷却ビーム（星電導）|sc|atk=80%|x4', 'C6|集束型冷却ビーム（星拡散）|ss|atk=120%|x4'],
  lohen: ['C2|「破邪の刃」の追加攻撃|-|atk=500%'],
  nicole: ['B|ミステリウムの影（ニコの攻撃が命中）|-|atk=&bミステリウムの影のダメージ|gift', 'C1|ミステリウムの影・合性（ニコの攻撃が命中）|-|atk=600%|gift'],
  varka: ['C1|$（謳われる美酒）|=|s/^(出づる四風|蒼牙)*200%', 'C2|四風・蒼牙の追加攻撃|-|atk=800%'],
  zibai: ['C1|$（初回）|=|s/^翔ける霊駒の2段目*100%', 'C4|$（月の華）|=|s/^隙を過ぐる月の4段目追加*250%'],
  nefer: ['C6|幻の戯の2段目（第6重）|lb|em=85%|s hide=s/^自身の幻の戯2段', 'C6|幻の戯の終わりの追加攻撃（第6重）|lb|em=120%|s'],
  lauma: ['C6|霜林の聖域の追加攻撃|lb|em=185%', 'C6|「蒼の讃歌」を消費した通常攻撃|lb|em=150%'],
  flins: ['C2|嵐槍の後の通常攻撃の追加攻撃|lc|atk=50%'],
  ineffa: ['P1|ビルギッタの追加の放電|lc|atk=65%', 'C2|「懲戒訓示」の爆発|lc|atk=300%', 'C6|雷雲の後の追加攻撃|lc|atk=135%'],
  skirk: ['C1|晶刃|ca|atk=500%', 'C6|極悪技・斬（元素爆発・1層ごと）|bu|atk=750%|b', 'C6|極悪技・斬（通常攻撃）|na|atk=180%|s x3', 'C6|極悪技・斬（ダメージを受けた時）|ca|atk=180%|x3'],
  escoffier: ['C6|スペシャル・フローズンパフェ|sk|atk=500%'],
  yumemizukimizuki: ['PU|「廓然夢生」の追加攻撃|ss|em=1000%', 'C1U|「二十三夜待ち」の追加攻撃|-|em=1000%', 'C1U|「二十三夜待ち」の追加攻撃（星拡散）|ss|em=400%'],
  mavuika: ['C6|焚曜の輪の後の双駆輪の突進|sk|atk=200%', 'C6|焚曜の輪・灼影|sk|atk=500%'],
  citlali: ['C4|追加の憑霊のスカル|-|em=1800%'],
  chasca: ['P2|シャドウチェイサー弾・流紅（風元素）|ca|s/^シャドウチェイサー弾のダメージ*150%', 'P2|シャドウチェイサー弾・流紅（光輝）|ca|s/^シャドウチェイサー弾・光輝*150%',
    'C2|光輝が命中した時の追加攻撃|ca|atk=400%|conv', 'C4|光溢が命中した時の追加攻撃|ca|atk=400%|conv'],
  kinich: ['C2|$（初回）|=|s/^廻狩貫鱗砲*100%', 'C6|廻狩貫鱗砲のバウンド攻撃|sk|atk=700%|s', 'C6|廻狩貫鱗砲のバウンド攻撃（初回）|sk|atk=700%|s'],
  emilie: ['P1|清露コロン|-|atk=600%|s'],
  clorinde: ['C1|夜巡りの影|na|atk=30%|x2', 'C6|明燭の影|na|atk=200%'],
  arlecchino: ['C2|凶月血炎|-|atk=900%'],
  chiori: ['P1|「たもと」の連携攻撃（当意即妙）|sk|s/^斬り上げ攻撃*100%', 'C1|追加の「たもと」のダメージ|sk|s/^「たもと」*100%', 'C2|「きぬ」のダメージ|sk|s/^「たもと」*170%'],
  navia: ['C2|追加の火力支援のダメージ|bu|b/^火力支援*100%'],
  wriothesley: ['P1|重撃ダメージ（誅罰・ヴォールティングアッパー）|ca|n/^重撃*100%', 'C6|氷柱（誅罰・ヴォールティングアッパー）|ca|n/^重撃*100%',
    'PU<2|$（星電導）|sc|n/^強化リペルブロー・3段*60%', 'PU<2|$（星電導）|sc|n/^強化リペルブロー・5段*80%', 'PU<2|天輝・ヴォールティングアッパー|sc|n/^重撃*100%',
    'C2U|$（星電導）|sc|n/^強化リペルブロー・3段*90%', 'C2U|$（星電導）|sc|n/^強化リペルブロー・5段*120%', 'C2U|天輝・ヴォールティングアッパー|sc|n/^重撃*150%',
    'C6U|氷柱（強化リペルブロー・5段）|sc|n/^強化リペルブロー・5段*24%', 'C6U|氷柱（天輝・ヴォールティングアッパー）|sc|n/^重撃*30%'],
  neuvillette: ['C6|衡平な裁量の洪水|ca|hp=10%|n x2'],
  lyney: ['C6|クラッカーバレットの重奏|ca|n/^クラッカーバレット*80%'],
  baizhu: ['C2|遊糸徴霊·切|sk|atk=250%'],
  wanderer: ['P2<1|風の矢|-|atk=35%|x4', 'C1|風の矢|-|atk=60%|x4', 'C6|$（第6重の追加分）|na|n/^空居·不生断*40%'],
  nahida: ['C6|滅浄三業·破業障|sk|atk=200%,em=400%|s'],
  cyno: ['P1|$（裁定）|=|s/^冥祭*100%', 'P1|渡荒の雷|sk|atk=100%,em=250%|x3', 'P1U|渡荒の雷・伴星|sc|atk=200%,em=600%|x3'],
  tighnari: ['C6|追加の蔵蘊の花矢|ca|atk=150%'],
  yelan: ['C2|「玲瓏一擲」の追加の矢|bu|hp=14%|b', 'C6|特殊な打破の矢（権謀術数）|ca|n/^打破の矢*156%'],
  kamisatoayato: ['C6|追加の瞬水剣（第6重）|na|atk=450%|x2'],
  yaemiko: ['P1U|殺生櫻の追加の雷撃|-|atk=40%', 'P1U|殺生櫻の追加の雷撃（星電導）|sc|atk=50%', 'PU|強化された落雷の追加攻撃|sc|atk=200%'],
  sangonomiyakokomi: ['C1|通常攻撃の最後の遊魚|-|hp=30%'],
  kamisatoayaka: ['C2|小さい霜見雪関扉・$|bu|b/^(斬撃|咲き)*20%|x2', 'C6|$（薄氷の舞）|ca|n/^重撃*100%'],
  sethos: ['B|$（瞑弦の矢）|ca|n/^\\d段*100%+em=&b瞑弦の矢ダメージアップ|own'],
  yoimiya: ['C6|$（追加の矢）|na|n/^熾焔の矢*60%'],
  kazuha: ['P1|乱れ嵐斬の追加ダメージ|pa|atk=200%|conv'],
  eula: ['P1|光臨の剣の欠片|bu|b/^光臨の剣基礎*50%'],
  albedo: ['C2U|待機中に開く生滅の花（3輪）|bu|def=300%|b'],
  traveleranemo: ['P1|通常攻撃の最後の風の刃|na|atk=60%', 'PU|重撃・旋風|ca|n/^重撃*100%+atk=60%|own', 'PU|重撃・旋風の剣風（1元素ごと）|ca|atk=50%|conv'],
  travelercryo: ['PU|重撃・凝結|ca|n/^重撃*100%+atk=140%|own', 'PU|重撃・凝結（星電導）|sc|n/^重撃*100%+atk=140%', 'PU|重撃・凝結（星拡散）|ss|n/^重撃*100%+atk=140%'],
  travelerdendro: ['PU|重撃・草の恵み|ca|n/^重撃*100%+atk=80%|own', 'PU|蔓草の蓮台の爆発|ca|atk=120%|x2'],
  travelerelectro: ['C6|$（2回ごとの強化）|=|b/^威光の落雷*200%', 'PU|重撃・雷の嵐|ca|n/^重撃*100%+atk=100%|own', 'PU|重撃・雷の嵐の落雷|ca|atk=200%'],
  travelergeo: ['P2|通常攻撃の最後の岩崩れ|na|atk=60%', 'C2|荒星が壊れた時の爆破|sk|s/^スキル*100%', 'PU|重撃・岩墜|ca|n/^重撃*100%+atk=120%|own'],
  travelerhydro: ['PU|重撃・水獄|ca|n/^重撃*100%+atk=150%|own'],
  travelerpyro: ['PU|重撃・咬炎|ca|n/^重撃*100%+atk=200%|own'],
  venti: ['C1|$（分裂した矢）|ca|n/狙い撃ち*33%|x2', 'C1U|$（分裂した矢）|na|n/^暴風の矢*20%|x2', 'C2U|$（風吹く時）|=|s/^一回押し*300%'],
  klee: ['P1|$（爆裂花火を消費）|ca|n/^重撃*100%', 'C1|追加の火花|bu|b/^ドッカン花火*120%', 'C4!|ドッカン花火の終わりの爆発|-|atk=555%',
    'C4U|ドッカン花火の終わりの爆発（待機中）|-|atk=555%', 'C4U|ドッカン花火の終わりの爆発（フィールド上）|-|atk=555%'],
  mona: ['P1|虚影の破裂|sk|s/^爆裂*50%'],
  keqing: ['C1|星辰帰位の追加攻撃|sk|atk=50%|x2'],
  prune: ['P1|災いを狩るハンマー|bu|atk=150%|conv', 'C4|跳ね上がったハンマー|bu|atk=80%|conv'],
  illuga: ['C2|アドンの追加攻撃|bu|em=400%,def=200%'],
  jahoda: ['C1|$（バウンド）|=|s/^ニャンコボール*100%'],
  aino: ['C2|追加の水弾|bu|atk=25%,em=100%|b'],
  ifa: ['C6|追加のアンプルショット|na|atk=120%'],
  lanyan: ['P1|翦月輪の追加の元素ダメージ|sk|s/^翦月輪*50%|conv'],
  ororon: ['P1|顕象超感覚|-|atk=160%', 'C6|顕象超感覚（元素爆発を発動した時）|-|atk=320%'],
  kachina: ['C6|シールドが壊れた時の追加攻撃|-|def=200%'],
  chevreuse: ['C2|連鎖殉爆|sk|atk=120%|x2'],
  charlotte: ['C6|「ヴェリテくん」の連携攻撃|bu|atk=180%|b'],
  lynette: ['C2|$（追加の1発）|=|b/^リボンバレット*100%'],
  kirara: ['C4|ニャルダモン·ミニ|bu|atk=200%|b'],
  kaveh: ['C6|パイリダエーザの光|-|atk=61.8%'],
  yaoyao: ['C6|メガ白玉大根の爆発|-|atk=75%'],
  candace: ['C6|氾濫する潮衝|bu|hp=15%'],
  collei: ['P1|「芽生え」のダメージ|sk|atk=40%', 'C6|ミニコレアンバー|-|atk=200%'],
  dori: ['C2|ジンニー砲|-|atk=50%'],
  kukishinobu: ['C4|雷草|sk|hp=9.7%'],
  kujousara: ['C2|「烏羽」のダメージ|sk|s/^天狗呪雷·伏*30%'],
  yanfei: ['P2|重撃が会心した時の追加攻撃|ca|atk=80%'],
  diona: ['PU|$（連携）|=|s/^キャッツクロー*100%|x3'],
  razor: ['PU|雷狼が落とす落雷|-|atk=150%', 'C6|大剣の落雷|-|atk=100%'],
  amber: ['C1|$（2本目の矢）|=|n/狙い撃ち*20%', 'C2|$（手動で起爆）|=|s/^爆発*100%'],
  xiangling: ['C2|通常攻撃の最後の爆縮|-|atk=75%'],
  beidou: ['C4|通常攻撃の追加ダメージ|-|atk=20%'],
  fischl: ['P1|狙い撃ちがオズに命中した時の雷|-|n/^フルチャージ狙い撃ち*152.7%', 'P2|オズの聖裁の雷|sk|atk=80%', 'C1|鴉の目の攻撃|na|atk=22%|phys',
    'C4|元素爆発を発動した時の雷|bu|atk=222%', 'C6|オズの連携攻撃|sk|atk=30%'],
  bennett: ['C4|1段チャージの追加攻撃|sk|s/^1段チャージ.*2ヒット目*135%'],
  noelle: ['C4|護心鎧が消えた時の爆発|sk|atk=400%'],
  chongyun: ['P2|エリアが消えた時の霊刃|sk|s/^スキル*100%', 'C1|通常攻撃の最後の氷の刃|-|atk=50%|x3', 'C6|追加の霊刃のスキルダメージ|bu|b/^スキル*100%'],
};

/** 説明文に「○%…ダメージを与え」とあるが、書かなくてよいことを確かめたもの */
const CHECKED = new Set([]);

/* ── 読み取り ── */
const { toValue } = require('./gear-effects.js');
const { ascOf } = require('./character-effects.js');
const SLOTS = { n: 'normal', s: 'skill', b: 'burst' };
const REACTIONS = new Set(['lc', 'lb', 'lcr', 'sc', 'ss']);
const round = v => Number(v.toFixed(6));

/**
 * @param {object} char   - data/{id}.json
 * @param {object[]} hits - 天賦の攻撃の一覧。hide の攻撃には until を書き足す
 * @returns {object[]} 追加の攻撃。cons、until、upgrade の意味は effects と同じ
 */
function buildExtras(id, char, hits, warn) {
  const rows = (EXTRAS[id] || []).flatMap(line => {
    const fail = text => { throw new Error(`${char.name}: ${text}: ${line}`); };
    const [, tag, until, upgrade, label, kind, rates, options = ''] = line.match(/^(P\d|PU|B|C\d)(?:<(\d))?([U!]?)\|([^|]+)\|([^|]+)\|((?:[^|]|\|(?=[^|]*\)))+)(?:\|([^|]*))?$/) || [];
    if (!tag) fail('書き方が違います');
    const find = target => {
      const [slot, pattern] = target.split(/\/(.*)/);
      const found = hits.filter(h => h.type === SLOTS[slot] && new RegExp(pattern).test(h.label));
      return found.length ? found : fail(`「${target}」に合う攻撃がありません`);
    };
    const opts = options.split(' ').filter(Boolean);
    const has  = name => opts.includes(name);
    const times = Number(opts.find(o => /^x\d+$/.test(o))?.slice(1)) || undefined;
    const talent = opts.find(o => o in SLOTS);
    const own  = text => text.split(',').map(t => {
      const [stat, value] = t.split('=');
      if (!['atk', 'hp', 'def', 'em'].includes(stat)) fail('能力値の名前が違います');
      const [, slot, name] = value.match(/^&([nsb])(.+)$/) || [];
      if (!slot) return [stat, [toValue(value)]];
      const found = char.talents.filter(t => t.type === SLOTS[slot]).flatMap(t => t.multipliers || []).filter(m => m.label.startsWith(name));
      return found.length === 1 ? [stat, found[0].values.map(v => round(v / 100)), SLOTS[slot]] : fail(`倍率「${value}」が ${found.length} 件あります`);
    });
    const cons = tag[0] === 'C' ? Number(tag[1]) : undefined;
    opts.filter(o => o.startsWith('hide=')).forEach(o => find(o.slice(5)).forEach(h => { h.until = cons; }));

    const [, target, factor, add] = rates.match(/^([nsb]\/.+)\*([\d.]+)%(?:\+(.+))?$/) || [];
    const bases = target ? find(target) : [{ type: talent ? SLOTS[talent] : 'extra', label: '', terms: own(rates) }];
    const src = cons ? `命ノ星座 第${cons}重` : tag === 'PU' ? '任務で解放' : tag === 'B' ? '元素爆発' : char.passiveTalents[tag[1] - 1]?.name;
    if (!src) fail(`${tag} がありません`);
    return bases.map(base => {
      const suffix = base.label.match(/（\dヒット目）$/)?.[0] || '';
      const react  = kind === '=' ? base.react : REACTIONS.has(kind) ? kind : undefined;
      const cat    = react ? '' : kind === '=' ? base.cat ?? { normal: 'na', skill: 'sk', burst: 'bu' }[base.type] : kind === '-' ? '' : kind;
      const element = react || has('own') ? undefined : has('conv') ? 'converted' : has('phys') ? 'physical' : base.element;
      const terms  = base.terms.map(([stat, values, ...lv]) => [stat, values.map(v => round(v * (factor || 100) / 100)), ...lv]);
      if (add) own(add).forEach(([stat, values, lv]) => {
        if (lv) { terms.push([stat, values, lv]); return; } // もとの攻撃と、レベルの種類が違う倍率
        const [value] = values;
        const same = terms.find(t => t[0] === stat);
        if (!same || base.scale) fail('足す能力値が、もとの攻撃にありません');
        same[1] = same[1].map(v => round(v + value));
      });
      const count = times || (kind === '=' || target ? base.times : undefined);
      return {
        type: base.type, label: label.replace('$', base.label.replace(suffix, '')) + (bases.length > 1 || label.includes('$') ? suffix : ''),
        cat, ...(react && { react }), ...(element && { element }), ...(count > 1 && { times: count }), terms, ...(base.scale && { scale: base.scale }),
        src, ...(cons && { cons }), ...(until && { until: Number(until) }), ...((upgrade || tag === 'PU') && { upgrade: upgrade !== '!' }), ...ascOf(char, tag), ...(has('gift') && { gift: true }),
      };
    });
  });
  const keys = rows.map(r => `${r.label}|${r.src}|${r.upgrade}`);
  if (new Set(keys).size !== keys.length) throw new Error(`${char.name}: 追加の攻撃に、同じ名前があります`);
  return rows;
}

module.exports = { buildExtras, IDS: new Set(Object.keys(EXTRAS)), CHECKED };
