/**
 * artifact-store.js — 登録した聖遺物の保存と、ほかの形式の読み書き（画面には触らない）
 * ============================================================
 * 1個の形: { id, set, slot, rarity, level, main, subs: [[ステータス, 値], …], owner }
 *   next … Lv.4で付く、4つ目のサブステータス [ステータス, 値]。ファイルに入っていたときだけ
 *   main と subs のステータスの名前は js/damage-panel.js と同じ（fhp は HP の実数、hp は HP%）
 *   値は画面に出ている数（会心率 3.9% なら 3.9）。owner は読み込んだときに装備していたキャラ
 *
 * 読み込める形:
 *   GOOD       … Inventory Kamera や Genshin Optimizer の形。キャラと武器も入っていれば、それも読む。バックアップもこの形で書き出す
 *   原神シミュ2 … ii.gensim.work の「バックアップを作成」のファイル。聖遺物だけが入っている
 *   enka.network … UID で取得したデータ。キャラのレベル、武器、天賦、命ノ星座も入っている
 * ============================================================
 */
const ArtifactStore = (() => {
  const KEY   = 'gw_artifacts';
  const SLOTS = ['flower', 'plume', 'sands', 'goblet', 'circlet'];
  const MAX_LEVEL = { 3: 12, 4: 16, 5: 20 };
  const FLAT  = new Set(['fhp', 'fatk', 'fdef', 'em']);

  /** ステータスの名前の対応。[サイト, GOOD, ゲーム内データ] */
  const STATS = [
    ['fhp', 'hp', 'HP'], ['hp', 'hp_', 'HP_PERCENT'], ['fatk', 'atk', 'ATTACK'], ['atk', 'atk_', 'ATTACK_PERCENT'],
    ['fdef', 'def', 'DEFENSE'], ['def', 'def_', 'DEFENSE_PERCENT'], ['em', 'eleMas', 'ELEMENT_MASTERY'], ['er', 'enerRech_', 'CHARGE_EFFICIENCY'],
    ['cr', 'critRate_', 'CRITICAL'], ['cd', 'critDMG_', 'CRITICAL_HURT'], ['heal', 'heal_', 'HEAL_ADD'], ['phys', 'physical_dmg_', 'PHYSICAL_ADD_HURT'],
    ['pyro', 'pyro_dmg_', 'FIRE_ADD_HURT'], ['hydro', 'hydro_dmg_', 'WATER_ADD_HURT'], ['anemo', 'anemo_dmg_', 'WIND_ADD_HURT'],
    ['electro', 'electro_dmg_', 'ELEC_ADD_HURT'], ['dendro', 'dendro_dmg_', 'GRASS_ADD_HURT'], ['cryo', 'cryo_dmg_', 'ICE_ADD_HURT'], ['geo', 'geo_dmg_', 'ROCK_ADD_HURT'],
  ];
  const FROM_GOOD = Object.fromEntries(STATS.map(([own, good]) => [good, own]));
  const TO_GOOD   = Object.fromEntries(STATS.map(([own, good]) => [own, good]));
  const FROM_GAME = Object.fromEntries(STATS.map(([own, , game]) => [`FIGHT_PROP_${game}`, own]));
  const SLOT_OF_GAME = { EQUIP_BRACER: 'flower', EQUIP_NECKLACE: 'plume', EQUIP_SHOES: 'sands', EQUIP_RING: 'goblet', EQUIP_DRESS: 'circlet' };
  const SITE_IDS  = { raidenshogun: 'raiden', kaedeharakazuha: 'kazuha' };
  const GOOD_NAMES = { raiden: 'RaidenShogun', kazuha: 'KaedeharaKazuha' };

  /** 原神シミュ2のステータスの名前。[サイト, 原神シミュ2] */
  const FROM_GENSIM = Object.fromEntries([
    ['fhp', 'HP'], ['hp', 'HP%'], ['fatk', 'ATK'], ['atk', 'ATK%'], ['fdef', 'DEF'], ['def', 'DEF%'], ['em', 'Elemental Mastery'], ['er', 'Energy Recharge%'],
    ['cr', 'CRIT Rate%'], ['cd', 'CRIT DMG%'], ['heal', 'Healing%'],
    ...['Physical', 'Pyro', 'Hydro', 'Anemo', 'Electro', 'Dendro', 'Cryo', 'Geo'].map(name => [name === 'Physical' ? 'phys' : name.toLowerCase(), `${name} DMG%`]),
  ].map(([own, name]) => [name, own]));

  const roundValue = (stat, value) => (FLAT.has(stat) ? Math.round(value) : Math.round(value * 10) / 10);

  /* ── 保存 ── */
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }
  // ダメージ計算では何度も使うので、読み込んだものを覚えておく。保存したときと、ほかのタブや前のページで変えたときに読み直す
  let list = null, byId = null;
  const forget = () => { list = byId = null; };
  if (typeof window !== 'undefined') {
    addEventListener('storage', forget);
    addEventListener('pageshow', forget);
  }
  /** 登録した聖遺物の一覧。共用しているので、書き換えないこと */
  const all = () => { list ||= read(); return list; };
  /** id の聖遺物。無ければ undefined */
  const find = id => { byId ||= new Map(all().map(a => [a.id, a])); return byId.get(id); };
  /** @returns {boolean} 保存できたか（端末の空きが足りないときなどは false） */
  function save(items) {
    forget();
    try { localStorage.setItem(KEY, JSON.stringify(items)); return true; } catch { return false; }
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /** 追加か、同じ id のものの変更 */
  function put(artifact) {
    const items = read();
    const index = items.findIndex(a => a.id === artifact.id);
    const item  = { ...artifact, id: artifact.id || newId() };
    if (index < 0) items.push(item);
    else items[index] = item;
    return save(items) && item;
  }
  const remove = id => save(all().filter(a => a.id !== id));

  /* ── 読み込み ── */
  const signature = a => [a.set, a.slot, a.rarity, a.level, a.main, ...a.subs.map(s => s.join(':')).sort()].join('|');
  const baseOf    = a => [a.set, a.slot, a.rarity, a.main].join('|');
  /** old を強化したものが a か */
  const isUpgraded = (old, a) => old.level < a.level
    && old.subs.every(([stat, value]) => a.subs.some(([s, v]) => s === stat && v >= value));

  /**
   * 読み込んだものを、登録済みのものと合わせる
   * 同じものは増やさず、強化されただけのものは登録済みのほうを書き換える（ダメージ計算での装備が外れないように、id を残す）
   * @returns {{ list, added, updated, same, ids }} ids は、読み込んだ順の、登録後の id
   */
  function merge(incoming, { replace = false } = {}) {
    const list  = replace ? [] : read();
    const known = read();
    const used  = new Set();
    const count = { added: 0, updated: 0, same: 0 };
    const place = item => {
      const index = list.findIndex(a => a.id === item.id);
      if (index < 0) list.push(item);
      else list[index] = item;
    };
    const free  = known.filter(Boolean);
    const take  = test => { const hit = free.find(a => !used.has(a.id) && test(a)); if (hit) used.add(hit.id); return hit; };
    // 同じものを先に決めてから、強化されたものを探す
    const matched = incoming.map(a => { const key = signature(a); return take(old => signature(old) === key); });
    const ids = incoming.map((a, i) => {
      let old = matched[i];
      if (old) count.same += 1;
      else {
        const candidates = free.filter(b => !used.has(b.id) && baseOf(b) === baseOf(a) && isUpgraded(b, a));
        if (candidates.length === 1) { [old] = candidates; used.add(old.id); count.updated += 1; } else count.added += 1;
      }
      const item = { ...a, id: old?.id || newId() + i.toString(36), ...((a.owner || old?.owner) && { owner: a.owner || old.owner }) };
      place(item);
      return item.id;
    });
    // 1人が同じ部位を2つ持たないよう、外したことが分かるものは持ち主を消す
    const worn = new Map(incoming.map((a, i) => [`${a.owner}|${a.slot}`, ids[i]]).filter(([key]) => !key.startsWith('undefined')));
    list.forEach(a => { if (a.owner && worn.has(`${a.owner}|${a.slot}`) && worn.get(`${a.owner}|${a.slot}`) !== a.id) delete a.owner; });
    return { list, ids, ...count };
  }

  const isValid = (a, sets) => sets.has(a.set) && SLOTS.includes(a.slot) && MAX_LEVEL[a.rarity] !== undefined && a.main
    && a.level >= 0 && a.level <= MAX_LEVEL[a.rarity];

  /** GOOD の1個。名前は「GladiatorsFinale」のような書き方で、小文字にするとサイトのIDになる */
  const goodId = key => { const id = String(key || '').toLowerCase(); return SITE_IDS[id] || id; };
  function fromGood({ setKey, slotKey, level, rarity, mainStatKey, substats, unactivatedSubstats, location }) {
    const owner  = goodId(location);
    const [next] = (unactivatedSubstats || []).filter(s => FROM_GOOD[s.key] && s.value > 0);
    return {
      set: String(setKey || '').toLowerCase(), slot: slotKey, rarity: Number(rarity), level: Number(level), main: FROM_GOOD[mainStatKey],
      subs: (substats || []).filter(s => FROM_GOOD[s.key] && s.value > 0).slice(0, 4).map(({ key, value }) => [FROM_GOOD[key], roundValue(FROM_GOOD[key], value)]),
      ...(next && { next: [FROM_GOOD[next.key], roundValue(FROM_GOOD[next.key], next.value)] }),
      ...(owner && !owner.startsWith('traveler') && { owner }),
    };
  }

  /** GOOD のキャラと武器。旅人は、元素が分からないので入れない。天賦レベルは、命ノ星座の+3を足した後の値に直す */
  function buildsOfGood({ characters = [], weapons = [] }, { raises, weapons: weaponTable, characters: people }) {
    const known = new Set(Object.values(people).map(([id]) => id));
    const names = new Set(Object.values(weaponTable));
    return characters.map(c => {
      const id     = goodId(c.key);
      const held   = weapons.find(w => w.location && goodId(w.location) === id);
      const weapon = held && String(held.key).toLowerCase();
      const cons   = Number(c.constellation) || 0;
      const talent = ([key, type]) => {
        const level = Number(c.talent?.[key]);
        return level > 0 ? [[`${type}Level`, level + (Object.entries(raises[id] || {}).some(([need, raised]) => raised === type && need <= cons) ? 3 : 0)]] : [];
      };
      return known.has(id) && {
        id,
        build: {
          charStage: stageOf(Number(c.level) || 1, Number(c.ascension) || 0), constellation: cons,
          ...Object.fromEntries([['auto', 'normal'], ['skill', 'skill'], ['burst', 'burst']].flatMap(talent)),
          ...(names.has(weapon) && { weapon, weaponStage: stageOf(Number(held.level) || 1, Number(held.ascension) || 0), rank: Number(held.refinement) || 1 }),
        },
      };
    });
  }

  /** 原神シミュ2の1個 */
  function fromGensim({ setId, piece, star, lv, main, sub, owner }, { sets, characters }) {
    return {
      set: sets[setId], slot: SLOTS[piece], rarity: star, level: lv, main: FROM_GENSIM[main],
      subs: (sub || []).filter(s => FROM_GENSIM[s.key] && s.value > 0).slice(0, 4).map(({ key, value }) => [FROM_GENSIM[key], roundValue(FROM_GENSIM[key], value)]),
      ...(characters[owner] && { owner: characters[owner] }),
    };
  }

  const PHASES = [20, 40, 50, 60, 70, 80, 90];
  /** レベルと突破段階を、入力の形に直す。「80+」は、Lv.80 のまま突破した後 */
  const stageOf = (level, phase) => `${level}${phase > 0 && PHASES[phase - 1] === level ? '+' : ''}`;

  /** enka.network の1人分。聖遺物と、ダメージ計算に入れる設定を返す */
  function fromEnka(avatar, table) {
    const [id, ...skills] = table.characters[avatar.skillDepotId] || [];
    if (!id) return null;
    const equips = avatar.equipList || [];
    const artifacts = equips.filter(e => e.reliquary).map(({ reliquary, flat }) => ({
      set: table.sets[flat.setId || flat.icon?.match(/_(\d+)_/)?.[1]], slot: SLOT_OF_GAME[flat.equipType],
      rarity: flat.rankLevel, level: reliquary.level - 1, main: FROM_GAME[flat.reliquaryMainstat?.mainPropId],
      subs: (flat.reliquarySubstats || []).filter(s => FROM_GAME[s.appendPropId])
        .map(s => [FROM_GAME[s.appendPropId], roundValue(FROM_GAME[s.appendPropId], s.statValue)]),
      owner: id,
    }));
    const prop   = key => Number(avatar.propMap?.[key]?.val || 0);
    const levels = avatar.skillLevelMap || {};
    // 旅人の天賦は、通常攻撃だけ6けたで、ほかは元素スキル、元素爆発の順
    const order  = skills.length ? skills : Object.keys(levels).map(Number).sort((a, b) => (b > 99999) - (a > 99999) || a - b);
    const extra  = [31, 32, 39].map(n => Object.entries(avatar.proudSkillExtraLevelMap || {})
      .filter(([group]) => group % 100 === n).reduce((sum, [, value]) => sum + value, 0));
    const [normalLevel, skillLevel, burstLevel] = order.slice(0, 3).map((skill, i) => (levels[skill] ? levels[skill] + extra[i] : undefined));
    const held   = equips.find(e => e.weapon);
    const weapon = held && table.weapons[held.itemId];
    const known  = Object.fromEntries(Object.entries({ normalLevel, skillLevel, burstLevel }).filter(([, v]) => v));
    return {
      id, artifacts,
      build: {
        charStage: stageOf(prop(4001), prop(1002)), constellation: (avatar.talentIdList || []).length, ...known,
        ...(weapon && {
          weapon, weaponStage: stageOf(held.weapon.level, held.weapon.promoteLevel || 0),
          rank: 1 + (Object.values(held.weapon.affixMap || {})[0] || 0),
        }),
      },
    };
  }

  /**
   * 貼り付けた文章やファイルの中身を読み取る
   * @param {string} text
   * @param {object[]} sets - data/gear.json の sets
   * @param {function} loadTable - data/uid.json を読み込む関数（番号や名前を、サイトのIDに直すときだけ使う）
   * @returns {Promise<{ artifacts, characters: [{ id, build, count }], skipped, player }>}
   */
  async function parse(text, sets, loadTable) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('データの形が違います。全部をコピーできているか確かめてください'); }
    const known = new Set(sets.map(s => s.id));
    const pick  = list => ({ artifacts: list.filter(a => isValid(a, known)), skipped: list.filter(a => !isValid(a, known)).length });
    if (Array.isArray(data?.artifacts) || (data?.format === 'GOOD' && Array.isArray(data.characters))) {
      const people = data.characters?.length ? buildsOfGood(data, await loadTable()) : [];
      return { ...pick((data.artifacts || []).map(fromGood)), characters: people.filter(Boolean), missing: people.filter(p => !p).length };
    }
    if (/^gensim/.test(data?.app) && Array.isArray(data.artifact)) {
      const { gensim } = await loadTable();
      return { ...pick(data.artifact.map(a => fromGensim(a, gensim))), characters: [] };
    }
    if (data?.playerInfo) {
      if (!data.avatarInfoList?.length) {
        throw new Error('公開されているキャラがいません。ゲームの「プロフィール編集」でキャラを並べ、「キャラクター詳細を公開」をオンにしてください');
      }
      const table  = await loadTable();
      const people = data.avatarInfoList.map(a => fromEnka(a, table));
      return {
        ...pick(people.flatMap(p => p?.artifacts || [])),
        characters: people.filter(Boolean).map(({ id, build }) => ({ id, build })),
        missing: people.filter(p => !p).length, player: data.playerInfo.nickname,
      };
    }
    if (data?.app === 'genshin-wiki-backup') throw new Error('全部をまとめて保存したファイルです。設定の「ファイルから戻す」で選んでください');
    throw new Error('読み込めるデータではありません。UID のデータ、Inventory Kamera などの GOOD 形式のファイル、原神シミュ2のバックアップのどれかを選んでください');
  }

  /** バックアップ。ほかのツールでも読み込める GOOD 形式 */
  function toGood(list, setNames) {
    const pascal = (id, name) => (name || id).replace(/['’]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
    return {
      format: 'GOOD', version: 2, source: 'genshin-wiki',
      artifacts: list.map(a => ({
        setKey: pascal(a.set, setNames[a.set]), slotKey: a.slot, level: a.level, rarity: a.rarity, mainStatKey: TO_GOOD[a.main],
        location: a.owner ? GOOD_NAMES[a.owner] || pascal(a.owner) : '', lock: false,
        substats: a.subs.map(([stat, value]) => ({ key: TO_GOOD[stat], value })),
        ...(a.next && a.level < 4 && a.subs.length < 4 && { unactivatedSubstats: [{ key: TO_GOOD[a.next[0]], value: a.next[1] }] }),
      })),
    };
  }

  /** 会心スコア。会心率×2＋会心ダメージ（サブステータスの分だけ） */
  const score = a => a.subs.reduce((sum, [stat, value]) => sum + (stat === 'cr' ? value * 2 : stat === 'cd' ? value : 0), 0);

  return { SLOTS, MAX_LEVEL, FLAT, all, find, save, put, remove, merge, parse, toGood, score };
})();

if (typeof module !== 'undefined') module.exports = ArtifactStore; // Node.js で確かめるとき用
