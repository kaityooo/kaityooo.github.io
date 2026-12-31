/**
 * gear-effects.js — 武器と聖遺物の効果を、ダメージ計算用に書き直した表（手書き）
 * ============================================================
 * update-damage.js が読み取り、data/gear.json を作る。新しい武器やセットが増えたら、ここに足す。
 *
 * 1件の書き方:  '条件の名前 | 重ね数 | 効果 効果 …'（複数あるときは配列）
 *   条件の名前 … 空なら常に有効（キャラ画面の数値に出ない「通常攻撃ダメージ+」など）
 *     先頭の ~ … 最初はオフにする（条件が厳しいもの）
 *     先頭の ? … 最初はオフにする（条件を満たすと、キャラ画面の数値に出ることがあるもの）
 *     先頭の [bow,anemo] … その武器種、元素、旅人（traveler）のときだけ
 *     終わりの（A/B）… 段階の名前。選択肢に使う
 *   重ね数     … 1 ならオンオフ。「1/2/3」のように段階で値が変わる効果は 0（値の数から決まる）
 *                「36:28*10」は最大36段階、最初は28段階で、画面では10倍の数で選ぶ。s は、キャラ画面の数値に入っている変換
 *                （HP から攻撃力など。HP がバフで増えた分だけを足す）
 *   効果       … 対象=値、または 対象<もとの能力値=値,max=上限
 *     値       … 0 は武器の説明文の {0}（精錬ランクで変わる）、#20% はそのままの値
 *     @team    … チーム全員に効く（本人を含む）。@others はほかのキャラだけに効く
 *
 * 対象:
 *   atk hp def（基礎値に対する%） fatk（攻撃力の実数） em cr cd er
 *   el（元素ダメージ） own（キャラと同じ元素） phys pyro hydro …（その元素） dmg（すべてのダメージ）
 *   na ca pa sk bu（通常攻撃、重撃、落下攻撃、元素スキル、元素爆発のダメージ）
 *   cr.○ cd.○（その種類や元素だけの会心） +○（その種類のダメージに足す実数。+all はすべて） res.○（敵の耐性ダウン）
 *   vaporize melt aggravate spread overloaded electrocharged superconduct swirl bloom hyperbloom burgeon burning（反応）
 *   lunar lc lb lcr（月反応、月感電、月開花、月結晶） stellar sc ss（星反応、星電導、星拡散）
 *   wearer（装備したキャラの元素） field（効果を受けるキャラの元素。装備したキャラと同じ元素なら足さない）
 *   もとの能力値の erx は100%を超えた分の元素チャージ効率、hp40 は40000を超えた分のHP
 *   mul（同じ装備の、これより前に書いた条件付きの効果をまとめて何倍かにする）
 *
 * キャラ画面の数値に出る常時効果（攻撃力+20%など）、追加攻撃、回復、元素エネルギーは書かない。
 * ============================================================
 */
const AFTER = '元素反応の後';
const kill  = ['~敵を倒した後|3|atk=0'];
const royal = ['~会心が出るまでの攻撃回数|5|cr=0'];
const energySum = ['チーム全員の元素エネルギー上限の合計|36:28*10|bu=0*10,max=1'];
const shieldHit = ['攻撃が命中|5|atk=1', '~シールド状態|1|mul=#2'];

const WEAPONS = {
  /* ── ★5 ── */
  absolution: ['命の契約が増加|3|dmg=1'],
  amosbow: ['||na=0 ca=0', '矢が飛んだ時間（0.1秒ごと）|5|na=1 ca=1'],
  angelosheptades: ['シールドを生成した後|1|dmg<atk/1000=1,max=2@team'],
  aquasimulacra: ['周囲に敵がいる|1|dmg=1'],
  astralvulturescrimsonplumage: ['拡散・星拡散の後|1|atk=0', '元素が違う仲間（1人/2人以上）|0|ca=1 bu=2'],
  ateaspoonoftranscendence: ['重撃が命中（超越）|3|sc=1 ss=1'],
  athameartis: ['||cd.bu=0', '元素爆発が命中（白昼の刃）|1|atk=1 atk=2@others', '~魔導秘儀|1|mul=#1.75'],
  athousandblazingsuns: ['元素スキル・元素爆発の後（焚光）|1|cd=0 atk=1', '~夜魂の加護状態|1|mul=#1.75'],
  athousandfloatingdreams: ['?元素が同じ仲間|3|em=0', '?元素が違う仲間|3|own=1', '||em=2@others'],
  azurelight: ['元素スキルの後|1|atk=0', '元素エネルギーが0|1|atk=1 cd=2'],
  beaconofthereedsea: ['元素スキルが命中|1|atk=0', 'ダメージを受けた後|1|atk=1'],
  beyondthechrysalis: ['忠誠の風|1|cd=0', '叛逆の風|1|ss=1'],
  bloodsoakedruins: ['元素爆発の後|1|lc=0', '月感電の後|1|cd=1'],
  calamityqueller: ['円頓|6|atk=1', '~待機中|1|mul=#2'],
  cashflowsupervision: ['HPの増減|3|na=1 ca=2 sc=3'],
  cranesechoingcall: ['落下攻撃が命中|1|pa=0@team'],
  crimsonmoonssemblance: ['命の契約がある|1|dmg=0', '命の契約が30%以上|1|dmg=1'],
  disasterandremorse: ['無赦|1|na=0 ca=0', '無癒|1|sk=1 bu=1', '~魔導秘儀|1|mul=#1.75'],
  elegyfortheend: ['別れの歌|1|em=1@team atk=2@team'],
  engulfinglightning: ['|s|atk<erx=0,max=1', '元素爆発の後|1|er=2'],
  everlastingmoonglow: ['||+na<hp=1'],
  exaiphanesblade: ['[traveler]攻撃が命中|1|atk=0'],
  fangofthemountainking: ['懸木の祝福|6|sk=0 bu=0'],
  fracturedhalo: ['元素スキル・元素爆発の後|1|atk=0', 'シールドを生成した後|1|lc=1@team'],
  freedomsworn: ['||dmg=0', '抗争の歌|1|na=1@team ca=1@team pa=1@team atk=2@team'],
  gestofthemightywolf: ['四風の詩|4|dmg=0', '~四風の詩（魔導秘儀の会心ダメージ）|4|cd=1'],
  goldenfrostboundoath: ['元素スキル・月結晶が命中|1|geo=1 lcr=2', '月籠がある|1|geo=3@others lcr=4@others'],
  harangeppakufutsu: ['消費した波穂|2|na=1'],
  hunterspath: ['エンドレスハント|1|+ca<em=1'],
  hymnofthemaelstrom: ['真実を告げる蜜酒|3|hp=1 atk<hp40/1000=2,max=3@team', '~凍結・星拡散の後|1|mul=#1.75'],
  jadefallssplendor: ['元素爆発・シールド生成の後|1|own<hp/1000=1,max=2'],
  kagurasverity: ['神楽舞|3|sk=0 sc=1', '神楽舞が3層|1|el=2'],
  keyofkhajnisut: ['壮大な詩篇|3|em<hp=1', '壮大な詩篇が3層|1|em<hp=2@team'],
  lightbearingmoonshard: ['元素スキルの後|1|lcr=1'],
  lightoffoliarincision: ['裁葉|1|+na<em=1 +sk<em=1'],
  lostprayertothesacredwinds: ['フィールドにいる時間（4秒ごと）|4|el=0'],
  lumidouceelegy: ['燃焼を起こす・燃焼中の敵に草元素|2|dmg=1'],
  memoryofdust: shieldHit, summitshaper: shieldHit, theunforged: shieldHit, vortexvanquisher: shieldHit,
  mistsplitterreforged: ['霧切の巴紋|0|own=1'],
  nightweaverslookingglass: ['北の果ての聖言|1|em=0', '朔月の詩|1|em=1', '両方が発動中|1|bloom=2@team hyperbloom=3@team burgeon=3@team lb=4@team'],
  nocturnescurtaincall: ['豊饒の海の神酒|1|hp=2 cd.lunar=3'],
  peakpatrolsong: ['栄華の歌|2|def=0 el=1', '栄華の歌が2層|1|el<def/1000=2,max=3@team'],
  polarstar: ['||sk=0 bu=0', '白夜極星|0|atk=1'],
  primordialjadecutter: ['|s|fatk<hp=1'],
  primordialjadewingedspear: ['攻撃が命中|7|atk=0', '7層|1|dmg=1'],
  redhornstonethresher: ['||+na<def=1 +ca<def=1'],
  reliquaryoftruth: ['嘘の秘密|1|em=1', '真実の月|1|cd=2', '両方が発動中|1|mul=#1.5'],
  silverdawn: ['元素スキル・元素爆発の後|1|atk=0 cd.stellar=1'],
  silvershowerheartstrings: ['療護|0|hp=0', '療護が3層|1|cr.bu=1'],
  skywardpride: ['||dmg=0'],
  songofbrokenpines: ['旗掲げの歌|1|atk=2@team'],
  splendoroftranquilwaters: ['自分のHPの増減|3|sk=0', '仲間のHPの増減|2|hp=1'],
  staffofhoma: ['|s|fatk<hp=1', '~HPが50%未満|1|fatk<hp=2'],
  staffofthescarletsands: ['|s|fatk<em=0', '赤砂の夢|3|fatk<em=1'],
  starcallerswatch: ['シールドを生成した後|1|dmg=1@team'],
  starsealededict: ['晶質調合|1|em=1', '炉中の法則|3|em=2', '~炉中の法則（輝映・星電導）|3|cd.sc=3'],
  sunnymorningsleepin: ['拡散・星拡散の後|1|em=0', '元素スキルが命中|1|em=1', '元素爆発が命中|1|em=2'],
  surfsup: ['盛夏|4|na=1'],
  symphonistofscents: ['~待機中|1|atk=1', '治療の後|1|atk=2@team'],
  thedaybreakchronicles: ['忍び寄る暁風（最大）|1|na=0 sk=0 bu=0'],
  thefirstgreatmagic: ['||ca=0', '?元素が同じキャラ（自分を含む）|0|atk=1'],
  thunderingpulse: ['飛雷の巴紋|0|na=1'],
  tomeoftheeternalflow: ['HPの増減|3|ca=1'],
  torrentsofspring: ['侍女の掟|1|sc=1@team', '侍女の掟の強化|1|atk=2 sc=3@team'],
  tulaytullahsremembrance: ['元素スキルの後（最大）|1|na=3'],
  urakumisugiri: ['||na=0 sk=1', '仲間が岩元素ダメージを与えた後|1|na=0 sk=1'],
  verdict: ['契印|2|sk=1'],
  vividnotions: ['初霞の彩り|1|cd.pa=1', '薄暮の輝き|1|cd.pa=2'],
  whitelakefrostfeather: ['湖色の哀しみ|3|atk=0', '湖色の哀しみが3層|1|cd.stellar=1'],
  wolfsgravestone: ['~HP30%以下の敵に命中|1|atk=1@team'],

  /* ── ★4 ── */
  akuoumaru: energySum, mouunsmoon: energySum, wavebreakersfin: energySum,
  alleyhunter: ['待機していた時間（1秒ごと）|10|dmg=0'],
  balladoftheboundlessblue: ['通常攻撃・重撃が命中|3|na=0 ca=1'],
  balladofthefjords: ['?元素が3種類以上|1|em=0'],
  blackcliffagate: kill, blackclifflongsword: kill, blackcliffpole: kill, blackcliffslasher: kill, blackcliffwarbow: kill,
  blackmarrowlantern: ['||bloom=0 lb=1', '~月兆・満照|1|lb=2'],
  bladeofatonement: [`${AFTER}|1|em=0`, '星反応の後|1|atk=1'],
  blazinglionfang: ['煌生の火花|1|atk=0'],
  breezebornerefrain: ['蛇舌の猛毒|1|stellar=1@team'],
  calamityofeshu: ['シールド状態|1|na=0 ca=0 cr.na=1 cr.ca=1'],
  chainbreaker: ['?ナタ出身か元素が違う仲間|4|atk=0', '?3名以上|1|em=1'],
  cinnabarspindle: ['||+sk<def=0'],
  clashofkings: ['盤上の規則|1|atk=0 em=1'],
  cloudforged: ['元素エネルギーが減った後|2|em=0'],
  compoundbow: ['通常攻撃・重撃が命中|4|atk=0'],
  covenantoffrostandsnow: ['元素スキルの後|1|em=0'],
  dawningfrost: ['重撃が命中|1|em=0', '元素スキルが命中|1|em=1'],
  deathmatch: ['?敵が2人以上|1|atk=0 def=1', '?敵が2人未満|1|atk=2'],
  dodocotales: ['通常攻撃が命中|1|ca=0', '重撃が命中|1|atk=1'],
  dragonsbane: ['水・炎元素の影響を受けた敵|1|dmg=0'],
  earthshaker: ['炎元素の反応の後|1|sk=0'],
  echoesoftheheart: [`${AFTER}|1|em=0`, '星反応の後|1|stellar=1'],
  emberwell: [`${AFTER}|1|atk=0`, '星反応の後|1|stellar=1'],
  etherlightspindlelute: ['元素スキルの後|1|em=0'],
  fadingtwilight: ['夕暮/流霞/朝日|0|dmg=0'],
  festeringdesire: ['||sk=0 cr.sk=1'],
  finaleofthedeep: ['元素スキルの後|1|atk=0', '命の契約がクリアされた後（最大）|1|fatk=2'],
  flameforgedinsight: ['感電・開花・結晶などの後|1|em=1'],
  fleuvecendreferryman: ['||cr.sk=0', '元素スキルの後|1|er=1'],
  flowerwreathedfeathers: ['照準の時間（0.5秒ごと）|6|ca=0'],
  flowingpurity: ['元素スキルの後|1|el=0', '命の契約が解除された後（最大）|1|el=2'],
  fluteofezpitzal: ['元素スキルの後|1|def=0'],
  footprintoftherainbow: ['元素スキルの後|1|def=0'],
  forestregalia: ['唯識の葉|1|em=0'], sapwoodblade: ['唯識の葉|1|em=0'],
  forgedbythegoldenmelody: ['攻撃力の楽章|1|atk=0', '~元素熟知の楽章|1|em=1', '~星反応の楽章|1|stellar=2'],
  frostbreath: ['氷・水元素の反応の後|1|atk=0'],
  fruitfulhook: ['||cr.pa=0', '落下攻撃が命中|1|na=1 ca=1 pa=1'],
  fruitoffulfillment: ['盈虚|5|em=0 atk=#-5%'],
  hakushinring: ['雷元素の反応の後|1|own=0@team'],
  hamayumi: ['||na=0 ca=1', '元素エネルギーが満タン|1|na=0 ca=1'],
  hereticsmoltenblade: ['元素スキルの後（最大）|1|atk=1'],
  ibispiercer: ['重撃が命中|2|em=0'],
  ironsting: ['元素ダメージを与えた後|2|dmg=0'],
  jadevista: ['?元素が同じ仲間|3|em=0', '?元素が違う仲間|3|atk=1'],
  kagotsurubeisshin: ['攻撃が命中|1|atk=#15%'], prizedisshinblade: ['||dmg=#-50%'],
  katsuragikirinagamasa: ['||sk=0'], kitaincrossspear: ['||sk=0'],
  kingssquire: ['森の教え|1|em=0'],
  lionsroar: ['炎・雷元素の影響を受けた敵|1|dmg=0'],
  lithicblade: ['?璃月出身のキャラ|4|atk=0 cr=1'], lithicspear: ['?璃月出身のキャラ|4|atk=0 cr=1'],
  luxurioussealord: ['||bu=0'],
  mailedflower: ['元素スキルが命中・元素反応の後|1|atk=0 em=1'],
  makhairaaquamarine: ['10秒ごとの効果|1|fatk<em=0 fatk<em=0*0.3@others'],
  wanderingevenstar: ['10秒ごとの効果|1|fatk<em=0 fatk<em=0*0.3@others'],
  mappamare: [`${AFTER}|2|el=0`],
  masterkey: [`${AFTER}|1|em=0`, '~月兆・満照|1|em=1'], snarehook: [`${AFTER}|1|em=0`, '~月兆・満照|1|em=1'],
  missivewindspear: [`${AFTER}|1|atk=0 em=1`],
  mitternachtswaltz: ['通常攻撃が命中|1|sk=0', '元素スキルが命中|1|na=1'],
  moonpiercer: ['蘇生の葉|1|atk=0'],
  moonweaversdawn: ['||bu=0', '~元素エネルギー上限（60以下/40以下）|0|bu=1'],
  mountainbracingbolt: ['||sk=0', '仲間が元素スキルを使った後|1|sk=1'],
  newbough: ['繁茂|3|atk=0 em=1', '~繁茂（輝映・星閃。上の代わりに選ぶ）|3|atk=2 stellar=3'],
  oathsworneye: ['元素スキルの後|1|er=0'],
  portablepowersaw: ['消費した強靭マーク|3|em=0'], thedockhandsassistant: ['消費した強靭マーク|3|em=0'],
  predator: ['氷元素ダメージを与えた後（PlayStation）|2|na=#10% ca=#10%'],
  prospectorsdrill: ['消費した団結マーク|3|atk=0 el=1'], rangegauge: ['消費した団結マーク|3|atk=0 el=1'],
  prospectorsshovel: ['||electrocharged=0 lc=1', '~月兆・満照|1|lc=2'],
  prototypecrescent: ['重撃が弱点に命中|1|atk=0'],
  prototyperancour: ['通常攻撃・重撃が命中|4|atk=0 def=0'],
  prototypestarglitter: ['元素スキルの後|2|na=0 ca=0'],
  rainbowserpentsrainbow: ['~待機中に攻撃が命中|1|atk=0'],
  rainslasher: ['水・雷元素の影響を受けた敵|1|dmg=0'],
  ringofyaxche: ['元素スキルの後|1|na<hp/1000=0,max=1'],
  royalbow: royal, royalgreatsword: royal, royalgrimoire: royal, royallongsword: royal, royalspear: royal,
  rust: ['||na=0 ca=#-10%'],
  sacrificersstaff: ['元素スキルが命中|3|atk=0 er=1'],
  sacrificialjade: ['5秒以上待機した後|1|hp=0 em=1'],
  scionoftheblazingsun: ['灼心状態の敵|1|ca=1'],
  serenityscall: [`${AFTER}|1|hp=0`, '~月兆・満照|1|hp=1'],
  serpentspine: ['フィールドにいる時間（4秒ごと）|5|dmg=0'],
  silverlight: ['元素スキルの後|2|em=0'],
  solarpearl: ['通常攻撃が命中|1|sk=0 bu=0', '元素スキル・元素爆発が命中|1|na=1'],
  songofstillness: ['治療を受けた後|1|dmg=0'],
  songofthevigil: ['星反応の後|1|atk=1'],
  sturdybone: ['ダッシュの後|1|+na<atk=0'],
  talkingstick: ['炎元素を付着させられた後|1|atk=0', '水・氷・雷・草元素を付着させられた後|1|el=1'],
  tamayurateinoohanashi: ['元素スキルの後|1|atk=0'],
  thealleyflash: ['ダメージを受けていない|1|dmg=0'],
  thebell: ['シールドがある|1|dmg=2'],
  theblacksword: ['||na=0 ca=0'],
  thecatch: ['||bu=0 cr.bu=1'],
  thestringless: ['||sk=0 bu=0'],
  thewidsith: ['叙唱（攻撃力）|1|atk=0', '~詠唱（元素ダメージ）|1|el=1', '~間奏曲（元素熟知）|1|em=2'],
  tidalshadow: ['治療を受けた後|1|atk=0'],
  toukaboushigure: ['紙傘の邪気が付いた敵|1|dmg=0'],
  waveridingwhirl: ['元素スキルの後|1|hp=0', '水元素のキャラ|2|hp=1'],
  whiteblind: ['通常攻撃・重撃が命中|4|atk=0 def=0'],
  windblumeode: ['元素スキルの後|1|atk=0'],
  wineandsong: ['ダッシュの後|1|atk=1'],
  wintersheavyheart: ['?氷元素のキャラ|4|em=0', '?雷元素のキャラ|4|atk=1', '?氷・雷元素のキャラ（輝映・星閃。上の代わりに選ぶ）|4|em=2 stellar=3'],
  wolffang: ['||sk=0 bu=0', '元素スキルが命中|4|cr.sk=1', '元素爆発が命中|4|cr.bu=2'],
  xiphosmoonlight: ['10秒ごとの効果|1|er<em=0 er<em=0*0.3@others'],

  /* ── ★3 ── */
  blacktassel: ['~スライム|1|dmg=0'],
  bloodtaintedgreatsword: ['炎・雷元素の影響を受けた敵|1|dmg=0'],
  coolsteel: ['水・氷元素の影響を受けた敵|1|dmg=0'],
  darkironsword: ['雷元素の反応の後|1|atk=0'],
  emeraldorb: ['水元素の反応の後|1|atk=0'],
  ferrousshadow: ['~HPが低い|1|ca=1'],
  harbingerofdawn: ['?HPが90%以上|1|cr=0'],
  magicguide: ['水・雷元素の影響を受けた敵|1|dmg=0'],
  ravenbow: ['水・炎元素の影響を受けた敵|1|dmg=0'],
  sharpshootersoath: ['弱点に命中|1|ca=0'],
  skyridergreatsword: ['通常攻撃・重撃が命中|4|atk=0'],
  skyridersword: ['元素爆発の後|1|atk=0'],
  slingshot: ['0.3秒以内に命中|1|na=0 ca=0'],
  thrillingtalesofdragonslayers: ['キャラを切り替えた後|1|atk=0@others'],
  twinnephrite: ['~敵を倒した後|1|atk=0'],
  whitetassel: ['||na=0'],
};

/** ダメージに関係する効果が無い（追加攻撃や回復だけの）武器。どちらの表にも無い武器は「要確認」と表示する */
const NO_EFFECT = new Set(`aquilafavonia skywardatlas skywardblade skywardharp skywardspine
  amenomakageuchi ashgravendrinkinghorn crescentpike dialoguesofthedesertsages dragonspinespear endoftheline eyeofperception
  favoniuscodex favoniusgreatsword favoniuslance favoniussword favoniuswarbow frostbearer prototypeamber prototypearchaic
  rightfulreward sacrificialbow sacrificialfragments sacrificialgreatsword sacrificialsword sequenceofsolitude snowtombedstarsilver
  swordofdescension swordofnarzissenkreuz theflute theviridescenthunt ultimateoverlordsmegamagicsword
  debateclub filletblade halberd messenger otherworldlystory recurvebow travelershandysword whiteirongreatsword`.split(/\s+/));

const moonKinds = '月輝明光の種類|2|lunar=#10%@team';
const SETS = {
  epochaladvent: { 4: ['不滅の光|1|cr.cryo=#20% cr.stellar=#20%'] },
  empyreansojourn: { 4: ['||sk=#25% bu=#25%'] },
  scarletproof: { 4: ['星拡散の後|1|cr=#16% ss=#40%'] },
  heartofthefurnace: { 4: ['星反応の後|1|atk=#12% stellar=#50%@team'] },
  celestialgift: { 4: ['天光の導き|1|wearer=#20%@team', '~魔導秘儀|1|wearer=#20%@team field=#40%@team'] },
  disenchantmentindeepshadow: { 4: ['||superconduct=#80% sc=#40%', '超電導・星電導の影響を受けた敵|1|cr=#16%'] },
  aubadeofmorningstarandmoon: { 4: ['待機中|1|lunar=#20%', '~月兆・満照|1|lunar=#40%'] },
  adaycarvedfromrisingwinds: { 4: ['風と牧歌の寵愛|1|atk=#25%', '~魔女の課題をクリア|1|cr=#20%'] },
  nightoftheskysunveiling: { 4: ['月輝明光・蓄念（初照/満照）|0|cr=#15%/30%', moonKinds] },
  silkenmoonsserenade: { 4: ['月輝明光・崇拝（初照/満照）|0|em=#60/120@team', moonKinds] },
  longnightsoath: { 2: ['||pa=#25%'], 4: ['永遠に輝く流光|5|pa=#15%'] },
  finaleofthedeepgalleries: { 4: ['元素エネルギーが0|1|na=#60% bu=#60%'] },
  scrolloftheheroofcindercity: { 4: ['関連する元素反応の後|1|own=#12%@team', '夜魂の加護状態|1|own=#28%@team'] },
  obsidiancodex: { 2: ['夜魂の加護状態|1|dmg=#15%'], 4: ['夜魂値を消費|1|cr=#40%'] },
  fragmentofharmonicwhimsy: { 4: ['命の契約の増減|3|dmg=#18%'] },
  unfinishedreverie: { 4: ['燃焼状態の敵がいる|1|dmg=#50%'] },
  songofdayspast: { 4: ['かの時の潮（記録が最大のとき）|1|+all=#1200@team'] },
  nighttimewhispersintheechoingwoods: { 4: ['元素スキルの後|1|geo=#20%', '結晶シールド・月籠がある|1|geo=#30%'] },
  marechausseehunter: { 2: ['||na=#15% ca=#15%'], 4: ['HPの増減|3|cr=#12%'] },
  goldentroupe: { 2: ['||sk=#20%'], 4: ['||sk=#25%', '待機中|1|sk=#25%'] },
  nymphsdream: { 4: ['鏡中の水仙|0|atk=#7%/16%/25% hydro=#4%/9%/15%'] },
  vourukashasglow: { 4: ['||sk=#10% bu=#10%', 'ダメージを受けた後|5|sk=#8% bu=#8%'] },
  desertpavilionchronicle: { 4: ['重撃が命中|1|na=#40% ca=#40% pa=#40%'] },
  flowerofparadiselost: { 4: ['||bloom=#40% hyperbloom=#40% burgeon=#40% lb=#10%', '開花などを起こした後|4|bloom=#10% hyperbloom=#10% burgeon=#10% lb=#2.5%'] },
  deepwoodmemories: { 4: ['元素スキル・元素爆発が命中|1|res.dendro=#30%@team'] },
  gildeddreams: { 4: ['元素反応の後、元素が同じ仲間|3:0|atk=#14%', '元素反応の後、元素が違う仲間|3|em=#50'] },
  vermillionhereafter: { 4: ['潜光|1|atk=#8%', 'HPを失った回数|4|atk=#10%'] },
  echoesofanoffering: { 4: ['幽谷祭祀|1|+na<atk=#70%'] },
  huskofopulentdreams: { 4: ['問答|4|def=#6% geo=#6%'] },
  oceanhuedclam: {},
  shimenawasreminiscence: { 4: ['元素スキルの後|1|na=#50% ca=#50% pa=#50%'] },
  emblemofseveredfate: { 4: ['||bu<er=#25%,max=#75%'] },
  tenacityofthemillelith: { 4: ['元素スキルが命中|1|atk=#20%@team'] },
  paleflame: { 4: ['元素スキルが命中|2|atk=#9%', '2層|1|phys=#25%'] },
  blizzardstrayer: { 4: ['氷元素の影響を受けた敵|1|cr=#20%', '~凍結状態の敵|1|cr=#20%'] },
  heartofdepth: { 4: ['元素スキルの後|1|na=#30% ca=#30%'] },
  thundersoother: { 4: ['雷元素の影響を受けた敵|1|dmg=#35%'] },
  lavawalker: { 4: ['炎元素の影響を受けた敵|1|dmg=#35%'] },
  maidenbeloved: {},
  gladiatorsfinale: { 4: ['[sword,claymore,polearm]||na=#35%'] },
  viridescentvenerer: { 4: ['||swirl=#60% ss=#20%', '[anemo]拡散した元素の耐性ダウン|1|res.converted=#40%@team'] },
  wandererstroupe: { 4: ['[bow,catalyst]||ca=#35%'] },
  thunderingfury: { 4: ['||overloaded=#40% electrocharged=#40% superconduct=#40% hyperbloom=#40% aggravate=#20% lc=#20% sc=#20%'] },
  crimsonwitchofflames: { 4: ['||overloaded=#40% burning=#40% burgeon=#40% vaporize=#15% melt=#15%', '元素スキルの後|3|pyro=#7.5%'] },
  noblesseoblige: { 2: ['||bu=#20%'], 4: ['元素爆発の後|1|atk=#20%@team'] },
  bloodstainedchivalry: { 4: ['~敵を倒した後|1|ca=#50%'] },
  archaicpetra: { 4: ['結晶の欠片を獲得した後|1|conv=#35%@others'] },
  retracingbolide: { 4: ['シールド状態|1|na=#40% ca=#40%'] },
  resolutionofsojourner: { 4: ['||cr.ca=#30%'] },
  braveheart: { 4: ['HPが50%以上の敵|1|dmg=#30%'] },
  defenderswill: {}, tinymiracle: {}, gambler: { 2: ['||sk=#20%'] }, theexile: {}, scholar: {},
  berserker: { 4: ['~HPが70%以下|1|cr=#24%'] },
  martialartist: { 2: ['||na=#15% ca=#15%'], 4: ['元素スキルの後|1|na=#25% ca=#25%'] },
  instructor: { 4: ['元素反応の後|1|em=#120@team'] },
  adventurer: {}, luckydog: {}, travelingdoctor: {},
  prayersforillumination: null, prayersfordestiny: null, prayersforwisdom: null, prayerstospringtime: null, // 1セット効果だけ
};

/* ── 読み取り ── */
/** '12/24/40%' → [0.12, 0.24, 0.4]。値が1つなら数値のまま */
function toValue(text, factor = 1) {
  const percent = text.includes('%');
  const values  = text.split('/').map(t => Number((parseFloat(t.replace(/^\+/, '')) * factor / (percent ? 100 : 1)).toFixed(8)));
  if (values.some(Number.isNaN)) throw new Error(`値を読み取れません: ${text}`);
  return values.length > 1 ? values : values[0];
}

/**
 * @param {string[][]} ranks - 精錬ランクごとの、説明文の {0} {1} … の値。聖遺物は [[]]。null なら、値はすべてそのままの値
 * @param {function} [byLevel] - '&s倍率の名前' の値を、天賦レベルごとの値 { lv, v } にする（character-effects.js で使う）
 */
function parseLine(line, ranks, byLevel) {
  const [, rawLabel, stack, body] = line.match(/^([^|]*)\|([^|]*)\|(.*)$/) || [];
  if (!body) throw new Error(`書き方が違います: ${line}`);
  const [, only, mark, label] = rawLabel.match(/^(?:\[(.+)\])?([~?]?)(.*)$/);
  const valuesOf = spec => {
    if (!ranks) return [toValue(spec)];
    const [, literal, index, factor] = spec.match(/^(?:#(.+)|(\d+)(?:\*([\d.]+))?)$/) || [];
    if (!literal && index === undefined) throw new Error(`書き方が違います: ${spec}`);
    const all = ranks.map(values => toValue(literal ?? values[index], Number(factor || 1)));
    return all.every(v => JSON.stringify(v) === JSON.stringify(all[0])) ? [all[0]] : all;
  };
  const buffs = body.split(' ').map(token => {
    const [, hit, to, from, over, per, value, max, maxOf, who, whose] = token.match(
      /^(?:\{(.+?)\})?([+\w.]+)(?:<([a-z]+\d*)(?:>([\d.]+%?))?(?:\/(\d+))?)?=(.+?)(?:,max=(.+?)(?:\*(b?atk))?)?(?:@(team|others)(?::([-\w,]+))?)?$/) || [];
    if (!to) throw new Error(`書き方が違います: ${token}`);
    return {
      ...(hit && { hit }), to, ...(value[0] === '&' ? byLevel(value) : { v: valuesOf(value) }),
      ...(from && { from }), ...(over && { over: toValue(over) }), ...(per && { per: Number(per) }),
      ...(max && { max: max[0] === '&' ? byLevel(max).v : valuesOf(max) }), ...(maxOf && { maxOf }),
      ...(who && { who }), ...(whose && { whose: whose.split(',') }),
    };
  });
  const tiers = Math.max(...buffs.flatMap(b => b.v.map(v => (Array.isArray(v) ? v.length : 1))));
  const [, most = 0, first = most, step] = stack.match(/^(\d+)(?::(\d+))?(?:\*(\d+))?$/) || [];
  const count = tiers > 1 ? tiers : Number(most);
  const start = tiers > 1 ? tiers : Number(first);
  if (label && !count) throw new Error(`重ね数がありません: ${line}`);
  return {
    ...(label && { label, max: count, first: mark ? 0 : start }),
    ...(step && { step: Number(step) }),
    ...(mark === '?' && { shown: true }),
    ...(stack === 's' && { inScreen: true }),
    ...(only && { only: only.split(',') }),
    buffs,
  };
}

/**
 * 武器と聖遺物（4セット効果）が、自分で出す攻撃。'名前|倍率|そのほか'
 *   倍率     … 能力値=値。値の書き方は効果と同じ（2 は武器の説明文の {2}、#200% はそのままの値）。fixed=#27000 は、能力値で変わらないダメージ
 *   そのほか … crit（必ず会心）、noarkhe（アルケーを持つキャラでは出ない）
 * 元素が書かれていないものは物理ダメージで、通常攻撃や元素スキルなどのバフは乗らない（gcsim で確認。無い炎烈獅牙は、同じ扱いとした）。
 */
const PROCS = {
  aquilafavonia: ['西風の鷹の攻撃|atk=2'],
  ashgravendrinkinghorn: ['攻撃が命中した時の範囲攻撃|hp=0'],
  blazinglionfang: ['出撃した時の範囲攻撃|atk=1'],
  crescentpike: ['通常攻撃・重撃の追加攻撃|atk=0'],
  debateclub: ['通常攻撃・重撃の追加攻撃|atk=0'],
  dragonspinespear: ['恒氷晶核|atk=1', '恒氷晶核（氷元素の影響を受けた敵）|atk=2'],
  endoftheline: ['「廻流」の範囲攻撃（最大3回）|atk=0'],
  eyeofperception: ['昭心法珠|atk=0'],
  filletblade: ['追加攻撃|atk=0'],
  frostbearer: ['恒氷晶核|atk=1', '恒氷晶核（氷元素の影響を受けた敵）|atk=2'],
  halberd: ['通常攻撃の追加攻撃|atk=0'],
  kagotsurubeisshin: ['鋭い風|atk=#180%'],
  kingssquire: ['「森の教え」が終わった時の攻撃|atk=1'],
  luxurioussealord: ['マグロの衝撃|atk=1'],
  messenger: ['弱点に命中した時の追加攻撃|atk=0|crit'],
  prizedisshinblade: ['怨霊|atk=#180%'],
  prototypearchaic: ['通常攻撃・重撃の追加攻撃|atk=0'],
  scionoftheblazingsun: ['陽炎の矢|atk=0'],
  sequenceofsolitude: ['攻撃が命中した時の範囲攻撃|hp=0'],
  skywardatlas: ['高天流雲の攻撃|atk=1'],
  skywardblade: ['通常攻撃・重撃の追加攻撃|atk=3'],
  skywardharp: ['攻撃が命中した時の追加攻撃|atk=#125%'],
  skywardpride: ['真空の刃（最大8回）|atk=1'],
  skywardspine: ['真空刃|atk=3'],
  snowtombedstarsilver: ['恒氷晶核|atk=1', '恒氷晶核（氷元素の影響を受けた敵）|atk=2'],
  swordofdescension: ['通常攻撃・重撃の追加攻撃（PlayStation だけ）|atk=#200%'],
  swordofnarzissenkreuz: ['エネルギー衝撃|atk=0|noarkhe'],
  theflute: ['音律の力|atk=0'],
  theviridescenthunt: ['風の目（1回分。最大8回）|atk=0'],
  oceanhuedclam: ['海染の泡（記録した回復量が上限の30000の時）|fixed=#27000'],
};
/** 追加攻撃のように見えるが、PROCS に書かないもの（攻撃力の分だけダメージが増える効果など） */
const PROC_CHECKED = new Set([]);

/** PROCS の1件を読み取る。ranks は精錬ランクごとの説明文の値 */
function parseProc(line, ranks) {
  const [label, formula, option = ''] = line.split('|');
  const [stat, value] = formula.split('=');
  const v = value[0] === '#' ? [toValue(value.slice(1))] : ranks.map(values => toValue(values[Number(value)]));
  if (v.some(n => !(n > 0))) throw new Error(`倍率が読み取れません: ${line}`);
  return {
    label, ...(stat === 'fixed' ? { fixed: v[0] } : { stat, v }),
    ...(/crit/.test(option) && { crit: true }), ...(/noarkhe/.test(option) && { noArkhe: true }),
  };
}

module.exports = { WEAPONS, NO_EFFECT, SETS, PROCS, PROC_CHECKED, parseLine, parseProc, toValue };
