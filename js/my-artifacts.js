/* my-artifacts.js — 登録した聖遺物のページ（保存は js/artifact-store.js、カードとパネルは js/artifact-ui.js） */
document.addEventListener('DOMContentLoaded', async () => {
  const box = document.getElementById('relicContent');
  let sets, setNames;
  try {
    const [gear, list, index, { artifacts }] = await Promise.all(
      ['gear', 'characters', 'index', 'artifacts'].map(name => fetchJSON(`data/${name}.json`)));
    const names = Object.fromEntries(list.characters.map(c => [c.id, c.name]));
    // 手書きのキャラ（夜蘭など）は一覧用の要約に無いので、1人ずつ取得する
    await Promise.all(index.characters.filter(id => !names[id]).map(async id => { names[id] = (await fetchJSON(`data/${id}.json`)).name; }));
    ({ sets } = gear);
    setNames = Object.fromEntries(artifacts.map(a => [a.id, a.nameEn])); // バックアップの名前に使う
    ArtifactUI.init({ sets, names });
  } catch (e) {
    console.error('[my-artifacts.js]', e);
    showItemError(box, 'データを読み込めませんでした');
    return;
  }

  box.innerHTML = `
    <div class="relic-actions">
      <button type="button" class="relic-btn relic-btn--main" data-action="import">UIDや画像から読み込む</button>
      <button type="button" class="relic-btn" data-action="add">1個ずつ登録</button>
      <button type="button" class="relic-btn" data-action="backup">バックアップ</button>
    </div>
    <p class="relic-notice" id="relicNotice" role="status" hidden></p>
    <div class="relic-tools">
      <select class="dmg-input dmg-select" id="relicSlot" aria-label="部位で絞り込む">
        <option value="">すべての部位</option>${ArtifactStore.SLOTS.map(s => `<option value="${s}">${PIECE_SLOTS[s].name}</option>`).join('')}
      </select>
      <select class="dmg-input dmg-select" id="relicSet" aria-label="セットで絞り込む"></select>
      <select class="dmg-input dmg-select" id="relicMain" aria-label="メインステータスで絞り込む"></select>
      <select class="dmg-input dmg-select" id="relicSort" aria-label="並べ替え">
        ${Object.entries(ArtifactUI.SORTS).map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}
      </select>
    </div>
    <p class="item-count" id="relicCount" aria-live="polite"></p>
    <div class="relic-list relic-list--page" id="relicList"></div>`;

  const el   = id => document.getElementById(id);
  const show = ArtifactUI.listRenderer(el('relicList'), artifact => ArtifactUI.openForm({
    artifact, onSave: update, onDelete: a => { ArtifactStore.remove(a.id); update(); },
  }));

  /** 登録されているものだけを、絞り込みの選択肢に出す。選んでいたものが無くなったら「すべて」に戻る */
  function fillOptions(list) {
    const fill = (select, html) => { const { value } = select; select.innerHTML = html; select.value = value; if (select.selectedIndex < 0) select.value = ''; };
    const owned = new Set(list.map(a => a.set));
    const mains = new Set(list.filter(a => !el('relicSlot').value || a.slot === el('relicSlot').value).map(a => a.main));
    const order = [...new Set(ArtifactStore.SLOTS.flatMap(ArtifactUI.mainsOf))];
    fill(el('relicSet'), `<option value="">すべてのセット</option>${ArtifactUI.setOptions('', s => owned.has(s.id))}`);
    fill(el('relicMain'), `<option value="">すべてのメイン</option>${order.filter(m => mains.has(m)).map(m => `<option value="${m}">${ArtifactUI.statName(m)}${m === 'fhp' || m === 'fatk' ? '（実数）' : ''}</option>`).join('')}`);
  }

  function update() {
    const all = ArtifactStore.all();
    fillOptions(all);
    const hits = ArtifactUI.sortBy(all.filter(a => [['relicSlot', 'slot'], ['relicSet', 'set'], ['relicMain', 'main']]
      .every(([id, key]) => !el(id).value || a[key] === el(id).value)), el('relicSort').value);
    el('relicCount').textContent = `${hits.length}個 / 全${all.length}個`;
    show(hits, all.length ? '条件に合う聖遺物がありません。' : 'まだ登録されていません。UIDから読み込むか、1個ずつ登録してください。');
    box.querySelector('[data-action="backup"]').disabled = !all.length;
  }

  function notify({ added, updated, characters }) {
    el('relicNotice').hidden = false;
    el('relicNotice').innerHTML = `読み込みました（新しい聖遺物 ${added}個${updated ? `、強化 ${updated}個` : ''}）。${
      characters.length ? `<a href="damage.html?id=${characters[0].id}">ダメージ計算を開く</a>` : ''}`;
    update();
  }

  function backup() {
    const now  = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(ArtifactStore.toGood(ArtifactStore.all(), setNames))], { type: 'application/json' }));
    link.download = `seiibutsu_${date}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  box.addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'add') ArtifactUI.openForm({ onSave: update });
    if (action === 'import') ArtifactUI.openImport({ onDone: notify });
    if (action === 'backup') backup();
  });
  box.querySelectorAll('.relic-tools select').forEach(select => select.addEventListener('change', update));
  update();
});
