/**
 * character-effects.js — 固有天賦、元素スキル、元素爆発、命ノ星座の強化効果を、ダメージ計算用に書き直した表（手書き）
 * ============================================================
 * update-damage.js が読み取り、data/damage/{id}.json の effects を作る。新しいキャラが増えたら、ここに足す。
 * どちらの表にも無いキャラがいると「要確認」を出す。計算に使う効果が無いキャラは空の配列にする。
 *
 * 1件の書き方:  '出どころ|条件の名前|重ね数|効果 効果 …'
 *   出どころ … P1〜（固有天賦の順番）、N（通常攻撃）、S（元素スキル）、B（元素爆発）、C1〜C6（命ノ星座）、
 *              PU（任務で解放される固有天賦「魔女からの贈り物」など）
 *     <4 … 命ノ星座第4重を解放すると、別の行に置き換わる（それより前だけ）
 *     U  … 任務で解放される効果を入れるとき（data/upgrades.json で文章が変わる分）
 *     !  … 任務で解放される効果を入れないとき（U の行に置き換わる分）
 *   条件の名前、重ね数、効果 … gear-effects.js と同じ。ただし値は「20%」「100」のようにそのまま書く
 *
 * gear-effects.js に加えて使える書き方:
 *   &s攻撃力アップ … その天賦（n s b）の、名前が合う倍率を天賦レベルごとに使う。&sラベル*2 で2倍、&sラベル#2 は同じ名前の2つ目、&sラベル/2 は「7%/1.31%」の2つ目
 *   {s/名前}対象=値 … 名前（正規表現）が合う攻撃だけに効く。前の s は天賦の種類（n s b）か攻撃の種類（na ca pa sk bu）。省ける
 *     この中で使える対象 … dmg、fatk、+（最後に足す実数）、rate（攻撃の倍率に足す。rate<em=60% は、元素熟知の倍率に60%を足す。「本来の○%」や反応のバフも掛かる）、cr、cd、fx（固定値なども足した後の、ダメージ全体の倍率のアップ）、x（本来の○%。x=50% は1.5倍）、ign（防御力を無視）
 *   from の書き方   … em>200 は200を超えた分、em/100 は100ごと。batk は基礎攻撃力、ematk は元素熟知×攻撃力、healhp はHP上限×与える治療効果
 *   max=400%*batk   … 上限が基礎攻撃力の400%
 *   対象の追加      … fhp fdef（実数）、batk（基礎攻撃力。自分だけ）、conv（変化した元素）、ign（防御力を無視）、defdown（敵の防御力ダウン）、x.○、res.own、res.converted、res.all
 *     月反応と星反応 … base.○（基礎ダメージのアップ）、up.○（向上する）、fac.○（反応そのものの係数のアップ）、+○、+ss.once（風元素の星拡散反応1回に足す実数）、cr.○、cd.○（○は lunar lc lb lcr stellar sc ss）
 *   @team:cryo,-sword … チームのうち、その元素や武器種のキャラだけ（- はそれ以外）。moonsign は月兆キャラだけ、
 *     spread は、その効果を出すキャラが拡散した元素のキャラだけ
 *
 * 説明文の「春の華」のような言葉の意味は、データ（data/notes.json）にある。効果の数値がそちらだけに書かれていることがあるので、必ず読む。
 *
 * キャラ画面の数値に出る常時効果、追加攻撃、回復、元素エネルギー、攻撃速度、天賦レベルのアップは書かない。
 * ============================================================
 */
const { parseLine, toValue } = require('./gear-effects.js');

/* ── 固有天賦と、元素スキル・元素爆発などの強化 ── */
const TALENTS = {
  danica: ['P1|雷の錨の近くにいる敵|1|res.electro=15%@team', 'P1|~輝映・星電導のとき、雷の錨の近くにいる敵|1|res.electro=15%@team res.cryo=30%@team',
    'P2|「護衛の侍女」状態|1|atk=20%', 'B<1|「護衛の侍女」状態|1|fatk<atk=&b攻撃力上昇率@team', 'B<1|「掃討の侍女」状態|1|{s/掃討の意思}x=&bダメージアップ',
    'P3|||base.sc<atk/100=0.7%,max=14%@team'],
  anastasya: ['P1<1|勲功（通常/「栄光」で仲間を封印した後）|0|cd=12%/48%', 'P1<1|勲功（通常/「慈愛」で自身を封印した後）|0|cd=12%/16%@others',
    'P2|||fac.ss=10%@team', 'B|元素爆発の間|1|stellar=&b星反応ダメージアップ@team', 'P3|||base.stellar<atk/100=0.7%,max=14%@team'],
  mitya: ['S<1|爆破で消費した変形ビーコン（1個/2個/3個/4個）|0|{s/コアの爆破}x=100%/200%/300%', 'P1<1|変形ビーコンの獲得（安定状態）|3|em=30@team', 'P2|変形ビーコンを生成した後|4|cr=5%', 'P3|||base.sc<em/1=0.028%,max=14%@team'],
  vodyanitsa: ['S|元素スキルが命中|1|res.hydro=&s耐性ダウン$@team res.cryo=&s耐性ダウン$@team', 'P1|流星の嵐を生成・起爆した後|1|res.anemo=35%@team',
    'P2|メロディ・コーラス（流星の嵐が無い/ある）|0|+hydro<hp40/1000=140/0,max=3500@team +cryo<hp40/1000=140/0,max=3500@team +ss<hp40/1000=0/260,max=6500@team',
    'B|「悠久の歌」効果|1|{b/スキル}+<hp=&b悠久の歌のダメージアップ'],
  vesna: ['P1|粛正|6|{/霊剣}x=10%', 'P2<4|輝映・星拡散のとき、氷・風元素のキャラの数|4:2|atk=6%', 'P2<4|輝映・星拡散のとき、ほかの元素のキャラの数|3:0|em=25',
    'P3|||base.ss<atk/100=0.7%,max=14%@team'],
  odette: ['P1<1|春の華|4|stellar=15%@team', 'P2|||x.stellar<atk>1000/100=1.5%,max=30%', 'B|雪鳥の夢|1|stellar=&b星反応ダメージアップ', 'P3|||base.stellar<atk/100=0.7%,max=14%@team'],
  sandrone: ['P1|改良戦術|10|{b/エネルギー光線.*星}x=10%', 'P2||s|em<atk/100=8,max=160',
    'P3|||base.stellar<atk/100=0.7%,max=14%@team'],
  lohen: ['S<1|消費した闘争心|10*10|{s/魂を穿つ痛み}dmg=4% {b/スキル}dmg=4%', 'P2|仲間が氷元素関連反応を起こした後|1|atk=15%@team', 'PU|闘争心が上限の50%以上|1|na=40% ca=40%'],
  nicole: ['S|虚己の恵み|1|fatk<atk=&s攻撃力上昇率,max=&sアップの上限@team', 'P1|聖祝の導き|1|fatk=300@team'],
  linnea: ['P1|ルミの近くにいる敵|1|res.geo=15%@team', 'P1|月兆・満照のとき、ルミの近くにいる敵|1|res.geo=15%@team', 'P2||s|em<def=5%@team:moonsign',
    'P3|||base.lcr<def/100=0.7%,max=14%@team'],
  varka: ['P1|?炎・水・雷・氷元素の仲間がいる|1|anemo<atk/1000=10%,max=25% conv<atk/1000=10%,max=25%',
    'P1|風か対応する元素のキャラが2人以上（どちらか/両方）|0|{s/疾風怒濤|四風|蒼牙}x=40%/120%', 'P2|蒼牙の誓い|4|na=7.5% ca=7.5% {s/四風}dmg=7.5%'],
  columbina: ['P1|引力の干渉の後|3|cr=5%', 'B|月の領域|1|lunar=&b月反応ダメージアップ@team', 'P3|||base.lunar<hp/1000=0.2%,max=7%@team'],
  zibai: ['P1|太陰降|1|{s/翔ける霊駒の2段目}+<def=60%', 'P2|?岩元素の仲間の数|3|def=15%', 'P2|?水元素の仲間の数|3|em=60', 'P3|||base.lcr<def/100=0.7%,max=14%@team'],
  durin: ['P1!|白焔の龍: 炎元素の反応を起こした後|1|res.pyro=20%@team res.converted=20%@team', 'P1!|黒蝕の龍|1|vaporize=40% melt=40%',
    'P1U|白焔の龍: 炎元素の反応を起こした後|1|res.pyro=35%@team res.converted=35%@team', 'P1U|黒蝕の龍|1|vaporize=70% melt=70%',
    'P2|原象精錬|1|{b/龍}x<atk/100=3%,max=75%'],
  nefer: ['P1<2|偽りの帳|3|{s/幻の戯}fx=8% bu=&bダメージアップ', 'P1<2|偽りの帳が3層|1|em=100', 'P3|||base.lb<em/1=0.0175%,max=14%@team'],
  lauma: ['S|長押しで消費した草露（1滴/2滴/3滴）|0|{s/長押し2段}x=100%/200%', 'S|元素スキルが命中|1|res.dendro=&s元素耐性ダウン$@team res.hydro=&s元素耐性ダウン$@team', 'P1|月兆・初照|1:0|cr.bloom=15%@team cr.hyperbloom=15%@team cr.burgeon=15%@team', 'P1|月兆・満照|1|cr.lb=10%@team cd.lb=20%@team', 'P2|||sk<em/1=0.04%,max=32%',
    'P3|||base.lb<em/1=0.0175%,max=14%@team',
    'B|蒼の讃歌|1|+bloom<em=&b開花、超開花@team +hyperbloom<em=&b開花、超開花@team +burgeon<em=&b開花、超開花@team +lb<em=&b月開花反応ダメージ@team'],
  flins: ['P1|月兆・満照|1|lc=20%', 'P2<4||s|em<atk=8%,max=160', 'P3|||base.lc<atk/100=0.7%,max=14%@team'],
  ineffa: ['P2|元素爆発の後|1|em<atk=6%@team', 'P3|||base.lc<atk/100=0.7%,max=14%@team'],
  skirk: ['B<2|50を超えた「蛇の狡智」|12|{b/斬撃}rate<atk=&b蛇の狡智アップ効果', 'B|凋落効果（吸収した裂け目 0/1/2/3）|0|{s/^\\d段|極悪技・斬}dmg=&b虚境の裂け目',
    'P2|死川渡り|0|{s/^\\d段|極悪技・斬}x=10%/20%/70% {b/斬撃|極悪技・斬}x=5%/15%/60%'],
  escoffier: ['P2|水・氷元素のキャラの数（元素スキル・元素爆発が命中）|0|res.hydro=5%/10%/15%/55%@team res.cryo=5%/10%/15%/55%@team'],
  varesa: ['P1<1|レインボークラッシュ（通常/猛烈パッション）|0|{/[低高]空落下攻撃}+<atk=50%/180%', 'P2|仲間が夜魂バーストを起こした後|2|atk=35%'],
  yumemizukimizuki: ['S|夢浮かみ状態|1|swirl<em/100=&sする拡散反応@team ss<em/100=&sする星拡散反応@team', 'P2|夢浮かみ状態で仲間の攻撃が命中|1|em=100',
    'PU|「廓然夢生」の強化を受けた攻撃|1|{s/継続攻撃}+<em=1000%', 'PU|夢浮かみ状態|1|em<em=10%@team'],
  mavuika: ['B|元素爆発で消費した戦意|20*10|{b/スキル}rate<atk=&b墜陽斬ダメージ*10 {s/双駆輪の通常攻撃}rate<atk=&b双駆輪の通常攻撃ダメージ*10 {s/双駆輪の(連続重撃|重撃終了)}rate<atk=&b双駆輪の重撃ダメージ*10',
    'P2|元素爆発で消費した戦意|20*10|dmg=2%@team', 'P1|仲間が夜魂バーストを起こした後|1|atk=30%'],
  citlali: ['P1<2|凍結・溶解反応の後|1|res.pyro=20%@team res.hydro=20%@team', 'P2|||{s/霜落の嵐}+<em=90% {b/氷晶の嵐}+<em=1200%'],
  chasca: ['P1|炎・水・雷・氷元素の仲間の種類|0|{s/光輝}dmg=15%/35%/65%'],
  xilonen: ['S|サンプル音源がアクティブ|1|res.geo=&s元素耐性ダウン@team res.pyro=&s元素耐性ダウン@others res.hydro=&s元素耐性ダウン@others res.electro=&s元素耐性ダウン@others res.cryo=&s元素耐性ダウン@others',
    'P1|~元素変化した「サンプル音源」が2つ未満|1|na=30% pa=30%', 'P2|仲間が夜魂バーストを起こした後|1|def=20%'],
  kinich: ['P2|狩人の心得|2|{s/廻狩貫鱗砲}+<atk=320%'],
  mualani: ['S|ウェーブチャージ|3|{s/サメサメバイト}+<hp=&sウェーブチャージ', 'S|ビッグウェーブ（ウェーブチャージ3層）|1|{s/サメサメバイト}+<hp=&sビッグウェーブの追加',
    'P2|ウェーブチェイサーの心得|3|{b/スキル}+<hp=15%'],
  emilie: ['P2|燃焼状態の敵|1|dmg<atk/1000=15%,max=36%'],
  sigewinne: ['S|ヒーリングバブルの大きさ|2|{s/ヒーリングバブル}dmg=5%', 'P1|半強制的静養|1|hydro=8%', 'P1<1|静養カウント|1|+sk<hp>30000/1000=80,max=2800@others'],
  clorinde: ['P1<2|雷元素関連反応の後|3|{b/.}+<atk=20%,max=600 {s/駆猟|穿夜}+<atk=20%,max=600', 'P2|命の契約が100%以上で増減した後|2|cr=10%'],
  arlecchino: ['N|命の契約（%）|20:13*10|+na<atk=&n赤死の宴ダメージアップ率*0.1', 'P3|||pyro=40%'],
  chiori: ['P2|仲間が岩元素創造物を作った後|1|geo=20%'],
  xianyun: ['P1|風翎|0|cr.pa=4%/6%/8%/10%@team', 'P2<2|「竹星」の補助仙力|1|{/[低高]空落下攻撃}+<atk=200%,max=9000@team'],
  navia: ['S|「ロースラ晶弾」が11発すべて命中|1|{s/ロースラ晶弾}x=100%', 'S|3個を超えて消費した「裂晶の欠片」|3|{s/ロースラ晶弾}dmg=15%', 'P1|元素スキルの後|1|na=40% ca=40% pa=40%',
    'P2|?炎・雷・氷・水元素の仲間の数|2|atk=20%'],
  furina: ['S|HPが50%を超えているチームのキャラの人数|4|{s/ジェントルマン|シュヴァルマラン|クラバレッタ}x=10%', 'B<1|テンション|3*100|dmg=&bテンションのダメージアップ*100@team', 'P2|||{s/ジェントルマン|シュヴァルマラン|クラバレッタ}dmg<hp/1000=0.7%,max=28%'],
  wriothesley: ['P1<1|||{n/誅罰}dmg=50%', 'P2|抵罪の赦免|5|atk=6%', 'PU|輝映・星電導|1|sc=30%'],
  neuvillette: ['P1|遺龍の栄光|0|{n/衡平}x=10%/25%/60%', 'P2|?HPが上限の80%以上|1|hydro=30%'],
  lyney: ['S|プロップ残数|5|{s/スキル}rate<atk=&sスキルダメージアップ', 'P1|プロップアローでHPを消費した|1|{n/クラッカーバレット}rate<atk=80%', 'P2|炎元素の影響を受けている敵|1|dmg=60%', 'P2|~リネ以外の炎元素のキャラの数|2|dmg=20%'],
  baizhu: ['P1|?フィールド上のキャラのHPが50%以上|1|dendro=25%',
    'P2|木運の歳|1|burning<hp/1000=2%,max=100%@team bloom<hp/1000=2%,max=100%@team hyperbloom<hp/1000=2%,max=100%@team burgeon<hp/1000=2%,max=100%@team aggravate<hp/1000=0.8%,max=40%@team spread<hp/1000=0.8%,max=40%@team lb<hp/1000=0.7%,max=35%@team'],
  dehya: [],
  alhaitham: ['P2|||{s/光幕}dmg<em/1=0.1%,max=100% {b/.}dmg<em/1=0.1%,max=100%'],
  wanderer: ['P1|~元素スキルが炎元素に触れた|1|atk=30%', 'P1|~元素スキルが氷元素に触れた|1|cr=20%'],
  nahida: ['B|~炎元素の仲間が1人（摩耶の宮殿）|1|{s/滅浄三業}dmg=&b炎：ダメージアップ#1', 'B|~炎元素の仲間が2人以上（摩耶の宮殿）|1|{s/滅浄三業}dmg=&b炎：ダメージアップ#2',
    'P1|摩耶の宮殿の中（ナヒーダの元素熟知がチームで最も高い）|1|em<em=25%,max=250@team', 'P2|||{s/滅浄三業}dmg<em>200/1=0.1%,max=80% {s/滅浄三業}cr<em>200/1=0.03%,max=24%'],
  nilou: ['P1|金盃の豊穣|1|em=100@team', 'P2|金盃の豊穣|1|bloom<hp>30000/1000=9%,max=400%@team'],
  cyno: ['B|啓途誓使状態|1|em=100', 'P1|||{s/裁定}dmg=35%', 'P2|||{b/^\\d段}+<em=150%'],
  tighnari: ['P1|花筐の矢の後|1|em=50', 'P2|||ca<em/1=0.06%,max=60% bu<em/1=0.06%,max=60%'],
  yelan: ['P1|?チームの元素タイプの種類|0|hp=6%/12%/18%/30%', 'P2|玲瓏一擲の経過時間（直後/5秒/10秒/14秒以上）|0|dmg=1%/18.5%/36%/50%@team'],
  kamisatoayato: ['S<2|浪閃|4|{s/瞬水剣}+<hp=&s浪閃ダメージアップ', 'B|元素爆発のエリア内|1|na=&b通常攻撃ダメージアップ@team'],
  yaemiko: ['P2|||{s/殺生櫻}dmg<em/1=0.15%', 'PU|超電導・星電導反応の後|1|{s/殺生櫻}+<atk=80%'],
  shenhe: ['S|氷翎|1|+cryo<atk=&sダメージアップ@team', 'B|元素爆発の領域内|1|res.cryo=&b耐性ダウン@team res.phys=&b耐性ダウン@team', 'P1|元素爆発の領域内|1|cryo=15%@team',
    'P2|元素スキル（一回押し）の後|1|sk=15%@team bu=15%@team', 'P2|元素スキル（長押し）の後|1|na=15%@team ca=15%@team pa=15%@team'],
  aratakiitto: ['B|「憤怒の鬼王」状態|1|fatk<def=&b攻撃力アップ', 'P2|||{n/荒瀧逆袈裟}+<def=35%'],
  raiden: ['S|雷罰悪曜の眼|1|bu=&s元素爆発ダメージアップ*90 bu<cost/1=&s元素爆発ダメージアップ@others',
    'B|消費した願力|6*10|{b/夢想の一太刀}rate<atk=&b願力アップ効果/1*10 {b/^(\\d段|重撃|落下|[低高]空)}rate<atk=&b願力アップ効果/2*10', 'P2||s|electro<er>100%=40%'],
  sangonomiyakokomi: ['B|儀来羽衣|1|+na<hp=&b通常攻撃ダメージアップ +ca<hp=&b重撃ダメージアップ {s/波紋}+<hp=&b化海月ダメージアップ', 'P2|儀来羽衣|1|+na<healhp=15% +ca<healhp=15%'],
  aloy: ['S|~コイル（アイスラッシュ状態ではない）|0|na=&sコイル通常攻撃', 'S|アイスラッシュ状態|1|na=&sアイスラッシュ通常攻撃', 'P1|コイルを獲得した後|1|atk=16% atk=8%@others', 'P2|アイスラッシュ状態の秒数|10|cryo=3.5%'],
  kamisatoayaka: ['P1|元素スキルの後|1|na=30% ca=30%', 'P2|霰歩の氷が命中|1|cryo=18%'],
  yoimiya: ['P1|袖火百景図|10|pyro=2%', 'P2|元素爆発の後|1|atk=20%@others'],
  kazuha: ['P2|拡散・星拡散反応の後|1|conv<em/1=0.04%@team'],
  eula: ['B|光臨の剣に溜めたエネルギー|30:13|{b/光臨の剣基礎}rate<atk=&bエネルギー1重', 'S|冷酷な心を消費した後|1|res.phys=&s物理耐性ダウン@team res.cryo=&s氷元素耐性ダウン@team'],
  xiao: ['B|靖妖儺舞状態|1|na=&b通常攻撃/重撃 ca=&b通常攻撃/重撃 pa=&b通常攻撃/重撃', 'P1|靖妖儺舞状態の長さ（3秒ごと）|5|dmg=5%', 'P2|元素スキルを続けて使った数|3|sk=15%'],
  hutao: ['S|冥蝶の舞状態|1|fatk<hp=&s攻撃力アップ,max=400%*batk', 'P1|冥蝶の舞状態が終わった後|1|cr=12%@others', 'P2|HPが50%以下|1|pyro=33%'],
  ganyu: ['P1|霜華の矢を放った後|1|{n/霜華}cr=20%', 'P2|元素爆発のエリア内|1|cryo=20%@team'],
  albedo: ['P1|~HP50%未満の敵|1|{s/刹那の花}dmg=25%', 'P1U|銀華がある|1|{s/刹那の花}+<def=240%', 'P2|元素爆発の後|1|em=125@team',
    'PU|陽華を作った後|1|dmg<def/1000=4%,max=12%@team', 'PU|銀華を作った後（魔導キャラクター）|1|dmg<def/1000=10%,max=30%'],
  zhongli: ['S|玉璋シールド|1|res.all=20%@team', 'P2|||+na<hp=1.39% +ca<hp=1.39% +pa<hp=1.39% {s/.}+<hp=1.9% {b/.}+<hp=33%'],
  tartaglia: [], jean: [],
  traveleranemo: [],
  travelercryo: ['B|消費した寒光|8|{b/^投げ槍}rate<atk=&b^寒光ダメージアップ {b/^星電導}rate<atk=&b^星電導寒光 {b/^星拡散}rate<atk=&b^星拡散寒光', 'P1|~輝映・星電導（元素付与も選ぶ）|1|+na<atk=80% +ca<atk=80% +pa<atk=80%',
    'P2||s|em<atk=8%,max=160', 'P3|||base.stellar<atk/100=0.35%,max=7%@team'],
  travelerdendro: ['P1|蓮光遍照|10|em=6@team', 'P2|||sk<em/1=0.15% bu<em/1=0.1%'],
  travelerelectro: ['S|豊穰の勾玉|1|er=20%@team', 'P2|豊穰の勾玉|1|er<er=10%@team'],
  travelergeo: [],
  travelerhydro: ['S|充満（HPが50%を超えている）|1|{s/露雫}+<hp=&s充満のダメージアップ', 'P2|~充満で消費したHPが最大|1|{s/飛散する激流}+=5000',
    'PU|~重撃・水獄でHPを消費（HPが50%以上）|1|{n/水獄}+<atk=100%'],
  travelerpyro: [],
  diluc: ['P2|元素爆発の後|1|pyro=20%'],
  venti: ['PU|暴風の目がある（拡散・星拡散反応の後）|1|dmg=50%@team', 'PU|||{b/.}x=35%'],
  klee: ['P1|||{n/爆裂花火}dmg=50%', 'PU|「ドッカン勲章」の枚数|0|{n/爆裂花火}x=15%/30%/50%'],
  qiqi: ['PU|~輝映・星電導（寒病鬼差の間）|1|superconduct=50%@team sc=50%@team', 'PU|~輝映・星拡散（寒病鬼差の間）|1|ss=50%@team'],
  mona: ['B|星異状態の敵|1|dmg=&bダメージアップ@team', 'P2||s|hydro<er=20%', 'PU|水星天の輝き|3|vaporize=5%@others'],
  keqing: ['P2|元素爆発の後|1|cr=15% er=15%'],
  valeriy: ['N|進撃指令|1|+electro<atk=&n雷元素ダメージ増加@team +sc<atk=&n星電導反応ダメージアップ@team', 'P2|進撃指令（衝撃エネルギーを100消費）|1|+electro<atk=30%@team +sc<atk=90%@team'],
  alyosha: ['S<6|狩人の照準|1|atk=&s狩人の照準の攻撃力@team', 'P2|||sk<er=35%,max=70% bu<er=35%,max=70%', 'P3|狩人の照準|1|sc=20%@team'],
  prune: ['P2|鈴の鼓舞|1|dmg<atk>2000/1=0.025%,max=50%@others', 'PU|鈴の鼓舞を受けた魔導キャラクターが元素反応を起こした後|1|atk=60%'],
  illuga: ['B|夜鳴鶯の歌|1|+geo<em=&b岩元素ダメージアップ@team +lcr<em=&b月結晶反応ダメージアップ@team',
    'P1<6|ライトキーパーの誓い|1|cr.geo=5%@others cd.geo=10%@others', 'P1<6|ライトキーパーの誓い（月兆・満照）|1|em=50@others',
    'P2|水・岩元素の仲間の数（夜鳴鶯の歌）|0|+geo<em=7%/14%/24%@team +lcr<em=48%/96%/160%@team'],
  jahoda: ['P1|~炎元素の仲間が最も多い|1|{b/家庭用}x=30%', 'P2|HPが70%を超えているキャラを治療した後|1|em=100@team'],
  aino: ['P2|||{b/.}+<em=50%'],
  dahlia: [],
  ifa: ['P1<2|救命の理念|15:8*10|swirl=15%@team electrocharged=15%@team lc=2%@team ss=2.4%@team', 'P2|仲間が夜魂バーストを起こした後|1|em=80'],
  iansan: ['B|運動量メーター（夜魂値42以上）|1|fatk<atk=&b夜魂値が高い時,max=&b最大攻撃力アップ@team', 'P1|プロパーフォーム|1|atk=20%'],
  lanyan: ['P2|||{s/.}+<em=309% {b/.}+<em=774%'],
  ororon: [],
  kachina: ['P1|仲間が夜魂バーストを起こした後|1|geo=20%', 'P2|||{s/.}+<def=20%'],
  sethos: ['P2|熱砂の眩影|1|{n/貫影の矢}+<em=700%'],
  gaming: ['P2|HPが50%以上|1|{s/踏雲献瑞}dmg=20%'],
  chevreuse: ['P1|協同戦術で過負荷反応を起こした後|1|res.pyro=40%@team res.electro=40%@team', 'P2|「マグナムブレット」の後|1|atk<hp/1000=1%,max=40%@team:pyro,electro'],
  charlotte: ['P2|?フォンテーヌ以外の出身の仲間の数|0|cryo=5%/10%/15%'],
  lynette: ['P1|元素爆発の後（元素タイプ1/2/3/4種類）|0|atk=8%/12%/16%/20%@team', 'P2|ビックラキャット·ボックスが元素変化した後|1|bu=15%'],
  freminet: ['B|潜猟モード|1|{s/霜寒}x=100%', 'P2|氷砕き反応の後|1|{s/高圧粉砕}dmg=40%'],
  kirara: ['P2|||sk<hp/1000=0.4% bu<hp/1000=0.3%'],
  kaveh: ['B|元素爆発の間|1|bloom=&b草原核が迸る時@team lb=&b草原核が迸る時@team', 'P2|元素爆発の間に攻撃が命中|4|em=25'],
  mika: ['P1<6|偵察効果|4|phys=10%@team'],
  yaoyao: [],
  faruzan: ['B|祈風の恵み|1|anemo=&b風元素ダメージアップ@team', 'B|元素爆発が命中|1|res.anemo=30%@team', 'P2|祈風の恵み|1|+anemo<batk=32%@team'],
  layla: ['P2|||{s/飛星}+<hp=1.5%'],
  candace: ['B|元素爆発の間（元素ダメージの通常攻撃）|1|na=20%@team', 'P2|元素爆発の間（元素ダメージの通常攻撃）|1|na<hp/1000=0.5%@team'],
  collei: [], dori: [],
  shikanoinheizou: ['S|変格|4|{s/スキル}rate<atk=&s変格によるダメージアップ', 'S|正論（変格4層）|1|{s/スキル}rate<atk=&s正論によるダメージアップ', 'P2|元素スキルが命中した後|1|em=80@others'],
  kukishinobu: ['P2|||{s/.}+<em=25%'],
  yunjin: ['B|飛雲旗陣|1|+na<def=&bダメージアップ@team', 'P2|チームの元素タイプの種類（飛雲旗陣）|0|+na<def=2.5%/5%/7.5%/11.5%@team'],
  gorou: ['S|大将威儀|1|fdef=&s防御力アップ@team', 'S|岩元素のキャラが3人以上（大将威儀）|1|geo=15%@team', 'P1|元素爆発の後|1|def=25%@team', 'P2|||{s/スキル}+<def=156% {b/.}+<def=15.6%'],
  thoma: ['P2|||{b/熾炎崩滅}+<hp=2.2%'],
  kujousara: ['S|天狗呪雷の攻撃力アップ状態|1|fatk<batk=&s攻撃力上昇率@team'],
  sayu: [],
  yanfei: ['B|元素爆発の後|1|ca=&b重撃ダメージアップ', 'P1<6|消費した丹火の印|3|pyro=5%'],
  rosaria: ['P1|元素スキルで敵の背後から攻撃|1|cr=12%', 'P2|元素爆発の後|1|cr<cr=15%,max=15%@others'],
  diona: [],
  xinyan: ['P2|シールドがある|1|phys=15%@team'],
  lisa: ['P2|元素爆発が命中|1|defdown=15%@team'],
  barbara: [], kaeya: [],
  razor: ['PU|||{n/狼の魂}+<atk=70%'],
  amber: ['P1|||{b/矢の雨}cr=10%', 'P2|~狙い撃ちが弱点に命中した後|1|atk=15%'],
  xiangling: ['P2|~唐辛子を拾った後|1|atk=10%@team'],
  beidou: ['S|攻撃を受けた回数|2|{s/基礎}rate<atk=&s被撃時ダメージアップ', 'P2|最大ダメージアップの浪追いの後|1|na=15% ca=15%'],
  xingqiu: [],
  ningguang: ['P2|璇璣屏を突き抜けた後|1|geo=12%@team'],
  fischl: ['PU<6|過負荷反応の後（オズがいる）|1|atk=22.5%@team', 'PU<6|感電・月感電反応の後（オズがいる）|1|em=90@team'],
  bennett: ['B|素晴らしい旅のエリア内|1|fatk<batk=&b攻撃力上昇率@team'],
  noelle: ['B|大掃除|1|fatk<def=&b攻撃力アップ'],
  chongyun: ['P2|霊刃·重華積霜が消えた時の霊刃が命中|1|res.cryo=10%@team'],
  sucrose: ['P1|拡散・星拡散反応の後（拡散した元素のキャラ）|1|em=50@others:spread', 'P2|元素スキル・元素爆発が命中した後|1|em<em=20%@others', 'PU|小型風霊の後|1|dmg=5.71428%@team', 'PU|大型風霊の後（魔導キャラクター）|1|dmg=7.14285%@team'],
};

/* ── 命ノ星座 ── */
const CONSTELLATIONS = {
  danica: ['C1|「護衛の侍女」状態|1|fatk<atk=&b攻撃力上昇率*2@team', 'C1|「掃討の侍女」状態|1|{s/掃討の意思}x=&bダメージアップ*2.2',
    'C2|祝歌（通常/「掃討の侍女」）|0|+sc<atk=80%/500%', 'C2|祝歌|1|+sc<atk=80%@others',
    'C6|雷の錨が存在|1|up.sc=15%@team', 'C6|「護衛の侍女」状態|1|sc<atk/1000=10%,max=40%@team',
    'C6|「掃討の侍女」状態|1|{s/掃討の意思}cr<atk/500=2.5%,max=10% {s/掃討の意思}cd<atk/500=25%,max=100%'],
  anastasya: ['C1<4|勲功（通常/「栄光」で仲間を封印した後）|0|cd=12%/48% atk=15%/60%', 'C1<4|勲功（通常/「慈愛」で自身を封印した後）|0|cd=12%/24%@others atk=15%/30%@others:cryo em=60/120@others:-cryo',
    'C4|勲功（通常/「栄光」で仲間を封印した後）|0|cd=15.6%/62.4% atk=19.5%/78%', 'C4|勲功（通常/「慈愛」で自身を封印した後）|0|cd=15.6%/31.2%@others atk=19.5%/39%@others:cryo em=78/156@others:-cryo',
    'C2|「慈愛」|1|cd.stellar=50%@team', 'C2|「栄光」|1|{na}x=30% {s/^\\d段}x=30% {b/明けゆく極夜|殲滅}x=30%', 'C2|元素スキルの後|1|up.stellar=5%@team',
    'C6|「慈愛」（元素スキルの後）|1|up.stellar=10%@team', 'C6|「栄光」（元素スキルの後）|1|up.stellar=20%'],
  mitya: ['C1|爆破で消費した変形ビーコン（1個/2個/3個/4個/5個）|0|{s/コアの爆破}x=100%/200%/300%/400%', 'C1|変形ビーコンの獲得（安定状態）|5|em=30@team', 'C1|検知コアが存在|1|cd=40%@team', 'C2|検知コアが存在|1|res.cryo=20%@team res.electro=20%@team',
    'C2|検知コア（安定状態/オーバーロード）|0|em=123/234@team', 'C6|検知コアが安定状態|1|{s/安定状態コア}x=15%', 'C6|||up.sc=20%@team'],
  vodyanitsa: ['C1|「悠久の歌」で治療した後|1|fatk<hp=0.8%@team',
    'C2|黒と白のデュエット（流星の嵐が無い/ある）|0|cd.hydro=50%/0%@team cd.cryo=50%/0%@team cd.ss=0%/60%@team', 'C4|「悠久の歌」で治療した後|3|hp=20%', 'C6|「悠久の歌」効果|1|up.ss=25%@team hydro=60%@team cryo=60%@team'],
  vesna: ['C1|風巡りの臨戦モード|1|ss=20%', 'C2|「粛正」が最大|1|atk=40%', 'C4|輝映・星拡散のとき、氷・風元素のキャラの数|4:2|atk=18%',
    'C4|輝映・星拡散のとき、ほかの元素のキャラの数|3:0|em=75', 'C6|||up.ss=20%'],
  odette: ['C1|春の華|6|stellar=15%@team', 'C2|春の華|6|atk=7%@team', 'C2|~輝映・星電導のとき、独舞者のシルエットの近くにいる敵|1|res.cryo=20%@team res.electro=20%@team',
    'C2|~輝映・星拡散のとき、独舞者のシルエットの近くにいる敵|1|res.cryo=20%@team res.anemo=20%@team', 'C4|雪鳥の夢|1|stellar=&b星反応ダメージアップ*0.5@others',
    'C6|春の華がある|1|up.stellar=25%@team up.stellar=20%'],
  sandrone: ['C1|演算モード中|1|stellar=30%@team', 'C2|冷却ビームを発射した回数|0|{n/冷却ビーム.*星}cd=60%/80%/100%', 'C6|||up.stellar=20%'],
  lohen: ['C1|消費した闘争心|30*10|{s/魂を穿つ痛み}dmg=4% {b/スキル}dmg=4%', 'C2|「破邪の刃」|1|em=200@others', 'C6|奇策状態|1|{s/魂を穿つ痛み}cd=175% {b/スキル}cd=175%'],
  nicole: ['C2|虚己の恵み|1|fatk=300@team', 'C2|聖祝の導き|1|res.own=25%@team', 'C4|導きの加護|1|+all<atk=70%@team', 'C6|聖祝の導き|1|ign=40%@team'],
  linnea: ['C1<6|文献調査|1|+lcr<def=75%@team {s/100万トン}+<def=750%', 'C6|文献調査|1|+lcr<def=112.5%@team {s/100万トン}+<def=1125%',
    'C2|月籠の共鳴の後|1|cd=40%@team:hydro,geo {s/100万トン}cd=150%', 'C4|月籠の共鳴の後（フィールド外/フィールド上）|0|def=25%/50%', 'C4|月籠の共鳴の後|1|def=25%@others',
    'C6|月兆・満照|1|up.lcr=25%@team'],
  varka: ['C4|拡散の後|1|anemo=20%@team conv=20%@team', 'C6|蒼牙の誓い|4|cd=20%'],
  columbina: ['C1|||up.lunar=1.5%@team', 'C2|明照|1|hp=40%', 'C2|明照（月感電/月開花/月結晶）|0|fatk<hp=1%/0/0@team em<hp=0/0.35%/0@team fdef<hp=0/0/1%@team',
    'C2|||up.lunar=7%@team', 'C4|引力の干渉|1|{s/引力の干渉・月(感電|結晶)}+<hp=12.5% {s/引力の干渉・月開花}+<hp=2.5%', 'C4|||up.lunar=1.5%@team',
    'C6|月反応の後|1|cd.hydro=80%@team cd.lunar=80%@team', 'C6|||up.lunar=7%@team'],
  zibai: ['C1|||{s/初回}dmg=220%', 'C2|「隙を過ぐる月」状態|1|lcr=30%@team', 'C2|月兆・満照（太陰降）|1|{s/翔ける霊駒の2段目}+<def=550%',
    'C6|消費した「隙に浮かぶ光」が70を超えた分|30|up.lcr=1.6%'],
  durin: ['C1|輪廻啓発（漆黒の法則）|1|+bu<atk=150%', 'C1|輪廻啓発（純白の法則）|1|+all<atk=60%@others', 'C2|炎元素の反応を起こした後|1|pyro=50%@team conv=50%@team',
    'C4|||bu=40%', 'C6|||ign.bu=30% {b/漆黒|黒蝕}ign=40%', 'C6|純白の法則・白焔の龍が命中|1|defdown=30%@team'],
  nefer: ['C1|||{s/「虚ろな影」|第6重}rate<em=60%', 'C2|偽りの帳|5|{s/幻の戯}fx=8% bu=&bダメージアップ', 'C2|偽りの帳が5層|1|em=200', 'C4|「影の舞」状態|1|res.dendro=20%@team',
    'C6|月兆・満照|1|up.lb=15%'],
  lauma: ['C2|蒼の讃歌|1|+bloom<em=500%@team +hyperbloom<em=500%@team +burgeon<em=500%@team +lb<em=400%@team', 'C2|月兆・満照|1|lb=40%@team', 'C6|月兆・満照|1|up.lb=25%@team'],
  flins: ['C2|雷元素攻撃が命中した後（月兆・満照）|1|res.electro=25%@team', 'C4||s|em<atk=10%,max=220', 'C6|||up.lc=35%', 'C6|月兆・満照|1|up.lc=10%@team'],
  ineffa: ['C1|キャリア再結合|1|lc<atk/100=2.5%,max=50%@team'],
  skirk: ['C2|50を超えた「蛇の狡智」|22|{b/斬撃}rate<atk=&b蛇の狡智アップ効果', 'C2|極悪技・尽の後|1|atk=70%', 'C4|死川渡り|0|atk=10%/20%/40%'],
  escoffier: ['C1|4人とも水・氷元素（元素スキル・元素爆発の後）|1|cd.cryo=60%@team', 'C2|冷製料理|1|+cryo<atk=240%@others'],
  varesa: ['C1|レインボークラッシュ|1|{/[低高]空落下攻撃}+<atk=180%', 'C4|勇往邁進|1|{/[低高]空落下攻撃}+<atk=500%,max=20000', 'C4|||{b/猛烈パッション状態の飛び蹴り|マキシマムドライブ}dmg=100%',
    'C6|||cr.pa=10% cd.pa=100% {b/飛び蹴り}cr=10% {b/飛び蹴り}cd=100%'],
  yumemizukimizuki: ['C1|二十三夜待ち|1|+swirl<em=1100%@team +ss.once<em=550%@team', 'C2|夢浮かみ状態|1|pyro<em/1=0.04%@others hydro<em/1=0.04%@others cryo<em/1=0.04%@others electro<em/1=0.04%@others',
    'C2U|夢浮かみ状態|1|res.pyro=20%@team res.hydro=20%@team res.cryo=20%@team res.electro=20%@team res.anemo=20%@team', 'C6|夢浮かみ状態|1|cr.swirl=30%@team cr.ss=10%@team cd.ss=20%@team',
    'C6U|||cr<em>500/1=0.04%,max=20% cd<em>500/1=0.16%,max=80%'],
  mavuika: ['C1|戦意を獲得した後|1|atk=40%', 'C2|夜魂の加護状態|1|batk=200', 'C2<6|焚曜の輪|1|defdown=20%@team', 'C6|焚曜の輪（灼影を含む）|1|defdown=20%@team',
    'C2|||{s/双駆輪の通常攻撃}rate<atk=60% {s/双駆輪の(連続重撃|重撃終了)}rate<atk=90% {b/スキル}rate<atk=120%', 'C4|元素爆発の後|1|dmg=10%@team'],
  citlali: ['C1|星の刃|1|+all<em=200%@others', 'C2|白曜シールド・イツパパがついている|1|em=250@others', 'C2|凍結・溶解反応の後|1|res.pyro=40%@team res.hydro=40%@team',
    'C6|秘律カウント|8*5|pyro=7.5%@team hydro=7.5%@team dmg=12.5%'],
  chasca: ['C6|猛襲|1|{s/シャドウチェイサー弾}cd=120%'],
  xilonen: ['C2|サンプル音源がアクティブ|1|dmg=50%@team:geo atk=45%@team:pyro hp=45%@team:hydro cd=60%@team:cryo', 'C4|栄華の恵み|1|+na<def=65%@team +ca<def=65%@team +pa<def=65%@team',
    'C6|永夜の祝福|1|+na<def=300% +pa<def=300%'],
  kinich: ['C1|||{s/廻狩貫鱗砲}cd=100%', 'C2|元素スキルが命中|1|res.dendro=30%@team', 'C2|||{s/初回}dmg=100%', 'C4|||bu=70%'],
  mualani: ['C1<6|最初のビッグウェーブ|1|{s/サメサメバイト}+<hp=66%', 'C6|ビッグウェーブ（ウェーブチャージ3層）|1|{s/サメサメバイト}+<hp=66%', 'C4|||{b/スキル}dmg=75%'],
  emilie: ['C1|||{s/.}dmg=20%', 'C2|攻撃が命中|1|res.dendro=30%@team', 'C6|留まる香り|1|+na<atk=300% +ca<atk=300%'],
  sigewinne: ['C1|静養カウント|1|+sk<hp>30000/1000=100,max=3500@others', 'C2|元素スキル・元素爆発が命中|1|res.hydro=35%@team', 'C6|治療の後|1|{b/スキル}cr<hp/1000=0.4%,max=20% {b/スキル}cd<hp/1000=2.2%,max=110%'],
  clorinde: ['C2|雷元素関連反応の後|3|{b/.}+<atk=30%,max=900 {s/駆猟|穿夜}+<atk=30%,max=900', 'C4|元素爆発を使うときの命の契約（%）|10*10|{b/スキル}dmg=20%', 'C6|元素スキルの後|1|cr=10% cd=70%'],
  arlecchino: ['C1|命の契約（%）|20:13*10|+na<atk=10%', 'C6|命の契約（%）|20:13*10|{b/スキル}+<atk=70%', 'C6|元素スキルの後|1|cr.na=10% cr.bu=10% cd.na=70% cd.bu=70%'],
  chiori: ['C6|||+na<def=235%'],
  xianyun: ['C2|天梯昇りの後|1|atk=20%', 'C2|「竹星」の補助仙力|1|{/[低高]空落下攻撃}+<atk=400%,max=18000@team', 'C6|||{s/1回}cd=15% {s/2回}cd=35% {s/3回}cd=70%'],
  navia: ['C2|消費した「裂晶の欠片」|3|{s/ロースラ晶弾}cr=12%', 'C4|元素爆発が命中|1|res.geo=20%@team', 'C6|3個を超えて消費した「裂晶の欠片」|3|{s/ロースラ晶弾}cd=45%'],
  furina: ['C1|テンション|4*100|dmg=&bテンションのダメージアップ*100@team', 'C2|上限を超えた「テンション」|4*100|hp=35%',
    'C6|万民のまなざし（ウーシア/プネウマ）|0|+na<hp=18%/43% +ca<hp=18%/43% +pa<hp=18%/43%'],
  wriothesley: ['C1|||{n/誅罰}dmg=200%', 'C1U|~5段目が命中した後の天輝・ヴォールティングアッパー|1|{n/天輝}dmg=50%', 'C1U|~天輝・ヴォールティングアッパーが命中した後の5段目|1|{n/5段.*（星電導）}dmg=50%', 'C2|抵罪の赦免|5|{b/スキル}dmg=40%', 'C2U|「抵罪の赦免」が5層で、輝映・星電導ではない|1|{na}x=25% {ca}x=30%', 'C6|||{n/誅罰}cr=10% {n/誅罰}cd=80%', 'C6U|~輝映・星電導（強化リペルブロー）|1|{n/強化}cr=10% {n/強化}cd=80%', 'C6U|||{n/天輝}cr=10% {n/天輝}cd=80%'],
  neuvillette: ['C2|遺龍の栄光|3|{n/衡平}cd=14%'],
  lyney: ['C2|一意専心|3|cd=20%', 'C4|重撃が命中した後|1|res.pyro=20%@team'],
  baizhu: ['C4|元素爆発の後|1|em=80@team', 'C6|||{b/霊気脈}+<hp=8%'],
  dehya: ['C1|||{s/.}+<hp=3.6% {b/.}+<hp=6%', 'C2|~領域内で攻撃を受けた後|1|{s/領域}dmg=50%', 'C6|||{b/.}cr=10%', 'C6|熾鬣拳で会心が出た回数|4|{b/.}cd=15%'],
  alhaitham: ['C2|琢光鏡を生成した後|4|em=50', 'C4|元素爆発で消費した琢光鏡|3|em=30@others', 'C4<6|元素爆発で生成した琢光鏡|3|dendro=10%', 'C6|元素爆発で生成した琢光鏡|3|dendro=10%', 'C6|琢光鏡が上限のとき|1|cr=10% cd=70%'],
  wanderer: ['C2|減った空居力|5*10|{b/スキル}dmg=40%'],
  nahida: ['C2|蘊種印状態の敵（激化反応の後）|1|defdown=30%@team', 'C2|蘊種印状態の敵|1|cr.burning=20%@team cr.bloom=20%@team cr.hyperbloom=20%@team cr.burgeon=20%@team cr.lb=10%@team cd.lb=20%@team', 'C4|近くの蘊種印状態の敵の数|0|em=100/120/140/160'],
  nilou: ['C1|||{s/水月}dmg=65%', 'C2|金盃の豊穣|1|res.hydro=35%@team res.dendro=35%@team', 'C4|3段目のステップが命中した後|1|{b/.}dmg=50%', 'C6||s|cr<hp/1000=0.6%,max=30% cd<hp/1000=1.2%,max=60%'],
  cyno: ['C1U|日出昇天|1|em=200@team', 'C2|通常攻撃が命中|5|electro=10%', 'C2U|日出昇天の間に攻撃が命中|5|sc=16%@team'],
  tighnari: ['C1|||cr.ca=15%', 'C2|識蘊の領域に敵がいる|1|dendro=20%', 'C4|元素爆発の後（反応なし/反応あり）|0|em=60/120@team'],
  yelan: ['C4|「命の糸」でマークした敵の数|4|hp=10%@team'],
  kamisatoayato: ['C1|~HP50%以下の敵|1|{s/瞬水剣}dmg=40%', 'C2|浪閃|5|{s/瞬水剣}+<hp=&s浪閃ダメージアップ', 'C2|浪閃が3層以上|1|hp=50%'],
  yaemiko: ['C1U|超電導・星電導反応の後|1|electro=50%@team sc=50%@team', 'C2U|殺生櫻の階位|0|em=60/90/120/200@team', 'C4|殺生櫻の落雷が命中した後|1|electro=20%@team', 'C4U|||bu=100%', 'C6|||{s/殺生櫻}ign=60%', 'C6U|||cd.sc=200%'],
  shenhe: ['C2|元素爆発の領域内|1|cd.cryo=15%@team', 'C4|霜霄訣|10*5|{s/.}dmg=25%'],
  aratakiitto: ['C4|元素爆発が終わった後|1|def=20%@team atk=20%@team', 'C6|||cd.ca=70%'],
  raiden: ['C2|||{b/.}ign=60%', 'C2|~夢想の一心状態の間の元素スキル|1|{s/.}ign=60%', 'C4|元素爆発が終わった後|1|atk=30%@others'],
  sangonomiyakokomi: ['C6|儀来羽衣で治療した後|1|hydro=40%'],
  aloy: [],
  kamisatoayaka: ['C4|元素爆発が命中|1|defdown=30%@team', 'C6|||{n/薄氷の舞}dmg=298%'],
  yoimiya: ['C1|~琉金の炎の影響を受けた敵を倒した後|1|atk=20%', 'C2|会心が出た後|1|pyro=25%'],
  kazuha: ['C2|流風秋野|1|em=200@team', 'C6|元素スキル・元素爆発の後|1|na<em/1=0.2% ca<em/1=0.2% pa<em/1=0.2%'],
  eula: ['C1|冷酷な心を消費した後|1|phys=30%', 'C4|~HP50%未満の敵|1|{b/光臨の剣|エネルギー}dmg=25%'],
  xiao: ['C4|~HPが50%未満|1|def=100%'],
  hutao: ['C2|||{s/血梅香}+<hp=10%', 'C4|血梅香の敵を倒した後|1|cr=12%@others', 'C6|~HPが25%以下|1|cr=100%'],
  ganyu: ['C1|二段チャージ重撃が命中|1|res.cryo=15%@team', 'C4|元素爆発のエリアにいる敵|5|dmg=5%@team'],
  albedo: ['C1U|元素スキルの後|1|def=50%', 'C4U|銀華の近くで跳んだ後|1|{/[低高]空落下攻撃}dmg=30%@team', 'C6U|銀華を破壊した後|1|{b/生滅の花}+<def=250%', 'C2|生滅カウント（元素爆発）|4|{b/^(爆発|生滅の花)}+<def=30%', 'C4|陽華のエリア内|1|pa=30%@team', 'C6|結晶のシールド状態か、月籠が存在|1|dmg=17%@team'],
  zhongli: [], tartaglia: [],
  jean: ['C1|~風圧剣を1秒以上長押し|1|{s/スキル}dmg=40%', 'C4|元素爆発のエリア内|1|res.anemo=40%@team'],
  traveleranemo: ['C6|元素爆発が命中|1|res.anemo=20%@team res.converted=20%@team'],
  travelercryo: ['C2|氷晶が命中した後（通常/星反応）|0|em=60/120@team', 'C6|消費した寒光|8|stellar=5%@others'],
  travelerdendro: ['C6|蓮光遍照（通常/蓮光幻変）|0|dendro=12%/12%@team conv=0%/12%@team'],
  travelerelectro: ['C2|威光の落雷が命中|1|res.electro=15%@team'],
  travelergeo: ['C1|岩の山の中|1|cr=10%@team'],
  travelerhydro: [],
  travelerpyro: ['C1|ブレイジング・ロックかバーニング・ロックがある（通常/夜魂の加護）|0|dmg=6%/15%@team', 'C4|元素爆発の後|1|pyro=20%', 'C6|夜魂の加護状態|1|{na}cd=40% {ca}cd=40% {pa}cd=40%'],
  diluc: ['C1|HPが50%を超えている敵|1|dmg=15%', 'C2|ダメージを受けた後|3|atk=10%', 'C4|~間隔を空けて発動|1|{s/段}dmg=40%', 'C6|元素スキルの後|1|na=30%'],
  venti: ['C2U|元素スキルが命中した敵|1|res.anemo=24%@team res.phys=24%@team', 'C4U|元素スキル・元素爆発の後|1|anemo=25%@team', 'C6U|元素爆発が命中|1|cd=100%', 'C2!|元素スキルが命中（命中後/着地するまで）|0|res.anemo=12%/24%@team res.phys=12%/24%@team', 'C4!|元素粒子を獲得した後|1|anemo=25%',
    'C6|元素爆発が命中|1|res.anemo=20%@team res.converted=20%@team'],
  klee: ['C4U|||{/フィールド上}dmg=100%', 'C1U|召喚した火花が攻撃した後|1|atk=60%', 'C2!|ブービートラップが命中|1|defdown=23%@team', 'C2U|元素スキルが命中|1|defdown=23%@team',
    'C6!|元素爆発の後|1|pyro=10%@team', 'C6U|元素爆発の後|1|pyro=50% pyro=10%@others'],
  qiqi: ['C2|氷元素の影響を受けた敵|1|na=15% ca=15%', 'C2U|~輝映・星閃|1|atk=50%', 'C6U|洞玄|1|+stellar<atk=600%@others'],
  mona: ['C1|星異状態の敵に命中した後|1|electrocharged=15%@team lc=15%@team vaporize=15%@team lcr=15%@team', 'C4|星異状態の敵|1|cr=15%@team', 'C6|虚実流動状態|3|ca=60%', 'C2U|重撃が命中した後|1|em=80@team', 'C4U|星異状態の敵|1|cd=15%', 'C6U|星異状態の敵|1|{ca}x=100%'],
  keqing: ['C4|雷元素関連反応の後|1|atk=25%', 'C6|攻撃を発動した種類|4|electro=6%'],
  valeriy: ['C2|元素スキルの後|1|em=100@team', 'C6|||{/雷霰重弾|重砲直射}dmg=100%', 'C6|雷霰重弾が命中した後|1|cr.electro=10%@team cd.sc=40%@team'],
  alyosha: ['C6|狩人の照準|2|atk=&s狩人の照準の攻撃力@team', 'C6|狩人の照準が2層|1|em=100@team'],
  prune: ['C2|「魔女狩り」で鈴などが命中した回数|6|atk=5%', 'C2|「魔女狩り」|1|atk=10%', 'C6|「鈴の鼓舞」で元素反応を起こした後|1|fatk=350@team'],
  illuga: ['C4|闇の小夜啼歌|1|fdef=200@team', 'C6|ライトキーパーの誓い|1|cr.geo=10%@others cd.geo=30%@others', 'C6|ライトキーパーの誓い（月兆・満照）|1|em=80@others'],
  jahoda: ['C6|お宝ボトルが満タンになった後（月兆・満照）|1|cr=5%@team cd=40%@team'],
  aino: ['C1|元素スキル・元素爆発の後|1|em=80@team', 'C6|元素爆発の後（月兆・初照/月兆・満照）|0|electrocharged=15%/35%@team bloom=15%/35%@team lc=15%/35%@team lb=15%/35%@team lcr=15%/35%@team'],
  dahlia: [],
  ifa: ['C2|救命の理念|20:16*10|swirl=15%@team electrocharged=15%@team lc=2%@team ss=2.4%@team', 'C4|元素爆発の後|1|em=100'],
  iansan: ['C2|プロパーフォーム（イアンサが待機中）|1|atk=30%@others', 'C6|~火事場の馬鹿力|1|dmg=25%@team'],
  lanyan: ['C4|元素爆発の後|1|em=60@team'],
  ororon: ['C1|「夜冥」が付いている敵|1|{/顕象超感覚}dmg=50%', 'C2|霊式超感覚（命中した数）|0|electro=8%/16%/24%/32%', 'C6|顕象超感覚の後|3|atk=10%@team'],
  kachina: ['C4|領域内の敵の数|0|def=8%/12%/16%/20%@team'],
  sethos: ['C1|||{n/貫影の矢}cr=15%', 'C2|元素エネルギーを消費・回復した後|2|electro=15%', 'C4|2体以上の敵に命中した後|1|em=80@team'],
  gaming: ['C2|~HP上限を超えて回復した後|1|atk=20%', 'C6|||{s/踏雲献瑞}cr=20% {s/踏雲献瑞}cd=40%'],
  chevreuse: ['C6|元素スキルの治療を受けた後|3|pyro=20%@team electro=20%@team'],
  charlotte: ['C2|元素スキルが命中した敵の数|0|atk=10%/20%/30%', 'C4|マークが付いている敵|1|{b/.}dmg=10%'],
  lynette: ['C6|元素スキルの後|1|anemo=20%'],
  freminet: ['C1|||{s/高圧粉砕}cr=15%', 'C4|凍結・氷砕き・超電導・星電導の後|2|atk=9%', 'C6|凍結・氷砕き・超電導・星電導の後|3|cd=12%'],
  kirara: ['C6|元素スキル・元素爆発の後|1|el=12%@team'],
  kaveh: ['C4|||bloom=60% lb=60%'],
  mika: ['C6|偵察効果|5|phys=10%@team', 'C6|霊風状態|1|cd.phys=60%@team'],
  yaoyao: ['C1|白玉大根が爆発した後|1|dendro=15%@team', 'C4|元素スキル・元素爆発の後|1|em<hp=0.3%,max=120'],
  faruzan: ['C6|祈風の恵み|1|cd.anemo=40%@team'],
  layla: ['C4|啓明|1|+na<hp=5%@team +ca<hp=5%@team', 'C6|||{s/飛星}dmg=40% {b/星光弾}dmg=40%'],
  candace: ['C2|元素スキルが命中した後|1|hp=20%'],
  collei: ['C4|元素爆発の後|1|em=60@others'],
  dori: [],
  shikanoinheizou: ['C6|変格|4|{s/スキル}cr=4%', 'C6|正論（変格4層）|1|{s/スキル}cd=32%'],
  kukishinobu: ['C6|~HPが25%以下|1|em=150'],
  yunjin: ['C2|元素爆発の後|1|na=15%@team', 'C4|結晶・月結晶反応の後|1|def=20%'],
  gorou: ['C6|領域の状態（堅牢/破耐/粉砕）|0|cd.geo=10%/20%/40%@team'],
  thoma: ['C6|シールドを獲得した後|1|na=15%@team ca=15%@team pa=15%@team'],
  kujousara: ['C6|天狗呪雷の攻撃力アップ状態|1|cd.electro=60%@team'],
  sayu: ['C2|~風々輪状態の長さ（0.5秒ごと）|20|{s/旋舞蹴長押し}dmg=3.3%', 'C2|||{s/旋舞蹴一回押し}dmg=3.3%', 'C6|||{b/むじむじ}+<ematk=0.2%,max=400%*atk'],
  yanfei: ['C6|消費した丹火の印|4|pyro=5%', 'C2|~HP50%未満の敵|1|cr.ca=20%'],
  rosaria: ['C1|会心が出た後|1|na=10%', 'C6|元素爆発が命中|1|res.phys=20%@team'],
  diona: ['C2|||{s/キャッツクロー}dmg=15%', 'C6|元素爆発のエリア内（HPが50%を超えている）|1|em=200@team',
    'C6U|~輝映・星電導（元素爆発のエリア内）|1|superconduct=40%@team sc=40%@team', 'C6U|~輝映・星拡散（元素爆発のエリア内）|1|ss=40%@team'],
  xinyan: ['C2|||{b/スキル}cr=100%', 'C4|元素スキルが命中|1|res.phys=15%@team', 'C6|重撃を発動|1|{ca}fatk<def=50%'],
  lisa: [],
  barbara: ['C2|元素スキルの間|1|hydro=15%@team'],
  kaeya: ['C1|氷元素の影響を受けた敵|1|cr.na=15% cr.ca=15%'],
  razor: ['C1|元素粒子を獲得した後|1|dmg=10%', 'C2|~HPが30%以下の敵|1|cr=10%', 'C4|元素スキル（一回押し）が命中|1|defdown=15%@team', 'C6U|雷の印を消費した後|1|cr=10% cd=50%'],
  amber: ['C2|||{s/手動}dmg=200%', 'C6|元素爆発の後|1|atk=15%@team'],
  xiangling: ['C1|グゥオパァーの攻撃が命中|1|res.pyro=15%@team', 'C6|旋火輪の間|1|pyro=15%@team'],
  beidou: ['C6|元素爆発の間|1|res.electro=15%@team', 'C6U|~輝映・星電導（元素爆発の間）|1|res.cryo=15%@team em=200@team'],
  xingqiu: ['C2|剣雨が命中|1|res.hydro=15%@team', 'C4|元素爆発の間|1|{s/スキル}x=50%'],
  ningguang: [], fischl: ['C2|||{s/召喚}rate<atk=200%', 'C6U|過負荷反応の後（オズがいる）|1|atk=45%@team', 'C6U|感電・月感電反応の後（オズがいる）|1|em=180@team'],
  bennett: ['C1|素晴らしい旅のエリア内|1|fatk<batk=20%@team', 'C6|素晴らしい旅のエリア内|1|pyro=15%@team:sword,claymore,polearm'],
  noelle: ['C2|||ca=15%', 'C6|大掃除|1|fatk<def=50%'],
  chongyun: ['C6|自分よりHPの割合が低い敵|1|{b/スキル}dmg=15%'],
  sucrose: ['C6|元素爆発が元素変化した後|1|conv=20%@team', 'C6U|元素爆発が元素変化した後|1|conv=8.57142%@team'],
};

/* ── 読み取り ── */
const SLOTS = { n: 'normal', s: 'skill', b: 'burst' };
const SLOT_NAMES = { N: '通常攻撃', S: '元素スキル', B: '元素爆発' };

/** 「40%」「+300」「偽りの帳1層につき13%」のような倍率から数値を取り出す */
function numberOf(value, usePercent) {
  if (typeof value === 'number') return usePercent ? value / 100 : value;
  const text = String(value).match(/[\d.]+%?(?:\/[\d.]+%?)*/g)?.pop(); // 「8%/12%/16%」は段階ごとの値になる
  return text ? toValue(text) : NaN;
}

/** 図鑑の倍率は「2.9%」のように丸めてあるので、同じ倍率の、丸める前の値（0.0288）を探す。見つからなければ undefined */
function exactOf(label, shown, rows) {
  const near = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((n, i) => near(n, b[i]))
    : !Array.isArray(b) && Math.abs(a - b) <= (Math.abs(a) >= 10 ? 0.5 : 0.0051));
  return rows.find(r => label.startsWith(r.label) && shown.every((n, i) => near(n, r.values[i])))?.values.slice(0, shown.length);
}

/** 攻撃を選ぶ {s/名前} が、攻撃に合うか（js/damage-gear.js と同じ決まり） */
function isMatch(hit, { type, label, cat }) {
  const [, kind, pattern] = hit.match(/^([^/]*)(?:\/(.*))?$/);
  return (!kind || SLOTS[kind] === type || kind === cat) && (!pattern || new RegExp(pattern).test(label));
}

/**
 * @param {string} id   - サイトのキャラID
 * @param {object} char - data/{id}.json
 * @param {object[]} hits - 攻撃の一覧 [{ type, label, cat }]。計算できない攻撃（skipped）は cat なし
 * @param {string[]} skipped - 計算できない攻撃の名前
 * @param {object} exact - { normal, skill, burst: [{ label, sets: 丸める前の、天賦レベルごとの値 }] }
 */
function buildEffects(id, char, hits, skipped, exact, warn) {
  if (!TALENTS[id] && !CONSTELLATIONS[id]) warn(`${char.name}: 固有天賦や命ノ星座の効果が character-effects.js にありません`);
  const byLevel = spec => {
    const [, slot, pattern, index, part, factor] = spec.match(/^&([nsb])(.+?)(?:#(\d))?(?:\/(\d))?(?:\*([\d.]+))?$/) || [];
    const rows = char.talents.filter(t => t.type === SLOTS[slot]).flatMap(t => t.multipliers || [])
      .filter(m => new RegExp(pattern).test(m.label)).filter((m, i) => !index || i === index - 1);
    if (rows.length !== 1) throw new Error(`${char.name}: 倍率「${spec}」が ${rows.length} 件あります`);
    const scaled = n => Number((n * Number(factor || 1)).toFixed(6));
    const shown  = rows[0].values.filter(x => x !== null).map(x => numberOf(x, rows[0].usePercent));
    const v = (exactOf(rows[0].label, shown, exact[SLOTS[slot]]) || shown)
      .map(n => (part ? n[part - 1] : n)).map(n => (Array.isArray(n) ? n.map(scaled) : scaled(n)));
    if (v.flat().some(Number.isNaN)) throw new Error(`${char.name}: 倍率「${spec}」を読み取れません`);
    return { lv: SLOTS[slot], v };
  };
  return [...(TALENTS[id] || []), ...(CONSTELLATIONS[id] || [])].flatMap(line => {
    const [, tag, until, upgrade, rest] = line.match(/^(P\d|PU|[NSB]|C\d)(?:<(\d))?([U!]?)\|(.*)$/) || [];
    if (!tag) throw new Error(`${char.name}: 書き方が違います: ${line}`);
    let effect;
    try { effect = parseLine(rest, null, byLevel); } catch (e) { warn(`${char.name}: ${e.message}（${line}）`); return []; }
    effect.buffs.filter(b => b.hit).forEach(b => {
      const all = [...hits, ...skipped.map(label => ({ label, type: 0 }))];
      if (!all.some(h => isMatch(h.type === 0 ? b.hit.replace(/^[^/]*/, '') : b.hit, h))) warn(`${char.name}: 「${b.hit}」に合う攻撃がありません（${line}）`);
    });
    const src = tag[0] === 'C' ? `命ノ星座 第${tag[1]}重`
      : SLOT_NAMES[tag] || (tag === 'PU' ? '任務で解放' : char.passiveTalents[tag[1] - 1]?.name);
    if (!src) throw new Error(`${char.name}: ${tag} がありません`);
    return {
      src, ...effect,
      ...(tag[0] === 'C' && { cons: Number(tag[1]) }), ...(until && { until: Number(until) }),
      ...((upgrade || tag === 'PU') && { upgrade: upgrade !== '!' }), ...ascOf(char, tag),
    };
  });
}
/** 固有天賦が解放される突破段階 { asc }。説明文の「突破段階「1」で解放」から読む */
function ascOf(char, tag) {
  const asc = tag[0] === 'P' && char.passiveTalents[tag[1] - 1]?.description.match(/突破段階「(\d)」で解放/)?.[1];
  return asc ? { asc: Number(asc) } : {};
}

module.exports = { buildEffects, ascOf, IDS: new Set([...Object.keys(TALENTS), ...Object.keys(CONSTELLATIONS)]) };
