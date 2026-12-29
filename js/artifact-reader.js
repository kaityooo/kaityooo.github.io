/**
 * artifact-reader.js — ゲームの画面の画像から、聖遺物1個を読み取る（js/artifact-ui.js から使う）
 * ============================================================
 * 文字の読み取りには Tesseract.js（vendor/tesseract/）を使う。端末の中で動き、画像はどこにも送らない。
 * 1回目は画像全体を読んで、名前、部位、セットの文字から、聖遺物の説明が出ている場所を見つける。
 * 2回目はその場所を1行ずつに分け、白地に黒い文字にそろえてから読む。最後に、2回の結果を合わせる。
 *
 * 読みまちがいの見つけ方: サブステータスは、決まった上がり幅の足し算でしか増えない。メインステータスは、レベルで決まる。
 * ありえない数値は採用せず、確かめてほしい項目（doubts）に入れる。
 * ============================================================
 */
const ArtifactReader = (() => {
  const FOLDER = 'vendor/tesseract/';
  const FLAT   = ArtifactStore.FLAT;

  /* ── 文字の照合 ── */
  const clean = text => text.normalize('NFKC').replace(/\s/g, '').replace(/[十＋]/g, '+').replace(/[，､]/g, ',')
    .replace(/([撃御])[カヵ]/g, '$1力');

  /** text のどこかに word がどれくらい近い形で入っているか。同じなら 1 */
  function likeness(text, word) {
    let row = new Array(text.length + 1).fill(0); // 前後に余計な文字があってもよい
    for (let i = 1; i <= word.length; i++) {
      const next = [i];
      for (let j = 1; j <= text.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (word[i - 1] === text[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return 1 - Math.min(...row) / word.length;
  }
  /** 一番近いものを選ぶ。@returns {{ item, score, line }} */
  function closest(lines, items, wordOf, least) {
    let best = null;
    items.forEach(item => {
      const word = wordOf(item);
      lines.forEach(line => {
        const { plain } = line;
        // 「幸運」のような短い名前は、説明の文の中にも出てくるので、それだけの行に限る
        if (word.length < 5 && plain.length > word.length + 2) return;
        const score = likeness(plain, word) - Math.min(0.1, Math.abs(plain.length - word.length) * 0.005);
        if (score >= (word.length < 4 ? 0.9 : least) && (!best || score > best.score)) best = { item, score, line };
      });
    });
    return best;
  }

  /* ── ありえる数値 ── */
  /** ★5の1回分の上がり幅の最大。実際はその 70、80、90、100% のどれか */
  const ROLL = { fhp: 298.75, fatk: 19.45, fdef: 23.15, hp: 5.83, atk: 5.83, def: 7.29, em: 23.31, er: 6.48, cr: 3.89, cd: 7.77 };
  const possible = new Map();
  function possibleValues(stat, rarity) {
    const key = `${stat}${rarity}`;
    if (!possible.has(key)) {
      const top    = ROLL[stat] * (rarity === 5 ? 1 : 0.8);
      const values = new Set();
      for (let rolls = 1; rolls <= (rarity === 5 ? 6 : 5); rolls++) {
        for (let tenths = rolls * 7; tenths <= rolls * 10; tenths++) {
          const value = top * tenths / 10;
          values.add(FLAT.has(stat) ? Math.round(value) : Math.round(value * 10));
          // 上がり幅の端数の分だけ、表示がずれることがある
          values.add(FLAT.has(stat) ? Math.round(value * 0.9985) : Math.round(value * 9.985)).add(FLAT.has(stat) ? Math.round(value * 1.0015) : Math.round(value * 10.015));
        }
      }
      possible.set(key, values);
    }
    return possible.get(key);
  }
  const isPossible = (stat, value, rarity) => rarity < 4 || possibleValues(stat, rarity).has(FLAT.has(stat) ? value : Math.round(value * 10));

  /** 読み取った数字を、ステータスの値にする。小数点を読み落としたとき（210%）は補う */
  function numberOf(text) {
    const fixed = text.replace(/[OoQ〇]/g, '0').replace(/[lI|]/g, '1').replace(/[,、']/g, '').replace(/[。・]/g, '.');
    const [, digits, rest] = fixed.match(/^([\d.]*\d)(.*)$/) || [];
    if (!digits) return null;
    if (digits.includes('.')) return { value: Number(digits.match(/^\d*\.\d/)?.[0]), percent: true }; // 「%」を数字と読んだ分は捨てる
    const percent = rest.includes('%');
    return { value: digits / (percent ? 10 : 1), percent };
  }

  const NAMES = [
    ['元素チャージ効率', 'er'], ['会心ダメージ', 'cd'], ['元素熟知', 'em'], ['会心率', 'cr'], ['攻撃力', 'atk'], ['防御力', 'def'], ['HP', 'hp'],
  ];

  /* ── 行から聖遺物を組み立てる ── */
  /** 横に並んだ文字を1行にまとめる */
  function rowsOf(lines) {
    const rows = [];
    [...lines].sort((a, b) => a.y0 - b.y0).forEach(line => {
      const middle = (line.y0 + line.y1) / 2;
      const row = rows.find(r => middle > r.y0 && middle < r.y1 && Math.abs((r.y1 - r.y0) - (line.y1 - line.y0)) < (r.y1 - r.y0));
      if (row) {
        row.parts.push(line);
        row.y1 = Math.max(row.y1, line.y1);
      } else rows.push({ y0: line.y0, y1: line.y1, parts: [line] });
    });
    return rows.map(({ y0, y1, parts }) => ({ y0, y1, x0: Math.min(...parts.map(p => p.x0)), plain: parts.sort((a, b) => a.x0 - b.x0).map(p => p.plain).join('') }));
  }

  /**
   * @param {object[]} found - 読み取った行 { text, x0, y0, x1, y1 }
   * @param {object[]} sets  - data/artifacts.json の聖遺物
   * @returns {object} { set, slot, rarity, level, main, subs, checked: { main, subs: ありえる数値だったか }, area: 説明が出ている場所 }
   */
  function parse(found, sets) {
    const lines  = found.map(l => ({ ...l, plain: clean(l.text) })).filter(l => l.plain.length > 1);
    const pieces = sets.flatMap(s => s.pieces.map(p => ({ ...p, set: s.id, rarity: s.rarity })));
    const piece  = closest(lines, pieces, p => p.name, 0.6);
    const label  = closest(lines, Object.entries(PIECE_SLOTS), ([, s]) => s.name, 0.9)
      || closest(lines.filter(l => l.plain.length < 5), Object.entries(PIECE_SLOTS), ([, s]) => s.name.slice(0, 2), 0.9);
    const titles = lines.filter(l => !piece || l.y0 > piece.line.y0);
    const title  = closest(titles, sets, s => s.name, 0.7);
    const result = {
      set: piece && (!title || piece.score >= title.score || piece.item.set === title.item.id) ? piece.item.set : title?.item.id,
      slot: piece && (!label || piece.score > 0.8) ? piece.item.slot : label?.item[0],
      subs: [], checked: { subs: {} },
    };
    const top    = piece?.line || label?.line;
    if (!top) {
      // 名前が読めなくても、「攻撃力+10.5%」のような行があれば、そのまわりをもう一度読む
      const near = lines.filter(l => /\+\d/.test(l.plain) && NAMES.some(([text]) => likeness(l.plain.split('+')[0], text) > 0.7));
      if (near.length) {
        const height = Math.max(...near.map(l => l.y1 - l.y0));
        const x0 = Math.min(...near.map(l => l.x0)) - height * 1.5;
        result.area = { x0, x1: x0 + height * 17, y0: Math.min(...near.map(l => l.y0)) - height * 13, y1: Math.max(...near.map(l => l.y1)) + height * 5, height };
      }
      return result;
    }

    // 説明が出ている縦の列だけを見る。左の一覧などの文字は使わない
    const height = (label?.line || top).y1 - (label?.line || top).y0;
    const left   = Math.min(...[piece, label, title].filter(Boolean).map(f => f.line.x0)) - height * 2;
    // サブステータスは、セットの名前か、「2セット:」で始まる説明の上まで
    const texts  = lines.filter(l => l.y0 > top.y1 && l.x0 >= left && /^.{0,3}セット:|[24]セット/.test(l.plain)).map(l => l.y0);
    const end    = Math.min(title && title.line.y0 > top.y0 ? title.line.y0 : Infinity, ...texts);
    const column = lines.filter(l => l.x0 >= left && l.x0 < left + height * 22 && l.y0 >= top.y0 - 2 && l.y0 < end - 2);
    const bottom = end < Infinity ? Math.max(end, title?.line.y1 || 0) : Math.max(...column.map(l => l.y1));
    result.area  = {
      x0: left + height * 1.4, x1: Math.max(...column.filter(l => l.x0 < left + height * 5 && !l.plain.startsWith('UID')).map(l => l.x1), left + height * 14) + height / 2,
      y0: top.y0 - height * (piece ? 0.5 : 3), y1: bottom + height * (end < Infinity ? 0.4 : 3), height,
    };
    result.wearer = lines.find(l => l.x0 >= left && /装備[済中]/.test(l.plain))?.plain;

    const start  = (label?.line || top).y0;
    const rows   = rowsOf(column.filter(l => l.y0 >= start));
    const plus   = rows.map(r => r.plain.indexOf('+'));
    const levels = rows.map(r => r.plain.match(/^\D{0,2}\+\D?(\d{1,2})\D{0,2}$/)?.[1]).filter(l => l && Number(l) <= 20);
    const level  = levels.length ? Number(levels[0]) : null;

    const mains = ArtifactUI.mainsOf(result.slot || 'circlet');
    const above = rows.filter((r, i) => plus[i] < 0);
    if (mains.length === 1) [result.main] = mains;
    else {
      const main = closest(above.map(r => ({ ...r, plain: r.plain.replace(/[\d.,%_]+$/, '') })), mains, m => ArtifactUI.statName(m), 0.7);
      if (main) result.main = main.item;
    }
    // レアリティとレベルは、メインステータスの数値と合う組み合わせを選ぶ
    const numbers = above.map(r => r.plain.match(/[\dOoQlI|.,]+%?$/)?.[0]).filter(Boolean).map(t => numberOf(t)).filter(Boolean);
    const fits = (rarity, at) => {
      const value = DamagePanel.mainValue({ rarity, level: at, main: result.main });
      return numbers.some(n => (FLAT.has(result.main) ? Math.abs(value - n.value) < 1 + value / 1000 : Math.abs(value * 100 - n.value) < 0.11));
    };
    const best = sets.find(s => s.id === result.set)?.rarity || 5;
    if (result.main) {
      const pairs = [best, best - 1].filter(r => r > 2).flatMap(rarity => Array.from({ length: ArtifactStore.MAX_LEVEL[rarity] + 1 }, (_, i) => ({ rarity, level: ArtifactStore.MAX_LEVEL[rarity] - i })));
      const pair  = pairs.find(p => p.level === level && fits(p.rarity, p.level)) || (level === null && pairs.find(p => fits(p.rarity, p.level)));
      if (pair) Object.assign(result, pair, { checked: { ...result.checked, main: true } });
    }
    if (result.level === undefined && level !== null) {
      result.level = level;
      if (mains.length === 1) result.checked.main = true; // 花と羽は、数値を読みまちがえても決まる
    }
    result.rarity ||= best;

    rows.forEach((r, i) => {
      if (plus[i] < 2) return;
      const [word, tail] = [r.plain.slice(0, plus[i]), r.plain.slice(plus[i] + 1)];
      const name  = NAMES.map(([text, stat]) => ({ stat, score: likeness(word, text) })).reduce((a, b) => (b.score > a.score ? b : a));
      const number = numberOf(tail);
      if (name.score < 0.6 || !number) return;
      const isPair = ['hp', 'atk', 'def'].includes(name.stat);
      const stat   = isPair && !number.percent ? `f${name.stat}` : name.stat;
      const value  = FLAT.has(stat) || number.percent ? number.value : number.value / 10;
      if (stat === result.main || result.subs.some(([s]) => s === stat) || result.subs.length > 3) return;
      result.subs.push([stat, value]);
      result.checked.subs[stat] = isPossible(stat, value, result.rarity);
    });
    return result;
  }

  /** 2回の結果を合わせる。second は、説明の場所だけを大きくして読んだもの */
  function merge(first, second) {
    const pick  = (key, good) => (good(second) || !good(first) ? second[key] : first[key]) ?? first[key];
    const main  = r => r.checked.main;
    // 1回目だけにあって、ありえない数値のものは、セットの説明の文を読んだもの
    const stats = [...new Set([...second.subs, ...first.subs.filter(([s]) => first.checked.subs[s])].map(([s]) => s))];
    const doubts = [];
    const subs = stats.map(stat => {
      const [a, b] = [first, second].map(r => r.subs.find(([s]) => s === stat) && { value: r.subs.find(([s]) => s === stat)[1], ok: r.checked.subs[stat] });
      const best = b && (b.ok || !a?.ok) ? b : a;
      if (!best.ok || (a?.ok && b?.ok && a.value !== b.value)) doubts.push(stat);
      return { stat, value: best.value, ok: best.ok };
    }).sort((a, b) => b.ok - a.ok).slice(0, 4); // 読みまちがいで増えたものは、ありえる数値を優先して外す
    const order  = stat => [second, first].map(r => r.subs.findIndex(([s]) => s === stat)).find(i => i >= 0);
    const result = {
      set: second.set || first.set, slot: second.slot || first.slot,
      main: pick('main', main), rarity: pick('rarity', main), level: pick('level', main),
      subs: subs.sort((a, b) => order(a.stat) - order(b.stat)).map(({ stat, value }) => [stat, value]),
    };
    if (!result.set || !result.slot) doubts.push('set');
    if (!first.checked.main && !second.checked.main) doubts.push('main');
    if (result.subs.length < (result.level >= 4 ? 4 : 3) && result.rarity === 5) doubts.push('count');
    return { ...result, doubts: doubts.filter(d => !ROLL[d] || result.subs.some(([s]) => s === d)), wearer: first.wearer };
  }

  /* ── 画像を読む ── */
  let engine = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      Object.assign(script, { src, onload: resolve, onerror: () => { script.remove(); reject(new Error('読み取りの準備ができませんでした。電波の状態を確かめて、もう一度試してください。')); } });
      document.head.append(script);
    });
  }
  /** 読み取りの準備。最初の1回だけ、約5MBを取得する */
  function start() {
    engine ||= (async () => {
      if (!window.Tesseract) await loadScript(`${FOLDER}tesseract.min.js`);
      const base = new URL(FOLDER, location.href).href;
      return Tesseract.createWorker('jpn', 1, { workerPath: `${base}worker.min.js`, corePath: `${base}tesseract-core-simd-lstm.wasm.js`, langPath: base.slice(0, -1), workerBlobURL: false });
    })();
    engine.catch(() => { engine = null; }); // 次に押したときに、もう一度試す
    return engine;
  }
  async function stop() {
    const old = engine;
    engine = null;
    await (await old?.catch(() => null))?.terminate();
  }

  /** 画像の一部を、読みやすい大きさにして取り出す */
  function cut(image, { x0, y0, x1, y1 }, scale) {
    const canvas = document.createElement('canvas');
    canvas.width  = Math.round((x1 - x0) * scale);
    canvas.height = Math.round((y1 - y0) * scale);
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  /**
   * 明るい背景の暗い文字も、暗い背景の明るい文字も、白地に黒い文字にする
   * まわりの平均の明るさとの差だけを残すので、背景の色の変わり目も消える
   */
  function flatten(canvas, radius) {
    const { width, height } = canvas;
    const context = canvas.getContext('2d');
    const image = context.getImageData(0, 0, width, height);
    const { data } = image;
    const gray = new Float32Array(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
    // 左上からの合計の表を作ると、四角の中の平均がすぐ出る
    const sums = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < width; x++) {
        row += gray[y * width + x];
        sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
      }
    }
    for (let y = 0; y < height; y++) {
      const [top, bottom] = [Math.max(0, y - radius), Math.min(height, y + radius + 1)];
      for (let x = 0; x < width; x++) {
        const [left, right] = [Math.max(0, x - radius), Math.min(width, x + radius + 1)];
        const mean = (sums[bottom * (width + 1) + right] - sums[top * (width + 1) + right] - sums[bottom * (width + 1) + left] + sums[top * (width + 1) + left]) / ((bottom - top) * (right - left));
        const at = (y * width + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = 255 - Math.min(255, 2 * Math.abs(gray[y * width + x] - mean));
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }
  async function linesOf(worker, canvas, scale) {
    await worker.setParameters({ tessedit_pageseg_mode: '11' }); // 文字をばらばらに探す
    const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
    return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(({ text, bbox }) => ({
      text, x0: bbox.x0 / scale, y0: bbox.y0 / scale, x1: bbox.x1 / scale, y1: bbox.y1 / scale,
    }));
  }

  /** 文字のある所を探して、1行ずつに分ける。@returns {object[]} { x0, y0, x1, y1 } の一覧 */
  function bandsOf(canvas, height) {
    const flat = flatten(cut(canvas, { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height }, 1), Math.round(height));
    const { data, width } = flat.getContext('2d').getImageData(0, 0, flat.width, flat.height);
    const isInk = (x, y) => data[(y * width + x) * 4] < 150;
    const raw = Array.from({ length: flat.height }, (_, y) => {
      let count = 0;
      for (let x = 0; x < width; x++) if (isInk(x, y)) count += 1;
      return count;
    });
    // 行と行の間にもある分（枠の縦線など）を引く
    const reach = Math.round(height * 1.5);
    const inked = raw.map((count, y) => count - Math.min(...raw.slice(Math.max(0, y - reach), y + reach + 1)));
    let bands  = [];
    let from   = -1;
    [...inked, 0].forEach((count, y) => {
      const has = count > 2;
      if (has && from < 0) from = y;
      if (!has && from >= 0) {
        const last = bands.at(-1);
        if (last && from - last[1] < height * 0.12) last[1] = y; // 濁点などで切れた分をつなぐ
        else bands.push([from, y]);
        from = -1;
      }
    });
    bands = bands.filter(([top, bottom]) => bottom - top > height * 0.45);
    // くっついた2行は、高さがほかの行の倍くらいになるので、真ん中あたりの文字が一番少ない高さで分ける
    const usual = bands.map(([top, bottom]) => bottom - top).sort((a, b) => a - b)[Math.floor(bands.length / 2)];
    const split = ([top, bottom]) => {
      if (bottom - top < usual * 1.7) return [[top, bottom]];
      let at = 0;
      for (let y = Math.round(top + usual * 0.7); y < bottom - usual * 0.7; y++) if (!at || inked[y] < inked[at]) at = y;
      // 大きな数字の1行を分けないように、間に文字がほとんど無いときだけ分ける
      const mean = inked.slice(top, bottom).reduce((a, b) => a + b, 0) / (bottom - top);
      return at && inked[at] < mean * 0.35 ? [...split([top, at]), ...split([at, bottom])] : [[top, bottom]];
    };
    return bands.flatMap(split).map(([y0, y1]) => {
      const xs = [];
      for (let x = 0; x < width; x++) {
        let count = 0;
        for (let y = y0; y < y1; y++) if (isInk(x, y)) count += 1;
        if (count > 1 && count < (y1 - y0) * 0.95) xs.push(x);
      }
      return { y0, y1, x0: xs[0] ?? 0, x1: (xs.at(-1) ?? width) + 1 };
    });
  }
  /** 1行を、白地に黒い文字にする。背景の明るさは、行の中で一番多い明るさとみなす */
  function darken(canvas) {
    const context = canvas.getContext('2d');
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = image;
    const gray  = i => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    const order = Array.from({ length: data.length / 16 }, (_, i) => gray(i * 16)).sort((a, b) => a - b);
    const [low, back, high] = [0.02, 0.5, 0.98].map(rate => order[Math.floor((order.length - 1) * rate)]);
    const text = high - back > back - low ? high : low;
    for (let i = 0; i < data.length; i += 4) {
      const ink = Math.min(1, Math.max(0, (gray(i) - back) / (text - back || 1)));
      data[i] = data[i + 1] = data[i + 2] = 255 * (1 - ink);
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }
  /** 説明が出ている場所を、1行ずつ読む */
  async function readRows(worker, image, box) {
    const canvas = cut(image, box, 1);
    const rows   = [];
    await worker.setParameters({ tessedit_pageseg_mode: '7' }); // 1行だけの画像として読む
    for (const { x0, y0, x1, y1 } of bandsOf(canvas, box.height)) {
      const pad  = Math.round((y1 - y0) * 0.2);
      const area = { x0: Math.max(0, x0 - pad), y0: Math.max(0, y0 - pad), x1: Math.min(canvas.width, x1 + pad), y1: Math.min(canvas.height, y1 + pad) };
      const row  = darken(cut(canvas, area, 44 / (area.y1 - area.y0)));
      const { data } = await worker.recognize(row);
      rows.push({ text: data.text, x0: box.x0 + x0, y0: box.y0 + y0, x1: box.x0 + x1, y1: box.y0 + y1 });
    }
    return rows;
  }

  const WIDTH = 1600; // 1回目に読むときの、画像全体の幅
  /**
   * @param {Blob} file
   * @param {object[]} sets - data/artifacts.json の聖遺物
   * @returns {Promise<object>} { set, slot, rarity, level, main, subs, doubts: 確かめてほしい項目, wearer: 「胡桃装備済」のような文字, picture: 読み取った場所の canvas }
   */
  async function read(file, sets) {
    const image = await createImageBitmap(file).catch(() => { throw new Error('画像を開けませんでした。'); });
    const worker = await start();
    const whole  = { x0: 0, y0: 0, x1: image.width, y1: image.height };
    const scale  = Math.min(WIDTH / image.width, 2); // 切り抜いた小さい画像は、2倍までにする
    const canvas = cut(image, whole, scale);
    const lines  = await linesOf(worker, canvas, scale);
    let first = parse(lines, sets);
    // 明るい背景と暗い背景が混ざった画面は、背景を消してから読み直す
    if (!first.area || !first.set) first = parse([...lines, ...await linesOf(worker, flatten(canvas, 20), scale)], sets);
    let result = first, box = whole;
    if (first.area) {
      const { area } = first;
      box = { ...area, x0: Math.max(0, area.x0), y0: Math.max(0, area.y0), x1: Math.min(image.width, area.x1), y1: Math.min(image.height, area.y1) };
      const rows = await readRows(worker, image, box);
      result = merge(first, parse(rows, sets));
    }
    const picture = cut(image, box, Math.min(1, 700 / (box.x1 - box.x0)));
    image.close();
    if (!result.set && !result.slot && !result.subs.length) throw new Error('聖遺物の文字が見つかりませんでした。名前とサブステータスが写っている画像を選んでください。');
    return { ...result, picture };
  }

  return { read, parse, merge, stop, isPossible };
})();
