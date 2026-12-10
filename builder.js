const fs = require('fs');
const path = require('path');
const scriptVersion = '1.13.71';

const dict = JSON.parse(fs.readFileSync(path.join(__dirname, 's2t_dict.json'), 'utf8'));
// 多個劇情可能共用相同對白。建置時合併完全相同的對照表，仍依各自的場景路徑查找。
const scenePathsByTable = new Map();
for (const [scene, translations] of Object.entries(require('./story_scenes_tw.json'))) {
  const table = JSON.stringify(translations);
  if (!scenePathsByTable.has(table)) scenePathsByTable.set(table, []);
  scenePathsByTable.get(table).push(scene);
}
const sceneGroups = Array.from(scenePathsByTable, ([table, paths]) => [paths, JSON.parse(table)]);

// 詞組依長度降冪排序後才組進正則。
// 原因：regexPhrases 是 PHRASES.map(...).join('|')，而 JS 的正則交替
// 取「最先列出的那一個」而非「最長的那一個」。因此只要某個短詞排在
// 一個以它為前綴的長詞前面，長詞就永遠比對不到、變成靜默失效的死規則
// （修正前實測有 5 條「关系」開頭的詞是這樣被遮蔽的）。
// 排序後長詞優先，行為才符合直覺，往後新增詞條也不必再擔心順序。
const stagePositionLabels = [1,2,3,4].map(n=>require('./phrase_tw.json')['pokerCommon.defaultPositionName.suit'+n]);

dict.phrases.sort((a, b) => b[0].length - a[0].length);

// 產生輕量且完整的繁簡轉換引擎 (無大體積 Base64)
const s2tEngineCode = `
// =========================================================================
// 內建完整繁簡轉換引擎 (含 OpenCC 4000+ 字符對照與 2500+ 高頻詞庫，體積輕巧秒加載)
// =========================================================================
const S_CHARS = ` + JSON.stringify(dict.sChars) + `;
const T_CHARS = ` + JSON.stringify(dict.tChars) + `;
const PHRASES = ` + JSON.stringify(dict.phrases) + `;

const s2tMap = new Map();
for (let i = 0; i < S_CHARS.length; i++) {
  s2tMap.set(S_CHARS[i], T_CHARS[i]);
}

const phraseMap = new Map();
PHRASES.forEach(([s, t]) => {
  phraseMap.set(s, t);
});

function escapeRegExp(string) {
  return string.replace(/[.*+?^` + '${}()|[\\]' + `\\\\]/g, '\\\\$&');
}

const regexPhrases = new RegExp(PHRASES.map(p => escapeRegExp(p[0])).join('|'), 'g');

const s2tCache = new Map();
function cacheConversion(source,result) {
  if (s2tCache.size >= 4096) s2tCache.delete(s2tCache.keys().next().value);
  s2tCache.set(source,result);
  return result;
}
// 打字動畫逐字顯示時，十秒內保留原句供前綴比對。
const typingLines = new Map();
const homeDialogue = new Map([
  ['お姉さんも、小学生？','姊姊也是小學生嗎？'],
  ['お姉さんも、小學生？','姊姊也是小學生嗎？'],
  ['そうだよ！6年生！小学生ってわかったのスゴいね！','對呀！我六年級！\\n妳居然看得出我是小學生，好厲害！'],
  ['そうだよ！6年生！小學生ってわかったのスゴいね！','對呀！我六年級！\\n妳居然看得出我是小學生，好厲害！'],
  ['おでかけ楽しみだなぁ宿題やっておかなくっちゃ…！','好期待出去玩呀。\\n得先把作業寫完才行……！'],
  ['コーヒー…それ、おいしいですか？…おいしそうにのんでいるので私には…なんか黒いし','咖啡……那個好喝嗎？\\n……看您好像喝得很開心。\\n可是在我看來……黑漆漆的。'],
  ['ぶ、ぶつかっちゃってごめんなさい…！','對、對不起，\\n我撞到妳了……！'],
  ['あれがほしいこの世界にはないもの','我想要那個。\\n這個世界上沒有的東西。'],
  ['TrueEnd研修でお好きなSSRアイドルをGETしましょう','完成 True End 研修，領取自選 SSR 偶像！'],
  ['あたしは赤が好きー！あこがれの人の色で、あたしの色だから！','我喜歡紅色～！\\n那是我最崇拜的人的顏色，\\n也是我的顏色！']
]);
const profileLabels={nameKana:'姓名',unit:'團體',specialty:'專長',cv:'配音'};
const profilePhrases=new Map(Object.entries({
  '出门，在公园晒太阳':'出門走走、在公園曬太陽','被鸟类喜欢':'很有鳥緣',
  '音乐鉴赏，寻找美丽的景色，占卜':'聽音樂、尋找美景、占卜','料理，日程管理':'做菜、安排行程',
  '与人交谈，活动身体':'和人聊天、運動','所有体育运动':'各種運動',
  '我做的料理，不管哪样都是绝品！':'我做的菜，每一道都好吃！','能画出非常像的肖像画！':'我畫人像畫得可像了！',
  '流浪，捉弄人':'四處閒晃、捉弄人','自己剪头发':'自己剪頭髮',
  '去各种各样的地方':'到處走走','尽显自己帅气的举止':'讓舉手投足都顯得帥氣',
  '鉴赏偶像演唱会，相机，游戏，动画，读书':'看偶像演唱會、攝影、玩遊戲、看動畫、閱讀',
  '学习，让推的偶像很快认识自己':'讀書、讓喜歡的偶像很快就記住自己',
  '收集各种可爱的东西，手工艺，献血':'收集可愛的小東西、做手工藝、捐血',
  '漂亮地缠好绷带，走路不发出脚步声，削苹果皮':'把繃帶纏得很漂亮、走路不出聲、削蘋果皮',
  '看星期天早上播出的儿童节目，收集周边':'看星期天早上的兒童節目、收集周邊商品',
  '记得很多喜爱节目里的名台词':'記得好多喜歡的節目裡的經典台詞',
  '巡游甜品店':'到各家甜點店嚐鮮','能吃很多':'食量大',
  '西洋音乐，游戏':'聽西洋音樂、玩遊戲','所有体育运动，（到初二为止）篮球':'各種運動（籃球打到國二）',
  '少女漫画，所有艺道':'看少女漫畫、研習各種傳統技藝','折纸，百人一首':'摺紙、百人一首',
  '锻炼，拉伸':'健身、做伸展操','整体服饰搭配':'搭配整套服裝',
  '购物，美甲，自拍':'逛街、美甲、自拍','早起，节俭':'早起、省錢',
  '午睡，上网，动画，游戏':'睡午覺、上網、看動畫、玩遊戲','没有什么特长':'沒什麼特別擅長的',
  '制作杂货':'手作生活小物','裁缝，做向导':'縫紉、帶路',
  '观察人类，找人搭话':'觀察別人、找人搭話','记忆力很好':'記性很好',
  '和朋友聊天♪':'和朋友聊天♪','和大家处好关系♪':'和大家打成一片♪',
  '和朋友玩，听最近出的歌':'和朋友出去玩、聽新歌','能打几个小时电话':'電話一聊就是好幾個小時',
  '看电影、电视剧':'看電影、追劇','记住别人的容貌':'記人臉',
  '没有什么兴趣':'沒什麼特別的興趣','不管什么都挺喜欢～':'什麼都滿喜歡的～',
  '不管什么都挺擅长～':'什麼都滿拿手的～'
}));
const dialogueIndexes = new WeakMap();
function dialogueKey(text) {
  return text.replace(/(?:\\r\\n?|\\n|\\\\[rn])/g,'').trim();
}
const renderedDialogueKeys = new Map();
function findDialogue(text) {
  let key=renderedDialogueKeys.get(text);
  if (key===undefined) {
    key=dialogueKey(text);
    if (renderedDialogueKeys.size>=512) renderedDialogueKeys.clear();
    renderedDialogueKeys.set(text,key);
  }
  return indexedDialogue(key,xi) || indexedDialogue(key,missingTranslations) || indexedDialogue(key,Si);
}
function indexedDialogue(key,table) {
  if (!table.size) return;
  let cached = dialogueIndexes.get(table);
  if (!cached || cached.size!==table.size) {
    const index = new Map();
    for (const [source,value] of table) {
      if (typeof source !== 'string' || typeof value !== 'string' || !value.trim()) continue;
      const key = dialogueKey(source);
      if (!key || key === dialogueKey(value)) continue;
      if (!index.has(key)) index.set(key,value);
      else if (index.get(key) !== value) index.set(key,null);
    }
    cached={size:table.size,index};
    dialogueIndexes.set(table,cached);
  }
  return cached.index.get(key);
}
const stagePositionNames = ${JSON.stringify(stagePositionLabels)};
const stageSuits = new Map(['Stella','Luna','Sol','Nova'].map((key,i)=>[key,stagePositionNames[i]]));
const stageGivenNames = new Map(Object.entries({
  'めぐる':'巡','灯織':'燈織','恋鐘':'戀鐘','摩美々':'摩美美','果穂':'果穗','凛世':'凜世',
  'あさひ':'朝日','円香':'圓香','にちか':'日花','ルカ':'路加','はるき':'陽希','はづき':'葉月'
}));
for (const name of stagePositionNames) stageSuits.set(name,name);
const stageLines = new Map(Object.entries({
  'ステージアイドル一覧':'舞台偶像一覽','舞臺偶像一覽':'舞台偶像一覽',
  '選擇舞臺':'選擇舞台','选择舞台':'選擇舞台','選擇舞台':'選擇舞台',
  '選擇舞臺內容':'選擇舞台內容','ステージ内容選択':'選擇舞台內容',
  '283舞臺演出':'283 舞台演出',
  '283舞臺劇情':'283 舞台劇情',
  '再発動':'再次發動','再發動':'再次發動',
  'ステージアイドル詳細':'舞台偶像詳情','舞臺偶像詳情':'舞台偶像詳情','283舞臺':'283 舞台',
  '【一枚の思い出】郁田はるき':'【一張相片的回憶】郁田 陽希',
  '【◎もちもちちよこ◎】園田智代子':'【◎軟綿綿的智代子◎】園田 智代子',
  '【◎もちもちよこ◎】園田智代子':'【◎軟綿綿的智代子◎】園田 智代子',
  '【白いツバサ】西城樹里':'【白色羽翼】西城 樹里',
  '【ほわっとスマイル】櫻木真乃':'【暖暖的微笑】櫻木 真乃',
  '【ほわっとスマイル】櫻木眞乃':'【暖暖的微笑】櫻木 真乃',
  '【はじけてスマイル】櫻木真乃':'【綻放笑容】櫻木 真乃',
  '【はじけてスマイル】櫻木眞乃':'【綻放笑容】櫻木 真乃',
  '選択中の称号が表示されます':'顯示目前選用的稱號。','称号は選択されていません':'尚未選用稱號。',
  '現在設定中の称号':'目前使用的稱號','獲得方法':'取得方式','白いツバサ':'白色羽翼',
  '283プロで最初の一歩を踏み出した証':'在 283 事務所踏出第一步的證明。',
  'ミッション達成数':'已完成任務數',
  '実績を獲得していません':'尚未取得成就。',
  'スキルLv.':'技能等級','最大レベルの状態を表示しています':'顯示滿級時的效果。',
  '移籍後マニー':'移籍可獲得的金幣','移籍するアイドル':'即將移籍的偶像',
  'の移籍により':'移籍後，','を獲得しました':'已入帳。',
  'レアリティの高いフェスアイドルが選択されています':'已選取稀有度較高的 Fes 偶像。',
  '以下のアイドルの移籍を確定してよろしいですか？':'確定要讓以下偶像移籍嗎？',
  'アイドルのキャッチコピー':'偶像的宣傳標語','該当のコメントはありません':'沒有符合條件的留言。',
  '次回消費ジュエル':'下次消耗的羽翼寶石','消費ジュエル':'消耗羽翼寶石',
  '獲得数':'獲得數量','無償':'免費','有償':'付費',
  '無償ジュエル':'免費羽翼寶石','有償ジュエル':'付費羽翼寶石',
  '※最新50件・30日':'※顯示最近 30 天內的最新 50 筆紀錄。',
  '必要ジュエル':'所需羽翼寶石','必要ジュエル詳細':'所需羽翼寶石明細','アイテム所持数':'道具持有數量',
  '這裡顯示隊長舞臺技能升到滿級時的效果。':'此處顯示隊長舞台技能滿級時的效果。',
  '這裡顯示隊長舞台技能升到滿級時的效果。':'此處顯示隊長舞台技能滿級時的效果。',
  '隊長舞臺技能':'隊長舞台技能',
  'スキル':'技能',
  'ワンカラー・セッション':'同色合奏',
  '日課のトレーニング':'每日訓練',
  'テクニック＋30、レッスン・ステージ終了時に経験100獲得':'技巧 +30。每次課程或舞台結束時，獲得 100 點經驗。',
  'フィルムに焼き付く一瞬':'定格的一瞬',
  '確定した全てのフォトカードで得点できる':'打出的每張相片卡都能計分。',
  '登壇前の一呼吸':'登台前的深呼吸',
  'レッスン・ステージ開始時、☆の心得を2つ習得する（空きが必要）':'課程或舞台開始時，學會 2 個一星心得（需要心得空位）。',
  'ミニマリスト':'極簡主義',
  'フォトライブラリーの残り枚数が30枚以下の場合、センス＋10':'牌庫剩下 30 張以下時，靈感 +10。',
  '控えめポテンシャル':'深藏的潛力',
  '確定した時の経験が400以下の場合、センス＋15':'出牌時若經驗不超過 400，靈感 +15。',
  'ファーストテイク':'一次到位',
  '好奇心旺盛':'好奇心十足',
  '残り変更回数1以上でセンス＋10':'至少還能換牌 1 次時，靈感 +10。',
  '一対一':'一對一',
  '二重のアンサンブル':'二重合奏',
  '三重奏のシンクロ':'默契三重奏',
  '四位一體パフォーマンス':'四人一心的演出',
  '四位一体パフォーマンス':'四人一心的演出',
  '流れるようなモーション':'行雲流水的動作',
  '輝くワントーン':'閃耀的單色調',
  '響き合う星々':'群星共鳴',
  '交錯するファンサービス':'交織的粉絲互動',
  'ポジション：ステラ':'位置：星辰',
  'ポジション：ルーナ':'位置：明月',
  'ポジション：ソール':'位置：太陽',
  'ポジション：ノヴァ':'位置：新星',
  'ポジション：星と月':'位置：星與月',
  'StellaとLunaが同じポジションとして扱われる':'星辰與明月視為同一位置。',
  'ポジション：太陽と新星':'位置：太陽與新星',
  'SolとNovaが同じポジションとして扱われる':'太陽與新星視為同一位置。',
  'アピールテクニック':'展現魅力的技巧',
  'ナンバーカード得点時、テクニック＋40':'每當一張數字牌計分，技巧 +40。',
  '秘蔵写真':'珍藏照片',
  '確定した後、残りの手札にあるアルファベットカード1枚×20の経験獲得、テクニック＋30':'出牌後，剩餘手牌中每有一張字母牌，就獲得 20 點經驗。技巧 +30。',
  '思い出の数々':'點滴回憶',
  'ナンバーカード得点時、センス＋3':'每當一張數字牌計分，靈感 +3。',
  '輝きはシャイニー':'閃閃發光',
  '4/A/2得点時、センス＋4、テクニック＋12':'每當一張 4、A 或 2 計分，靈感 +4，技巧 +12。',
  '頑張りの報酬':'努力的回報',
  'レッスン・ステージ終了時、経験300獲得':'每次課程或舞台結束時，獲得 300 點經驗。',
  'くじけない気持ち':'不服輸的心',
  'レッスン・ステージで受けたメンタルダメージの値だけ、テクニックを増加':'在這堂課或這場舞台中，每受到 1 點精神傷害，技巧就加 1。',
  '自慢の引き出し':'拿手絕活',
  '初期手札数＋1、テクニック＋30':'起手牌多 1 張，技巧 +30。',
  'ブレないテクニック':'扎實的技巧',
  'テクニック＋60':'技巧 +60',
  'ステップの魅せ方':'舞步的魅力',
  'テクニック＋30、センス＋2':'技巧 +30，靈感 +2。',
  '確定した役にワンペアを含む場合、テクニック＋60':'打出的牌型包含一對時，技巧 +60。',
  '確定した役にツーペアを含む場合、テクニック＋80':'打出的牌型包含兩對時，技巧 +80。',
  '確定した役にスリーカードを含む場合、テクニック＋150':'打出的牌型包含三條時，技巧 +150。',
  '確定した役にフォーカードを含む場合、テクニック＋200':'打出的牌型包含四條時，技巧 +200。',
  '確定した役にストレートを含む場合、テクニック＋160':'打出的牌型包含順子時，技巧 +160。',
  '確定した役にフラッシュを含む場合、テクニック＋100':'打出的牌型包含同花時，技巧 +100。',
  '確定した役にワンペアを含む場合、センス＋6':'打出的牌型包含一對時，靈感 +6。',
  '確定した役にツーペアを含む場合、センス＋8':'打出的牌型包含兩對時，靈感 +8。',
  'Stella得点時、センス＋4':'每當星辰牌計分，靈感 +4。',
  'Luna得点時、センス＋4':'每當明月牌計分，靈感 +4。',
  'Sol得点時、センス＋4':'每當太陽牌計分，靈感 +4。',
  'Nova得点時、センス＋4':'每當新星牌計分，靈感 +4。',
  '残り変更回数0以下でセンス＋10':'換牌次數用完時，靈感 +10。',
  '居残りもう一回！':'留下來再練一次！',
  'センス＋3、自主練に行く度1回無料でリロードできる':'靈感 +3。每次自主練習可免費重新整理一次。',
  'アンコール':'安可',
  '確定した役がこのレッスン・ステージで既に得点済みの場合、センス×1.4':'若這堂課或這場演出已用相同牌型得分，靈感 ×1.4。',
  'フルポジション':'全員就位',
  '確定した役に全てのポジションを含む時、センス×1.8':'打出的牌型包含所有位置時，靈感 ×1.8。',
  '重要な一歩目':'關鍵的第一步',
  '最初に得点されたフォトカードが2回再発動する':'第一張計分的相片卡會額外發動 2 次。',
  'クイックアピール':'瞬間吸睛',
  '確定したフォトカードが3枚以下の場合、センス×1.5':'一次打出不超過 3 張相片卡時，靈感 ×1.5。',
  'カーテンコールの奇跡':'謝幕的奇蹟',
  'レッスン・ステージ最後のターンで、センス×2':'課程或舞台的最後一回合，靈感 ×2。',
  '弱点の克服':'克服弱點',
  '確定した後、残りの手札にある一番低いランク×2をセンスに加える':'出牌後，靈感增加剩餘手牌最低點數的 2 倍。',
  '溢れる星と月':'滿天星月',
  '確定した後、残りの手札全てがStellaまたはLunaを含む場合、センス×1.8':'出牌後，若剩餘的每張手牌都含有星辰或明月，靈感 ×1.8。',
  '眩い新星と太陽':'耀眼的新星與太陽',
  '確定した後、残りの手札全てがSolまたはNovaを含む場合、センス×1.8':'出牌後，若剩餘的每張手牌都含有太陽或新星，靈感 ×1.8。',
  'ストイックスタート':'嚴苛的起步',
  'テクニック＋200、レッスン・ステージの初期手札数－1':'技巧 +200。課程或舞台開始時，起手牌少 1 張。',
  'ふたつの共鳴':'雙重共鳴',
  '☆☆の習得心得数×0.5をセンスに乗算する':'靈感乘以「已學會的二星心得數 × 0.5」。',
  '過去からのエール':'來自過去的喝采',
  'レッスン・ステージ開始時のフォトライブラリーの枚数が初期枚数を下回っている場合、下回った枚数×2をセンスに加える':'課程或演出開始時，牌庫張數比起始值每少 1 張，靈感 +2。',
  '流麗メロディ':'流暢的旋律',
  '確定した役にストレートを含む場合、センス×1.8':'打出的牌型包含順子時，靈感 ×1.8。',
  '完璧な統一感':'完美一致',
  '確定した役にフラッシュを含む場合、センス×1.5':'打出的牌型包含同花時，靈感 ×1.5。',
  '背水の陣':'背水一戰',
  '残り変更回数が0以下でセンス×1.6':'換牌次數用完時，靈感 ×1.6。',
  '憧れの背中':'憧憬的背影',
  '確定した後、残りの手札にあるQ1枚×12をテクニックに加え、K1枚×13をセンスに加える':'出牌後，剩餘手牌中每張 Q 增加 12 點技巧，每張 K 增加 13 點靈感。',
  'スーパーテクニシャン':'技巧高手',
  'テクニック＋130':'技巧 +130',
  'シナジー共鳴':'協奏共鳴',
  '経験の証':'歷練的證明',
  'フォトライブラリーの残りフォトカード1枚×3をテクニックに加える':'牌庫每剩 1 張相片卡，技巧就加 3。',
  '頑張りの賜物':'努力的成果',
  '得点されたフォトカードのランクの合計が30以上ならセンス＋10':'計分的相片卡點數合計達 30 時，靈感 +10。',
  'シンメトリー':'對稱之美',
  '同じランクのフォトカードが2回連続で得点した場合、テクニック＋50':'相同點數的相片卡連續計分 2 次時，技巧 +50。',
  'ひらめきの為の熟考':'沉思中的靈光',
  'レッスン・ステージの変更回数＋3':'每堂課程或每場舞台可多換牌 3 次。',
  'ひらめきの引き出し':'靈感百寶箱',
  'レッスン・ステージの変更回数＋2':'每堂課程或每場舞台可多換牌 2 次。',
  '猛烈なアピール':'全力展現魅力',
  'レッスン・ステージで、確定回数＋3、変更回数－5':'每堂課程或每場舞台可多出牌 3 次，換牌次數減少 5 次。',
  '慎重な選択':'謹慎抉擇',
  '3枚までしか確定することができない、テクニック＋60、センス＋8':'每次最多只能打出 3 張牌。技巧 +60，靈感 +8。',
  '心を重ねて':'心意交疊',
  '習得している心得の数×3をセンスに加える':'每有 1 個已學會的心得，靈感就加 3。',
  '流れるような熱視線':'流轉的熱切目光',
  '確定した役にストレート又はフラッシュを含む場合、センス＋10':'打出的牌型包含順子或同花時，靈感 +10。',
  'ちょっと一息':'歇口氣',
  'ターン終了時、得点した全てのナンバーカードに「テクニック＋20」のボーナス効果を付与':'回合結束時，讓本回合所有計分的數字牌獲得「技巧 +20」的加成效果。',
  '撮影OK！':'歡迎拍照！',
  'アルファベットカード得点時、テクニック＋50':'每當一張字母牌計分，技巧 +50。',
  '主役はみんな！':'大家都是主角！',
  '全てのフォトカードはアルファベットカードとしても扱われる':'所有相片卡也都算作字母牌。',
  '２８３の絆':'283 的羈絆',
  '確定した後、残りの手札にある2/8/3、1枚×6をセンスに加える':'出牌後，剩餘手牌中每有一張 2、8 或 3，靈感就加 6。',
  'リズムカウント':'數拍子',
  'アルファベットカード得点時、センス＋3':'每當一張字母牌計分，靈感 +3。',
  '繋がる心':'心心相連',
  'ストレート、ストレートフラッシュ、フラッシュを4枚のフォトカードで作ることができる':'只需 4 張相片卡就能組成順子、同花順或同花。',
  '溢れるアイディア':'點子泉湧',
  '初期手札数＋2、確定回数－1':'起手牌多 2 張，出牌次數減少 1 次。',
  '複雑なテクニック':'精妙技巧',
  'テクニック＋100':'技巧 +100',
  '描くベストプラン':'擬定最佳計畫',
  'レッスン・ステージの変更回数＋1、初期手札数＋1':'每堂課程或每場舞台可多換牌 1 次，起手牌多 1 張。',
  'ゆとりと調和':'從容合拍',
  '初期手札数＋1、確定した役にフルハウスを含む場合センス＋10':'起手牌多 1 張。打出的牌型包含葫蘆時，靈感 +10。',
  '間を埋めるアドリブ':'即興補位',
  '1ランク開きがあっても、ストレートを作ることができる（例:2,4,6,8,10）':'組成順子時，相鄰兩張牌之間可以跳過一個點數，例如 2、4、6、8、10。',
  '確定した役にフルハウスを含む場合センス×1.8':'打出的牌型包含葫蘆時，靈感 ×1.8。',
  'もっとリトライ！':'再試一次！',
  '得点した全てのアルファベットカードが再発動する':'所有計分的字母牌都會再發動一次。',
  'ダブルアピール':'雙重魅力',
  '得点した全てのナンバーカードが再発動する':'所有計分的數字牌都會再發動一次。',
  '＋テクニック':'＋技巧','+テクニック':'＋技巧','＋センス':'＋靈感','+センス':'＋靈感',
  '×センス':'靈感倍率','経験獲得':'獲得經驗','メンタル回復':'恢復精神',
  '変更回数増加':'增加換牌次數','手札追加':'增加手牌','フォトカード回収':'回收相片卡',
  '該当するアイドル':'符合條件的偶像',
  '２８３プロ':'283 事務所','プレリュードコレクション':'序曲系列',
  'キャスティングコレクション':'選角系列','パラレルコレクション':'平行世界系列',
  'コラボガシャ':'聯動轉蛋',
  'なみ':'菜實',
  '引くフォトカードが可能な限り別々のポジションになる':'抽到的相片卡會盡量分屬不同位置。',
  '引くフォトカードが可能な限り別々のランクになる':'抽到的相片卡會盡量分屬不同點數。',
  'このステージでは、1種類の役しか適用されない':'本舞台只採計一種牌型。',
  'すべての心得が裏向きになりシャッフルされる':'將所有心得翻至背面，再打亂順序。',
  '変更回数が0でスタートする':'換牌次數從 0 次開始。',
  '最初の手札が裏向きで配られる':'起手牌會以背面朝上發出。',
  'ステージ':'舞台',
  '選んだフォトカードと同ランクのフォトカードは強制的に選択される':'所有與所選相片卡點數相同的牌都會一併選取。',
  'アイドルをプロデュースし、自分だけのステージアイドルを育成！フォトカードと心得を組み合わせ、最高の輝きを引き出そう！':'培育專屬於你的舞台偶像！\\n搭配相片卡與心得，讓偶像在舞台上大放光彩！',
  '手札':'手牌','メンタル':'精神','ボーナス効果':'加成效果','アルファベットカード':'字母牌',
  '期間限定のものが優先して表示されます':'限時道具會優先顯示。',
  'スタミナを消費してプロデュースを開始しますか？':'要消耗體力開始培育嗎？',
  'プロデュース中のアイドルが存在しますプロデュースを再開しますか？':'有一位偶像正在培育中。要繼續培育嗎？',
  '解放済の衣装数':'已解鎖服裝數','編成されていません':'尚未編入隊伍',
  'コミュのスキップ':'略過劇情','予定選択時の選択確認':'選擇行程時再次確認',
  'デザインを変更する面を選択してください':'請選擇要更換設計的牌面。',
  'シーズン中のステージ効果を選択できますよ～編成したユニットに有利な効果を選びましょう～':'可以選擇這一季的舞台效果喔～\\n挑個適合目前隊伍的效果吧～',
  'レッスンでアイドルの基礎能力を成長させましょう':'上課可以提升偶像的基礎能力。',
  '育成したいジャンルを選んでレッスンを開始しましょう':'選擇想加強的項目，開始上課吧。',
  'スタミナ':'體力','補正値':'修正值',
  'の情報で上書きしますよろしいですか？':'的資料覆寫。確定嗎？',

  '※最新のランキング反映までに時間がかかる場合がございます':'※排行榜可能需要一些時間才會更新。',
  'シーズン1':'第 1 季','シーズン2':'第 2 季','シーズン3':'第 3 季','シーズン4':'第 4 季',
  '役':'牌型','テクニック':'技巧','センス':'靈感','ハイカード':'高牌','ワンペア':'一對',
  'ツーペア':'兩對','スリーカード':'三條','ストレート':'順子','フラッシュ':'同花',
  'フルハウス':'葫蘆','フォーカード':'四條','ストレートフラッシュ':'同花順',
  'シックスストレート':'六張順子','ファイブカード':'五條','フラッシュハウス':'同花葫蘆',
  'フラッシュファイブ':'同花五條','センスの芽生え':'靈感萌芽','センスの急成長':'靈感飛躍',
  '天性のセンス':'與生俱來的靈感','ボーナスシナジー':'加成連動','すべて':'全部',
  '実績獲得状況':'成就進度','トップアイドル':'頂尖偶像','基本に忠実':'基本功紮實','勉強熱心':'勤學不倦',
  'クアドラプル・ロック':'四重搖滾','メジャーアイドル':'知名偶像',
  '満員のコール＆レスポンス':'全場齊聲應援','満員のコール&レスポンス':'全場齊聲應援',
  '滿員のコール＆レスポンス':'全場齊聲應援','滿員のコール&レスポンス':'全場齊聲應援',
  'マイペース':'自有步調','のんびりやさん':'慢悠悠','大歓声':'歡聲雷動','大歡聲':'歡聲雷動',
  '満身創痍':'遍體鱗傷','所持のみ表示':'只顯示已取得','レアリティ順':'依稀有度',
  'オープニング':'序章','選択中の背景設定':'目前選用的背景','タッチして編成':'點擊編成',
  '初期設定':'預設','初期設定の背景':'預設背景',
  'フォトライブラリーにボーナス効果のついたフォトカードが8枚以上ある場合、センス×1.5':'牌庫中至少有 8 張相片卡帶有加成效果時，靈感 ×1.5。'
}));
// The client mixes full-width and ASCII notation in skill values and examples.
// The score restriction interpolates the hand name from game data after translating the template.
const stageHandNames = new Map();
for (const hand of ['ハイカード','ワンペア','ツーペア','スリーカード','ストレート','フラッシュ','フルハウス','フォーカード','ストレートフラッシュ','シックスストレート','ファイブカード','フラッシュハウス','フラッシュファイブ']) {
  const label=stageLines.get(hand);
  const message='只有打出「'+label+'」才能得分。';
  stageLines.set('只有打出「'+hand+'」才能得分。',message);
  for (const name of [hand,label]) {
    stageHandNames.set(name,label);
    stageLines.set('このステージでは['+name+']しか得点されません',message);
  }
}
for (const [key,value] of [...stageLines]) {
  if (/[０-９＋－！：（）]/.test(key)) stageLines.set(key.normalize('NFKC'),value);
}
// The client may insert localized position names into a still-Japanese effect.
for (const [position,label] of stageSuits) {
  if (position === label) continue;
  for (const [key,value] of stageLines) {
    if (key.includes(position)) stageLines.set(key.replaceAll(position,label),value);
  }
}
function stageDialogue(key) {
  if (/^[―—─]+私は貴方を愛していたの？$/.test(key)) return stageLines.get('──私は貴方を愛していたの？');
  if (/^[―—ー─…]*今なら、貴方のことを[―—ー─…]*$/.test(key)) return stageLines.get('────────……今なら、貴方のことを──……');
  return stageLines.get(key) || (/[０-９＋－−！：（）［］．]/.test(key) && stageLines.get(key.normalize('NFKC').replaceAll('−','-')));
}
function stageEffect(text) {
  const draw = /^フォトライブラリーからフォトカードを([0-9]+)枚引き手札に加える$/.exec(text);
  if (draw) return '從牌庫抽 '+draw[1]+' 張相片卡加入手牌';
  const match = /^(発動時|確定時)、(変更回数|センス|テクニック|手札数|メンタル|経験)([＋+]?)([0-9]+(?:[.][0-9]+)?)(回復|獲得)?$/.exec(text);
  if (!match) return;
  const [,timing,kind,plus,amount,verb] = match;
  let value;
  if (kind === 'メンタル' && verb === '回復' && !plus) {
    value = '恢復 '+amount+' 點精神';
  } else if (kind === '経験' && verb === '獲得' && !plus) {
    value = '獲得 '+amount+' 點經驗';
  } else if (plus && !verb) {
    const labels = {変更回数:'換牌次數',センス:'靈感',テクニック:'技巧',手札数:'手牌數'};
    if (!labels[kind]) return;
    value = labels[kind]+' +'+amount;
  } else return;
  return (timing === '発動時' ? '發動時，' : '確認牌型時，')+value;
}
function stageSkill(key) {
  const charge = /^チャージ[：:](.+?)を([0-9]+)回確定する/.exec(key);
  const hand = charge && stageHandNames.get(charge[1]);
  const effect = stageEffect(hand ? key.slice(charge[0].length) : key);
  if (charge && !hand) return;
  const condition = hand ? '充能：打出' + hand + ' ' + charge[2] + ' 次' : '';
  if (!effect) return charge?.[0] === key ? condition : undefined;
  return (condition ? condition + '\\n' : '') + effect;
}
// Keep the original lookup key before the remote story table replaces a line.
const halloweenReunionReplies = new Map(Object.entries({
  'えっと……':'那個……','うんうん！':'嗯嗯！','いただきます～':'那咱就開動囉～',
  'えいっ':'嘿！','えっ……':'咦……','にゃあん！':'喵嗚！','お、おう……？':'喔、喔……？',
  '雑用係さま……':'雜役大人……','君は────！':'妳是──！','それとも──':'還是說──',
  '……あ……':'……啊……','あー……':'啊……','あー！':'啊！','うわああ！':'哇啊啊！',
  '何驚いてんだか':'有什麼好大驚小怪的。','……え？':'……咦？','……あむっ……':'……啊嗚……',
  'じっとして':'別動。','……うわ':'……哇。','は？':'蛤？','わ、わぁ！':'哇、哇啊！',
  'うわ……':'哇……','え……？':'咦……？','え……':'咦……','え──────':'咦──'
}));
const reviewedScenes = new Map();
for (const [paths,translations] of ${JSON.stringify(sceneGroups)}) {
  const table = new Map(Object.entries(translations));
  for (const path of paths) reviewedScenes.set(path,table);
}
for (const [path,entries] of reviewedScenes) {
  if (!/^produce_events[/]300000010[1-5][.]json$/.test(path)) continue;
  for (const [text,translation] of entries) {
    if (text !== 'はい' && /[ぁ-龯]/.test(text)) stageLines.set(dialogueKey(text).replace(/[　 ]/g,''),translation);
  }
}
function reviewedStoryFields(tracks,path) {
  if (typeof path !== 'string' || !Array.isArray(tracks) || T.story === 'edit' || T.transCover === 'on') return [];
  const scene = path.replace(/^\\/assets\\/json\\//,'');
  const table = reviewedScenes.get(scene);
  const home = scene.startsWith('mypage_communications/');
  if ((!table && !home) || Wa.preview.has(scene)) return [];
  const fields = [];
  const reunion = /[/]4901600[0-9]{2}[.]json$/.test(path);
  for (const track of tracks) {
    for (const field of ['text','select']) {
      if (typeof track?.[field] !== 'string') continue;
      const source = track[field].replace(/\\r\\n?/g,'\\n');
      let translated=table?.get(source);
      let key;
      if (!translated && table && /[ぁ-ヿ]/.test(source)) {
        key=dialogueKey(source);
        translated=indexedDialogue(key,table);
      }
      if (!translated && home) {
        translated=(reunion && halloweenReunionReplies.get(source)) || missingTranslations.get(source);
        if (!translated && /[ぁ-ヿ]/.test(source)) translated=indexedDialogue(key ?? dialogueKey(source),missingTranslations);
      }
      if (translated) fields.push([track,field,translated]);
    }
  }
  return fields;
}
function translateRenderedText(text,typing=false) {
  if (typeof text !== 'string' || !text.trim()) return text;
  if (globalThis.location?.pathname==='/home' && /[ぁ-ヿ]/.test(text)) {
    const homeKey = dialogueKey(text).replace(/\\s+/g,'').replace(/…+/g,'…').replace(/[０-９]/g,digit=>digit.normalize('NFKC'));
    const localized = homeDialogue.get(homeKey);
    if (localized) return localized;
    const reviewed = missingTranslations.get(text) || indexedDialogue(dialogueKey(text),missingTranslations);
    if (reviewed) return reviewed;
  }
  if (globalThis.location?.pathname==='/album') {
    const day=/^シャイニーの日[ 　]*([0-9]{4})[ 　]*特別コミュ$/.exec(text);
    if (day) return day[1]+' 閃耀之日特別劇情';
    const anniversary=/^([0-9]+)(?:st|nd|rd|th) Anniversary[ 　]*[当當]日スペシャルコミュ$/.exec(text);
    if (anniversary) return anniversary[1]+' 週年當天特別劇情';
  }
  if (/283stage/i.test(globalThis.location?.pathname || '')) {
    if (text==='位' && globalThis.location.pathname==='/283StageFesTop') return '名';
    const compact = dialogueKey(text).replace(/[　 ]/g,'');
    const stageText = stageDialogue(compact);
    if (stageText) return stageText;
    // Only fold full-width notation in rules; keep circled chapter numbers and dialogue intact.
    const key = /[０-９＋－−，．［］％]/.test(compact) ? compact.normalize('NFKC').replaceAll('−','-') : compact;
    const plan = /^SELECT([1-3])$/.exec(key);
    if (plan && globalThis.location.pathname==='/283StageProduceReady') return '方案 '+plan[1];
    const page = /^ページ([0-9]+)\\/([0-9]+)$/.exec(key);
    if (page) return '第 '+page[1]+'／'+page[2]+' 頁';
    const money = /^([0-9][0-9,]*)マニー$/.exec(key);
    if (money) return money[1]+' 金幣';
    const debuff = /^すべての(.+?)を含むフォトカードにデバフがかかる$/.exec(key);
    if (debuff) return '所有含有「'+(stageSuits.get(debuff[1]) || stageGivenNames.get(debuff[1]) || s2t(debuff[1]))+'」的相片卡都會受到削弱。';
    const drain = /^ターン毎に全ての(.+?)を含むフォトカードから得られるテクニックが減少していく$/.exec(key);
    if (drain && stageSuits.has(drain[1])) return '含有「'+stageSuits.get(drain[1])+'」的相片卡，每回合獲得的技巧都會減少。';
    const damage = /^毎ターンメンタルダメージが([0-9]+)発生する$/.exec(key);
    if (damage) return '每回合受到 '+damage[1]+' 點精神傷害。';
    const discard = /^ターン終了時、手札からランダムなフォトカードを([0-9]+)枚使用済みにする$/.exec(key);
    if (discard) return '每回合結束時，隨機將手牌中的 '+discard[1]+' 張相片卡標記為已使用。';
    const reduction = /^(初期手札|確定回)[數数]-([0-9]+)$/.exec(key);
    if (reduction) return reduction[1] === '初期手札'
      ? '起手牌少 '+reduction[2]+' 張。'
      : '出牌次數減少 '+reduction[2]+' 次。';
    if (/^(チャージ|発動時|確定時|フォトライブラリーから)/.test(key)) {
      const skill = stageSkill(key);
      if (skill) return skill;
    }
    const unit = /^ユニット([1-9]|10)$/.exec(key);
    if (unit) return '隊伍' + unit[1];
    const leader = /^(?:\\[(?:条件|條件)[:：](.+?)を累計([0-9]+)回確定\\])?(.+?)(センス|テクニック|靈感|技巧)[＋+]([0-9]+(?:[.][0-9]+)?)$/.exec(key);
    if (leader) {
      const [,requiredHand,count,bonusHand,stat,amount] = leader;
      const required = stageHandNames.get(requiredHand);
      const hand = stageHandNames.get(bonusHand);
      if (hand && (!requiredHand || required)) {
        const condition = required ? '【條件】累計打出' + required + ' ' + count + ' 次\\n' : '';
        return condition + hand + '的' + (stageLines.get(stat) || stat) + ' +' + amount;
      }
    }
    const chapter = /^モノローグ([①-⑳0-9]+)$/.exec(key);
    if (chapter) return '獨白' + chapter[1];
    const stat = /^センス[＋+]([0-9]+)$/.exec(key);
    if (stat) return '靈感 +' + stat[1];
    const activation=/^(.+?)のアクティブステージスキル(?:の)?発動回数が([0-9]+)回以上$/.exec(key);
    if (activation) return (stageGivenNames.get(activation[1]) || s2t(activation[1]))+'的主動舞台技能至少發動 '+activation[2]+' 次';
    const threshold=/^(自主練で心得を習得した回数が|レッスン1回での獲得パフォーマンスptが|ステージ1回での獲得パフォーマンスptが|プロデュース中に受けたメンタルダメージ)([0-9,]+)(未満|以上|[～〜~]([0-9,]+))$/.exec(key);
    if (threshold) {
      const [,kind,lower,comparison,upper]=threshold;
      const amount=upper ? lower+' 至 '+upper : (comparison==='未満'?'少於 ':'至少 ')+lower;
      if (kind.startsWith('自主練')) return '在自主練習中學會心得的次數：'+amount+' 次';
      if (kind.startsWith('プロデュース')) return '培育期間累計受到'+(upper?' ':'')+amount+' 點精神傷害';
      return (kind.startsWith('レッスン')?'單次課程':'單場舞台')+'獲得'+(upper?' ':'')+amount+' 表演點數';
    }
    if (/^(?:２８３|283)ステージのプロデュース/.test(key)) {
      const condition=key.normalize('NFKC');
      const plays=/^283ステージのプロデュースをクリアするまでに確定した回数が([0-9,]+)(以下|[~〜]([0-9,]+))$/.exec(condition);
      if (plays) return '通關 283 舞台培育，'+(plays[3]?'出牌 '+plays[1]+' 至 '+plays[3]:'出牌次數不超過 '+plays[1])+' 次';
      const experience=/^283ステージのプロデュース終了時までに獲得した経験が([0-9,]+)(以上|[~〜]([0-9,]+))$/.exec(condition);
      if (experience) return '283 舞台培育結束時，累計獲得'+(experience[3]?' '+experience[1]+' 至 '+experience[3]:'至少 '+experience[1])+' 點經驗';
    }
    const achievement = /^(.+)の成立数が([0-9]+)回以上$/.exec(key);
    if (achievement && stageHandNames.has(achievement[1])) {
      return '組成「' + stageHandNames.get(achievement[1]) + '」至少 ' + achievement[2] + ' 次';
    }
  }
  const now = performance.now();
  for (const [line,expiry] of typingLines) {
    if (expiry > now) break;
    typingLines.delete(line);
  }
  if (typing) {
    let translated = Ai(text,xi);
    if (translated === text) translated = Ai(text,Si);
    if (translated === text) translated = findDialogue(text) || text;
    if (translated === text) {
      typingLines.delete(text);
      typingLines.set(text,now+10000);
    }
    return s2t(translated);
  }
  for (const line of typingLines.keys()) {
    if (line.startsWith(text)) return s2t(text);
  }
  const translated = Ai(text,Si);
  if (translated === text && /[ぁ-ヿ]/.test(text)) {
    return s2t(findDialogue(text) || text);
  }
  return s2t(translated);
}
const phraseTranslations = new Map(Object.entries(${JSON.stringify(require('./phrase_tw.json'))}));
const bundledPhrases = ${JSON.stringify(require('./phrase_fallback_tw.json'))};
function gamePhrasesReady(service) {
  if (!service || service._polyglot?.phrases) return service?._polyglot?.phrases;
  const original = service.init;
  const own = Object.getOwnPropertyDescriptor(service, 'init');
  return new Promise(resolve => {
    service.init = function(...args) {
      const result = original.apply(this, args);
      if (this._polyglot?.phrases) {
        if (own) Object.defineProperty(service, 'init', own);
        else delete service.init;
        resolve(this._polyglot.phrases);
      }
      return result;
    };
  });
}
function applyBundledPhrases(phrases) {
  const introKey = 'tutorial.openingMessage.mes7';
  const intro = phrases[introKey]?.match(/^今([0-9０-９]+)人の女の子と$/);
  if (intro) phrases[introKey] = '如今，' + intro[1] + ' 位少女與';
  for (const [id, [source, translated]] of Object.entries(bundledPhrases)) {
    if (phrases[id] === source) phrases[id] = translated;
  }
  for (const [id, translated] of phraseTranslations) {
    if (Object.prototype.hasOwnProperty.call(phrases, id)) phrases[id] = translated;
  }
}
// 補齊同一份劇情 CSV 中缺譯的台詞及選項，再交回原有顯示流程。
async function fillStoryGaps(tracks, translations, common) {
  const normalizeId = Q();
  const pending = [];
  const entries = [];
  for (const track of tracks) {
    for (const field of ['text', 'select']) {
      if (!track[field]) continue;
      const source = W(track[field]);
      if (!/\\p{L}/u.test(source)) continue;
      const id = field === 'text' && normalizeId(track.id);
      const key = field === 'select' ? source + '-select'
        : id && translations.has(String(id)) ? String(id) : source;
      const existing = field === 'text' ? za(normalizeId, translations, common, track)
        : translations.get(key) || common.get(source);
      const local = missingTranslations.get(source);
      const normalized = typeof existing === 'string' ? existing.trim() : '';
      if (normalized && normalized !== source.trim()) continue;
      const fallback = [translations.get(field === 'text' ? source : key), common.get(source), local]
        .find(value => typeof value === 'string' && value.trim() && value.trim() !== source.trim());
      if (fallback || local) translations.set(key, fallback || local);
      else if (T.auto === 'on') {
        pending.push({ [field]: source });
        entries.push({ field, key, source });
      }
      if (existing && !normalized && !translations.get(key)?.trim()) translations.set(key, source);
    }
  }
  if (pending.length) {
    try {
      await ei(pending, null, true);
    } catch (error) {
      J(error);
      return;
    }
    entries.forEach(({ field, key, source }, index) => {
      const result = pending[index][field];
      if (result && result !== source && result !== s2t(source)) translations.set(key, s2t(result));
    });
  }
}
const missingTranslations = new Map([
  ['ショーコイン','演出代幣'],
  ['背景「星降るステージ」','背景「星光灑落的舞台」'],
  ['裏面「星降るステージ」','牌背「星光灑落的舞台」'],
  ['金の羽根','金色羽毛'],
  ['リカバリーソーダ100','恢復汽水 100'],
  ['フェスエントリーチケット','偶像祭入場券'],
  ['ヒーリングタルト(2個入り)','療癒蛋撻（2 個裝）'],
  ...[
    ['風野 灯織','風野 燈織'], ['八宮 めぐる','八宮 巡'],
    ['月岡 恋鐘','月岡 戀鐘'], ['田中 摩美々','田中 摩美美'],
    ['白瀬 咲耶','白瀨 咲耶'], ['小宮 果穂','小宮 果穗'],
    ['杜野 凛世','杜野 凜世'], ['芹沢 あさひ','芹澤 朝日'],
    ['浅倉 透','淺倉 透'], ['樋口 円香','樋口 圓香'],
    ['七草 にちか','七草 日花'], ['斑鳩 ルカ','斑鳩 路加'],
  ].flatMap(([name,translation])=>[' ','　',''].map(space=>[
    name.replace(' ',space), translation.replace(' ',space)
  ])),
  ['八雲なみ','八雲菜實'],
  ['クロマティックシフト衣装チケット（２８３ステージ）','Chromatic Shift 服裝券（283 舞台）'],
  ['裏面「イルミネ（AXE8）」','牌背「illumination STARS（AXE8）」'],
  ['裏面「アンティーカ（AXE8）」','牌背「L’Antica（AXE8）」'],
  ['背景「イルミネ（AXE8）」','背景「illumination STARS（AXE8）」'],
  ['ランキング集計期間','排名統計期間'],
  ['ランク外','未上榜'],
  ['のステージをすべてクリア','的關卡全部通關'],
  ['エリア達成率100％を目指しましょう♪','一起挑戰區域達成率 100％ 吧♪'],
  ['エリア達成率100%を目指しましょう♪','一起挑戰區域達成率 100% 吧♪'],
  ['所持している強化アイテムはありません','目前沒有強化道具'],
  ['施設強化の際に必要なアイテム素材です','強化設施時需要使用此素材'],
  ['スキップできるステージがありません','目前沒有可跳過的關卡'],
  ['ユニットを越えて協力しながらアイドルの新たなポテンシャルを引き出しましょう！アドバイスをもらい新たなチームとの合同練習で能力を高め、目指せファイナルライブ成功！','與其他團體合作，發掘偶像的新潛力！聽取建議，和新隊伍一起練習、提升能力，讓最終演唱會圓滿成功！'],
  ...Object.entries(${JSON.stringify(require('./story_tw.json'))}),
  ['（よし、楽しく話せたな）', '（太好了，聊得很開心。）'],
  ['（まぁ、普通に話せたかな）', '（嗯，這次聊得還算順利吧。）'],
  ['（うっ……しまった。別のことを言えば良かったな……）', '（唔……糟糕，早知道就說點別的了……）'],
  ['果穂さん……？', '果穗……？'],
  ['果穂さん……\\n果穂さん……', '果穗……\\n果穗……'],
  ['でもハガキの子には、ぜひいつか\\n『死神』自体をもっと楽しんでもらいたいと思うわ', '不過，我希望寫明信片來的那個孩子，有一天也能更盡情地欣賞《死神》這齣落語。'],
  ['フェスアイドル', 'Fes 偶像'],
  ['%{num}枚', '%{num}張'],
  ['応募期間', '報名期間'],
  ['受け取り済', '已領取'],
  ['リラックス', '放鬆'],
  ['未設定', '未設定'],
  ['地方ツアー達成ボーナス', '地區巡演完成獎勵'],
  ['プロデュースアイドル', '培育偶像'],
  ['サポートアイドル', '支援偶像'],
  ['報酬一覧', '獎勵一覽'],
  ['リスタート', '重新開始'],
  ['使用確認', '確認使用'],
  ['未解放', '未解鎖'],
  ['投票確認', '確認投票'],
  ['投票完了', '投票完成'],
  ['所持しているアイドルがいません。', '尚未持有任何偶像。'],
  ['ご注意', '注意'],
  ['通常ガシャ提供割合', '一般轉蛋出現機率'],
  ['所持フェザージュエル', '持有的羽翼寶石'],
  ['提供割合', '出現機率'],
  ['スタンプ', '印章'],
  ['特定商取引法に基づく表示', '依《特定商業交易法》揭露的資訊'],
  ['特定商取引法\\nに基づく表示', '依《特定商業交易法》\\n揭露的資訊'],
  ['資金決済法に基づく表示', '依《資金結算法》揭露的資訊'],
  ['資金決済法\\nに基づく表示', '依《資金結算法》\\n揭露的資訊'],
  ['通常ガシャの提供アイドル一覧', '一般轉蛋可獲得的偶像一覽'],
  ['自然回復の上限を超えて回復できます', '可恢復至超過自然恢復上限'],
  ['スキップ確認', '確認跳過'],
  ['スコア詳細', '分數明細'],
  ['ノウハウ', '訣竅'],
  ['エフェクト', '特效'],
  ['所持済', '已持有'],
  ['未所持', '未持有'],
  ['所持済み', '已持有'],
  ['シャイニーパス', '閃耀通行證'],
  ['283パス', '283 通行證'],
  ['購入日', '購買日期'],
  ['累計購入', '累計購買'],
  ['有効期限', '有效期限'],
  ['継続日数', '連續天數'],
  ['リロードpt', '重抽點數'],
  ['削除pt', '刪除點數'],
  ['交換上限', '兌換上限'],
  ['アイテム不足', '道具不足'],
  ['所持数', '持有數量'],
  ['エラー', '錯誤'],
  ['育成プロデュースシナリオ', '培育製作劇本'],
  ['特化プロデュース', '特化製作'],
  ['衣装所持', '服裝持有狀態'],
  ['解放状況', '解鎖狀態'],
  ['詳細検索', '詳細搜尋'],
  ['デフォルト', '預設'],
  ['降順', '遞減'], ['昇順', '遞增'],
  ['フォイルブック', '閃卡圖鑑'],
  ['……大きいなって……\\nプロデューサーさんは……\\n……そんなふうに、思うんです', '……我覺得……\\n製作人真的很了不起……\\n……我是這麼想的。'],
  ['Vocal UP', '歌唱提升'],
  ['Dance UP', '舞蹈提升'],
  ['Visual UP', '視覺提升'],
  ['Vocal\\nDOWN', '歌唱\\n下降'],
  ['Dance\\nDOWN', '舞蹈\\n下降'],
  ['Visual\\nDOWN', '視覺\\n下降'],
  ['Vocal上限UP', '歌唱上限提升'],
  ['Dance上限UP', '舞蹈上限提升'],
  ['Visual上限UP', '視覺上限提升'],
  ['SP UP', 'SP 提升'],
  ['Vocal上限', '歌唱上限'],
  ['Dance上限', '舞蹈上限'],
  ['Visual上限', '視覺上限'],
  ['ノウハウブックマーク', '訣竅書標記'],
  ['チェックしたAランク以上の適性が絞り込まれます', '僅顯示已勾選且達 A 級以上的適性'],
  ['チェックしたレベルのノウハウを指定した個数持つノウハウブックが絞り込まれます', '僅顯示持有指定數量、符合所選等級訣竅的訣竅書'],
  ['条件を満たしているノウハウを持つノウハウブックが絞り込まれます', '僅顯示含有符合條件之訣竅的訣竅書'],
  ['ノウハウブック一覧の詳細から好きなマークを設定できます', '可在訣竅書一覽的詳細資訊中設定喜歡的標記'],
  ['楽曲適性', '樂曲適性'],
  ['パフォーマンス適性', '表演適性'],
  ['MVあり', '有 MV'],
  ['ノウハウ%{num}', '訣竅%{num}'],
  ['前回のチャレンジ結果', '上次挑戰結果'],
  ['達成おめでとうございます！', '恭喜達成目標！'],
  ['チャレンジ達成！', '挑戰成功！'],
  ['チェックイン成功', '打卡成功'],
  ['オーバーキャストモノクローム交換チケット', '陰天單色套裝兌換券'],
  ['オーバーキャストモノクローム兑换券', '陰天單色套裝兌換券'],
  ['可兑换オーバーキャストモノクローム服装的券', '可用來兌換陰天單色套裝的票券。'],
  ['オーバーキャストモノクロームと交換できるチケットです', '可用來兌換陰天單色套裝的票券。'],
  ['ボイス種別', '語音類別'],
  ['エリア', '區域'],
  ['アイテム', '道具'],
  ['初心者ミッション','新手任務'],
  ['初心者ミッションを進めて報酬を受け取ってくださいね～','完成新手任務後，記得領取獎勵喔～'],
  ['新手任務を進めて報酬を受け取ってくださいね～','完成新手任務後，記得領取獎勵喔～'],
  ['ウィンターフェスティバル','冬季偶像祭'],
  ['結実、の先に','在結果之後'],
  ['ウィンターキャンペーン2026特別ミッション第1弾','2026 冬季活動特別任務第一彈'],
  ['シナリオ','劇情'],['フェス','偶像祭'],['マッチライブ','對戰演唱會'],['スペシャル','特別'],
  ['スタンプカードによる報酬です','集點卡獎勵'],
  ['メモリーチャーム','回憶吊飾'],['はづきさんシール','葉月貼紙'],
  ['「12.4 黛 冬優子 誕生日！」のプレゼントです','慶祝黛冬優子 12 月 4 日生日的禮物。'],
  ['２８３プロのノウハウブック','283 製作的訣竅書'],['商品を選ぶ','選擇商品'],
  ['※営業は90日間完了しない場合、破棄されます。報酬や差し入れは返却されません。','※通告若超過 90 天仍未完成，將自動取消，獎勵與慰勞品均不會退還。'],
  ['プロデューサーさんのペースに合わせて\\n営業先を選んでくださいね～','製作人，請依自己的步調\\n選擇通告地點喔～'],
  ['プロデューサーさんのペースに合わせて','製作人，請依自己的步調'],
  ['営業先を選んでくださいね～','選擇通告地點喔～'],
  ['アドバンテージ', '優勢'],
  ['ノウハウレベル', '訣竅等級'],
  ['チェックした条件をすべて満たすノウハウが絞り込まれます', '僅顯示符合所有勾選條件的訣竅'],
  ['チェックした条件をすべて満たすアドバンテージが絞り込まれます', '僅顯示符合所有勾選條件的優勢'],
  ...Object.entries(${JSON.stringify(require('./common_tw.json'))}),
]);
// 排序選項以圖框名稱載入，多種圖集版本共用同一組按鈕名稱。
const localizedButtonCaches = new WeakSet();
const teamTutorialFrames = new Map([1,2,3,4].map(page=>['images/tips/poker_ready/00'+page+'.jpg',page]));
function drawLabel(ctx,text,x,y,width,size,outline=false) {
  ctx.font = size + 'px ' + TW_FONT_FAMILY;
  const measured = ctx.measureText(text).width;
  if (measured > width) ctx.font = (size * width / measured) + 'px ' + TW_FONT_FAMILY;
  if (outline) ctx.strokeText(text,x,y);
  ctx.fillText(text,x,y);
}
function installButtonFrames(pixi) {
  const Texture = pixi?.Texture;
  const cache = pixi?.utils?.TextureCache;
  if (!cache || typeof Texture?.fromCanvas !== 'function' || typeof Texture.addToCache !== 'function') return;
  if (localizedButtonCaches.has(cache)) return;
  localizedButtonCaches.add(cache);
  const workButtons = new Set(['business_select_button.png','user_business_unlock_button.png',
    'all_business_button.png','all_finish_button.png','business_finish_button.png']);
  const stageModeCards = new Map([
    ['poker_produce_button_base.png',['偶像培育','培育舞台偶像']],
    ['poker_produce_resume_button_base.png',['繼續培育','繼續培育目前的偶像']],
    ['poker_fes_button_base.png',['舞台演出','與舞台偶像一起挑戰更高排名']]
  ]);
  const effectBadges = new Map(Object.entries({
    add_chip:'＋技巧',add_chip_add_multiplier:'＋技巧／靈感',add_multiplier:'＋靈感',almighty:'萬用',
    change:'換牌',chip_multiplier:'×技巧',defense:'防禦',double_card:'雙重卡',hand:'牌型',
    hand_size:'手牌數',joker:'心得',mental:'精神',money:'經驗',multiply_base_multiplier:'×靈感',
    reactivate:'再次發動',reward_multiplier:'獎勵倍率',shop:'自主練習',special:'特殊',upgrade_card:'加成效果'
  }).map(([key,label])=>['card_effect_label_'+key+'.png',label]));
  // Normalized bounds of baked captions. The game's numbers and icons sit outside these areas.
  const stageCaptions = new Map();
  stageCaptions.set('screen_action_stage_effect_base.png',{
    size:[304,92],rows:[[28,24,60,15,'舞台效果','#fff',10]]
  });
  for (const [kind,label,color] of [
    ['vocal','聲樂課','#dd498c'],['dance','舞蹈課','#277fc7'],['visual','形象課','#de801c']
  ]) stageCaptions.set('action_'+kind+'_title.png',{
    bounds:[0,0,1,1],label,color,outline:'#fff',transparent:true,fontSize:31
  });
  stageCaptions.set('to_reflection_button.png',{
    bounds:[.14,.27,.72,.45],label:'技能回顧',color:'#514958',blendEdges:true,fontSize:21
  });
  stageCaptions.set('produce_top_btn_reflection.png',{reflectionNotebook:true});
  stageCaptions.set('produce_idol_detail_button.png',{
    size:[148,38],rows:[[9,4,99,29,'持有技能','#514958',18]]
  });
  stageCaptions.set('delete_passive_skill_check_box_base.png',{
    bounds:[.19,.12,.78,.76],label:'允許移除被動技能',color:'#306d9c',tabPattern:true,patternX:50,fontSize:18
  });
  for (const [key,label,color] of [
    ['deleted','已移除','#386dce'],['disabled_learn','無法習得','#737078'],
    ['lacking_sp','SP 不足','#ed3473'],['learned','已習得','#ed3473'],['locked','未解鎖','#ed3473']
  ]) stageCaptions.set('text_'+key+'.png',{bounds:[0,0,1,1],label,color,outline:'#fff',transparent:true,fontSize:20});
  for (const [key,label] of [['acquire','即將習得的技能'],['delete','將忘記的技能']]) {
    stageCaptions.set('title_'+key+'_skill.png',{size:[494,30],rows:[[26,2,218,26,label,'#fff',18]]});
  }
  for (const [id,top,icons] of [
    ['tab_1_on_lesson_work',173,[[40,205,23],[65,242,18]]],
    ['tab_2_on_lesson_work',59,[[39,91,23],[65,130,18]]],
    ['tab_1_off_lesson_work',0,[[27,27,22],[55,63,17]]],
    ['tab_2_off_lesson_work',0,[[27,27,22],[55,63,17]]]
  ]) stageCaptions.set(id+'.png',{lessonTab:true,top,icons});
  stageCaptions.set('conditions_base.png',{
    size:[256,66],rows:[[8,3,101,24,'參加條件','#fff',17]]
  });
  stageCaptions.set('recommendation_params_audition_content_base.png',{
    size:[672,283],rows:[[398,96,67,25,'難度','#fff',17],[34,197,106,35,'建議能力值','#fff',16]]
  });
  stageCaptions.set('audition_carousel_base_audition.png',{
    size:[873,406],rows:[[86,8,197,41,'試鏡','#fff',26]]
  });
  stageCaptions.set('produce_header_wing_base.png',{
    size:[849,64],rows:[[344,4,127,24,'距離粉絲目標還差','#615365',15],[566,28,87,27,'心情','#615365',16]]
  });
  stageCaptions.set('text_week_remaining.png',{
    bounds:[0,0,1,1],label:'剩下',color:'#fff',outline:'#615365',transparent:true,fontSize:18
  });
  stageCaptions.set('trouble_rate_base.png',{
    bounds:[.17,.245,.66,.165],label:'失誤率',color:'#fff',blendEdges:true,fontSize:16
  });
  stageCaptions.set('off_audition.png',{
    bounds:[.28,0,.72,1],label:'試鏡',color:'#fff',outline:'#e54c91',transparent:true,fontSize:28
  });
  stageCaptions.set('on_audition.png',{
    bounds:[.266,.38,.63,.22],label:'試鏡',color:'#fff',outline:'#e54c91',blendEdges:true,fontSize:28
  });
  ['聲樂課','舞蹈課','形象課','廣播錄音','座談活動','拍攝雜誌'].forEach((label,index)=>{
    for (const suffix of ['','_no_gauge']) {
      stageCaptions.set('action_table_action_button_'+(index+1)+suffix+'.png',{
        bounds:[.055,.49,.89,.18],label,color:'#fff',outline:['#c82d8c','#3964ad','#cc7415','#9540b8','#b54b38','#51863a'][index],
        blendEdges:true,fontSize:16
      });
    }
  });
  stageCaptions.set('support_skill_button.png',{
    bounds:[.08,.10,.84,.80],label:'支援技能',color:'#514958',blendEdges:true,fontSize:22
  });
  for (const [key,label,left,top,right,bottom] of [
    ['mission','活動任務',54,10,153,59],
    ['shop','舞台商店',61,10,150,59]
  ]) {
    stageCaptions.set('poker_top_'+key+'_button.png',{
      bounds:[left/168,top/70,(right-left)/168,(bottom-top)/70],
      label,color:'#fff',outline:'#21659c',blendEdges:true,fontSize:19
    });
  }
  stageCaptions.set('skip_button.png',{
    bounds:[5/70,36/70,60/70,24/70],label:'跳過',color:'#514958',fontSize:19
  });
  stageCaptions.set('skip_all_movie_button.png',{size:[70,70],rows:[
    [12,16,46,17,'全部影片','#fff',12],
    [5,36,60,24,'跳過','#514958',19]
  ]});
  for (const [kind,label,outline,start,end,width] of [
    ['produce','培育事件','#a32970',40,294,333],['idol','偶像事件','#77368b',53,263,318],
    ['support','支援事件','#196e9e',45,270,316]
  ]) {
    stageCaptions.set('event_type_'+kind+'.png',{
      bounds:[start/width,0,(end-start)/width,1],label,color:'#fff',outline,transparent:true,fontSize:30
    });
  }
  for (const [action,label,outline] of [
    ['produce','安排行程','#d34c98'],['rest','休息','#568cbb'],
    ['semi_final','準決賽','#d34c98'],['final','決賽','#d34c98']
  ]) {
    stageCaptions.set('produce_top_btn_text_'+action+'.png',{
      bounds:[0,0,1,1],label,color:'#fff',outline,transparent:true,fontSize:38
    });
  }
  for (const [action,label] of [['unit','隊伍'],['item','道具'],['option','選項']]) {
    stageCaptions.set('produce_top_btn_'+action+'.png',{
      bounds:[0,.68,1,.32],label,color:'#fff',outline:'#574e61',transparent:true,fontSize:18
    });
  }
  stageCaptions.set('deck_edit_chara_base.png',{size:[1106,354],rows:[
    [28,2,107,20,'培育偶像'],[477,2,106,20,'支援偶像'],[974,2,49,20,'嘉賓']
  ]});
  for (const locked of [false,true]) {
    const rows=[[92,6,73,17,'道具 1'],[92,91,73,17,'道具 2']];
    if (locked) rows.push([52,204,122,41,'持 283 通行證解鎖','#514b5a',12]);
    const name=locked?'produce_item_selected_base_monthly_passport_locked.png':'produce_item_selected_base.png';
    stageCaptions.set(name,{size:[180,256],rows});
  }
  stageCaptions.set('staff_tips.png',{size:[640,80],rows:[
    [99,4,528,22,'最多可攜帶兩件道具。','#514b5a',16],
    [99,26,528,22,'提高體力消耗倍率，就能獲得更多獎勵喔～','#514b5a',16]
  ]});
  stageCaptions.set('staff_tips_2.png',{size:[652,66],rows:[
    [108,3,536,23,'最多可攜帶兩件道具喔～','#514b5a',16],
    [108,26,536,24,'常用的道具可以標上星號，下次就更容易找到了。','#514b5a',16]
  ]});
  stageCaptions.set('stamina_change_base.png',{size:[220,70],rows:[[42,2,136,19,'體力消耗倍率']]});
  for (let number=1;number<=20;number++) {
    const filename='movie_'+String(number).padStart(2,'0')+'_button.png';
    stageCaptions.set(filename,{size:[228,38],bounds:[.145,.16,.83,.68],color:'#fff',
      label:'攻略影片 '+number+'（外部網站）',fontSize:15,gradient:true});
  }
  for (const [id,lines,top,bottom] of [
    [2007,['數字'],'#ef5154','#aa171c'],[2008,['字母'],'#ef5154','#aa171c'],
    [2009,['＋技巧'],'#f78739','#c14b0d'],[2010,['×技巧'],'#7fc948','#307817'],
    [2011,['＋靈感'],'#ed59b4','#ae207a'],[2012,['×靈感'],'#cc62e0','#821799'],
    [2013,['技巧','＋靈感'],'#e77f28','#ba298c'],[2014,['技巧','×靈感'],'#e77f28','#82209e'],
    [2015,['經驗'],'#ffdf54','#ca8c14'],[2016,['再次','發動'],'#3abdbb','#137e85'],
    [2018,['手牌數'],'#ac63e6','#6824ab'],[2019,['換牌'],'#368bcc','#195296'],
    [2020,['精神'],'#3abdbb','#137e85'],
    [2021,['加成','效果'],'#eb65bc','#b0257c'],[2022,['防禦'],'#3bb9e4','#1488b2'],
    [2023,['牌型'],'#4eb985','#16845a'],[2024,['自主','練習'],'#68c52b','#308709']
  ]) stageCaptions.set('poker_fes_deck_mark/icon/'+id+'.png',{disc:lines,top,bottom});
  // Keep the original card, position and skill symbols around each small caption.
  for (const [id,top,lines,color] of [
    ['mental_damage',30,['每回合','扣精神'],'#168dbb'],
    ...['luna','nova','sol','stellar'].map(position=>
      ['technique_decrease_every_turn_'+position,28,['每回合','扣技巧'],'#ce471e']),
    ['open_number_minus_1',0,['出牌','次數限制'],'#1677aa'],
    ['limit_sum_rank_30',0,['點數總和','上限'],'#793abc'],
    ['restrict_adding_sense_point',0,['靈感','無加分'],'#d33276'],
    ['restrict_adding_technique_points',0,['技巧','無加分'],'#d84b1f'],
    ['limit_stage_skill_use_2',29,['技能','限 2 次'],'#137caf'],
    ['disable_joker_every_turn_1',28,['每回合','禁用 1 心得'],'#2276ba'],
    ['draw_card_every_turn_fixed_3',32,['每回合抽 3 張'],'#147ca6']
  ]) stageCaptions.set('stage_effect_icon/'+id+'.png',{effectIcon:{top,lines,color}});
  for (const [key,label] of Object.entries({
    skill_panel:'技能',unique_skill:'持有技能',event:'事件',profile:'個人資料',skill_learned:'已習得技能'
  })) {
    const sizes=key==='skill_learned'?['']:key==='unique_skill'?['','_small']:['','_small','_6_col'];
    for (const suffix of sizes) for (const state of ['on','off']) {
      stageCaptions.set(key+'_'+state+suffix+'.png',{
        bounds:[.035,.16,.93,.67],label,
        color:state==='on'?'#fff':'#615365',tabPattern:true,fontSize:suffix==='_6_col'?14:17
      });
    }
  }
  for (const [key,label] of Object.entries({
    title_live_skill:'演出技能',title_live_skill_short:'演出技能',title_passive:'被動技能',
    title_passive_short:'被動技能',title_support_skill:'支援技能'
  })) stageCaptions.set(key+'.png',{bounds:[.13,.06,.74,.87],label,color:'#fff'});
  for (const [kind,label,color] of [
    ['box_gasha_event','培育','#ec5494'],['character_fan_ranking','排行榜','#f68244'],
    ['fes_limited_event','大師偶像祭','#9e7a34'],['fes_marathon','偶像祭','#b264e0'],
    ['fes_tower_event','巡演','#e644f0'],['joint_fes','對戰演唱會','#425cf2'],
    ['poker_produce_event','283 舞台','#788eff'],['produce_marathon','劇情','#429ef2'],
    ['special','特別',null],['training_event','訓練','#0ec0e6']
  ]) stageCaptions.set('event_type_'+kind+'.png',{badgeLabel:label,color,size:[95,20]});
  for (const [key,label] of Object.entries({
    base_acquire_date:'獲得時間',base_limit_date:'領取期限',base_received_date:'領取時間'
  })) stageCaptions.set(key+'.png',{badgeLabel:label,color:'#9c8ea0',size:[80,24]});
  // The four graphic layers bounce independently at fixed centre anchors. The season number has its own layer.
  ['舞','台','賽','季'].forEach((glyph,index)=>{
    stageCaptions.set('season_effect_text_'+(index+1)+'.png',{glyph,baselineOffset:[0,0,9,-1][index]});
  });
  function stageCaptionGroup(bounds,color,entries,transparent=false) {
    for (const [key,label] of Object.entries(entries)) {
      stageCaptions.set(key+'.png',{bounds,color,label,transparent});
    }
  }
  function gradientCaptions(bounds,color,entries,blendEdges=false) {
    for (const [key,label] of Object.entries(entries)) {
      stageCaptions.set(key+'.png',{bounds,color,label,gradient:true,blendEdges});
    }
  }
  gradientCaptions([.035,.15,.93,.70],'#514b5a',{
    deck_edit_bounus_button:'支援技能',unit_copy_button:'複製其他隊伍'
  });
  for (const group of ['footer_toggle','poker_option_setting']) {
    for (const [value,label] of [['on','開啟'],['off','關閉']]) {
      for (const selected of [false,true]) {
        const id=group+'_'+value+'_button'+(selected?'_on':'')+'.png';
        stageCaptions.set(id,{label,bounds:[.23,.18,.54,.64],color:selected?'#fff':'#615365',
          tabPattern:selected,patternX:16,fontSize:group==='footer_toggle'?18:24});
      }
    }
  }
  gradientCaptions([.075,.22,.85,.54],'#514b5a',{play_deck_button_white:'隊伍詳情'},true);
  gradientCaptions([.16,.1,.68,.79],'#514b5a',{to_idol_detail_button:'偶像詳情'},true);
  gradientCaptions([.10,.17,.80,.66],'#615365',{
    pickup_contents_pop_detail_button:'查看詳情',pickup_contents_pop_to_content_button:'前往活動'
  },true);
  gradientCaptions([.04,.23,.92,.54],'#fff',{to_mission_button:'前往任務'},true);
  for (const state of ['off','on']) {
    gradientCaptions([34/178,6/38,136/178,26/38],state==='on'?'#f439a3':'#615365',{
      ['unpossessed_only_button_'+state]:'只顯示未持有',
      ['possessed_only_button_'+state]:'只顯示已持有'
    },true);
  }
  gradientCaptions([.065,.12,.87,.76],'#fff',{
    poker_playing_cards_alphabet_label:'字母牌',poker_playing_cards_number_card_label:'數字牌'
  });
  for (const [id,label,color] of [
    ['poker_pop_activation_text.png','可發動','#007cc3'],
    ['poker_support_idol_icon_skill_charged_label.png','發動技能！','#176a99'],
    ['poker_blind_p_idol_detail_button.png','偶像詳情','#735e7b']
  ]) {
    const top = id === 'poker_blind_p_idol_detail_button.png' ? .64 : 0;
    stageCaptions.set(id,{bounds:[0,top,1,1-top],label,color,transparent:true,outline:'#fff'});
  }
  stageCaptionGroup([0,0,1,1],'#b95200',{no_products_available:'目前沒有可學習的心得'},true);
  stageCaptionGroup([0,0,1,1],'#216ca6',{unpossessed_card:'尚未持有任何心得'},true);
  stageCaptionGroup([0,0,1,1],'#584f60',{organization_text:'點選以編成隊伍'},true);
  stageCaptions.set('joker_slot_count_up_text.png',{
    bounds:[78/609,0,531/609,1],transparent:true,label:'心得持有上限提升',
    color:'#fff5b9',outline:'#8244a1',fontSize:56
  });
  stageCaptionGroup([.065,.09,.87,.82],'#fff',{attack_setting_label:'挑戰成員',defense_setting_label:'防守成員'});
  for (const state of ['off','on']) {
    const entries = {};
    for (const [key,label] of Object.entries({recommend:'推薦編成',vocal:'歌唱編成',dance:'舞蹈編成',visual:'視覺編成'})) {
      entries['poker_pop_'+key+'_'+state+'_button'] = label;
    }
    gradientCaptions([.075,.26,.85,.48],state === 'on' ? '#ec378d' : '#514b5a',entries,true);
  }
  stageCaptions.set('shop_purchase_container_base.png',{
    size:[444,442],rows:[[46,13,113,36,'學習心得','#bb5700',21]]
  });
  stageCaptions.set('shop_possession_and_sale_base.png',{
    size:[583,384],rows:[[37,28,100,36,'持有心得','#347aba',21],[363,47,52,18,'持有數', '#fff',14]]
  });
  stageCaptions.set('produce_resume_pop_content_base.png',{
    size:[462,359],rows:[[151,158,160,23,'目前培育劇本','#fff',16],[107,247,248,23,'使用中的培育道具','#fff',16]]
  });
  stageCaptions.set('p_level_base.png',{
    size:[301,70],rows:[[46,11,72,23,'製作人等級','#fff',13]]
  });
  stageCaptions.set('p_desk_beginner_mission_base.png',{
    size:[230,94],rows:[[54,64,131,21,'新手任務','#437b4f',19]]
  });
  stageCaptions.set('p_desk_wing_mission_base.png',{
    size:[250,155],rows:[[50,122,198,25,'W.I.N.G. 攻略任務','#365c99',19]]
  });
  stageCaptions.set('p_desk_true_end_mission_base.png',{
    size:[225,97],rows:[[58,63,121,24,'True End 研修','#684981',17]]
  });
  stageCaptions.set('p_desk_shop_description.png',{
    size:[710,50],rows:[[72,5,566,34,'提升製作人等級即可解鎖更多商品','#fff',21]]
  });
  for (const [id,label,outline] of [
    ['resume_button.png','繼續','#a42a6e'],['terminate_cancel_button.png','結束','#19618f'],
    ['to_produce_button.png','前往培育','#a42a6e']
  ]) stageCaptions.set(id,{bounds:[.24,.23,.52,.55],label,color:'#fff',outline,blendEdges:true,fontSize:27});
  function restoreButtonFace(ctx,x,y,w,h) {
    // Interpolate the original four edges to retain both the vertical gradient and the central glow.
    const patch=ctx.getImageData(x-1,y-1,w+2,h+2);
    const pixels=patch.data, stride=(w+2)*4, bottom=(h+1)*stride, right=(w+1)*4;
    for (let row=1;row<=h;row++) {
      const v=row/(h+1), offset=row*stride;
      for (let col=1;col<=w;col++) {
        const u=col/(w+1), pos=col*4;
        for (let c=0;c<3;c++) {
          const topEdge=pixels[pos+c]-(1-u)*pixels[c]-u*pixels[right+c];
          const bottomEdge=pixels[bottom+pos+c]-(1-u)*pixels[bottom+c]-u*pixels[bottom+right+c];
          pixels[offset+pos+c]=(1-u)*pixels[offset+c]+u*pixels[offset+right+c]+(1-v)*topEdge+v*bottomEdge;
        }
      }
    }
    ctx.putImageData(patch,x-1,y-1);
  }
  // Half-width of each original caption including its outline on the 168 x 70 dialog buttons.
  const dialogCaptionWidths=new Map(Object.entries({
    append:48,back:24,buy_jewel:58,cancel:54,change:48,clear:34,clear_setting:73,
    close:34,decide:28,decision:28,ok:24,recovery:48,reset:45,resume:28,
    save:28,terminate:28,transfer:48
  }).map(([key,halfWidth])=>['poker_pop_'+key+'_button.png',halfWidth]));
  // These deck and navigation buttons reuse the same 168 × 70 pink face.
  for (const id of ['poker_deck_edit_decision_button.png','poker_pop_select_button.png',
    'poker_pop_use_button.png','poker_next_button.png']) dialogCaptionWidths.set(id,28);
  dialogCaptionWidths.set('poker_pop_start_produce_button.png',65);
  // Only the caption on the pink tab is opaque. Keep the transparent selection frame intact.
  stageCaptionGroup([43/136,161/182,50/136,17/182],'#fff',{poker_pop_card_custom_select_frame:'已選取'});
  stageCaptionGroup([16/69,76/89,37/69,11/89],'#fff',{poker_pop_suit_select_frame:'已選取'});
  stageCaptionGroup([30/834,24/72,54/834,24/72],'#534963',{poker_pop_card_custom_info_base:'詳情'});
  stageCaptionGroup([.10,.23,.80,.54],'#fff',{
    already_acted_button:'已行動',poker_pop_back_to_home_button:'返回首頁',poker_pop_skip_end_button:'放棄',
    poker_lesson_start_button:'開始課程',poker_live_start_button:'開始演出',free_time_act_button:'開始行程',
    poker_go_to_additional_business_button:'前往追加通告',poker_go_to_business_button:'前往通告',
    leave_shop_button:'結束自主練習',play_deck_button_blue:'隊伍詳情',go_to_shop_button:'前往自主練習',
    shop_skip_button:'跳過'
  });
  stageCaptionGroup([.09,.18,.82,.64],'#514b5a',{poker_play_deck_button:'隊伍詳情',
    poker_produce_go_to_home_button:'放棄並返回首頁',poker_produce_option_button:'設定',poker_pass_button:'略過'});
  stageCaptionGroup([.09,.22,.82,.56],'#514b5a',{
    btn_twitter_profile:'連結 X 帳號',btn_twitter_profile_on:'連結 X 帳號'});
  stageCaptionGroup([.096,.08,.765,.62],'#fff',{foil_layer_title:'顯示閃卡特效'});
  stageCaptionGroup([.09,.12,.82,.40],'#fff',{poker_change_stage_effect_button:'變更舞台效果',
    poker_shop_purchase_button:'學習',poker_shop_sale_button:'忘記',shop_reload_button:'重新整理'});
  stageCaptionGroup([.07,.24,.47,.50],'#fff',{poker_select_card_layer_append_button:'加入',
    poker_select_card_layer_delete_button:'移除'});
  stageCaptionGroup([.045,.75,.91,.20],'#fff',{action_free_time_add_card_button:'加入相片卡',
    action_free_time_business_button:'通告',action_free_time_remove_card_button:'移除相片卡',
    action_free_time_rest_button:'休息'});
  stageCaptionGroup([0,0,1,1],'#fff',{action_damage_label:'傷害值',action_reward_label:'獎勵'},true);
  stageCaptionGroup([0,0,1,1],'#756879',{action_free_time_title:'選擇行程'},true);
  stageCaptionGroup([.12,.08,.76,.75],'#fff',{
    shop_action_note_title:'消耗經驗，在自主練習中學習心得。',
    lesson_action_note_title:'選擇想上的課程。',
    boss_action_note_title:'這場舞台演出有特殊規則，來挑戰吧！'
  });
  stageCaptionGroup([.10,.16,.80,.48],'#fff',{poker_blind_action_tutorial_balloon:'推薦類型！'});
  stageCaptions.set('poker_deck_edit_tutorial_balloon.png',{
    bounds:[13/315,6/55,288/315,26/55],label:'不知道怎麼選？試試「自動編成」！',
    color:'#fff',fontSize:18,tabPattern:true,patternX:298
  });
  stageCaptionGroup([19/124,14/58,76/124,25/58],'#615569',{
    poker_boss_blind_select_effect_info_base:'效果詳情'
  });
  stageCaptions.set('poker_fes_deck_possession_release_btn.png',{
    bounds:[12/134,7/42,110/134,26/42],label:'擴充持有欄位',
    color:'#fff',outline:'#a85a0b',fontSize:16,tabPattern:true,patternX:9
  });
  stageCaptionGroup([.18,.02,.67,.20],'#477dc3',{season_base:'賽季'});
  stageCaptionGroup([.09,.27,.82,.27],'#fff47e',{poker_stage_objective_display_base:'挑戰舞台目標！'});
  stageCaptionGroup([.012,.016,.22,.23],'#fff',{action_stage_effect_base:'舞台效果'});
  for (const [kind,activity] of [['lesson','課程'],['stage','舞台']]) {
    for (const success of [false,true]) {
      const result=success?(kind==='stage'?'大成功':'成功'):(kind==='stage'?'成功':'結束');
      const stamp={lines:[activity,result],color:kind==='lesson'&&!success?'#317cee':'#dc472d'};
      stageCaptions.set('blind_result_effect_stamp_'+kind+'_'+(success?'success':'fail')+'_text.png',{stamp});
      stageCaptions.set('action_'+kind+'_'+(success?'success':'failed')+'_stamp.png',{
        stamp,seal:true
      });
    }
  }
  stageCaptions.set('poker_additional_business_occurred_pop_base.png',{
    size:[590,498],rows:[
      [110,17,370,64,'有追加通告！','#734619',34],
      [341,217,107,32,'所需精神','#574e60',16],
      [341,274,107,32,'額外經驗','#574e60',16]
    ]
  });
  stageCaptionGroup([.085,.12,.83,.76],'#fff',{
    business_mental_label_base:'消耗精神',business_money_label_base:'獲得經驗'
  });
  stageCaptionGroup([.075,.16,.85,.68],'#fff',{poker_show_idol_deck_button:'舞台偶像誕生'});
  for (const [id,label] of Object.entries({
    poker_pause_dialog_parameter_tab_button:'基礎能力值',
    poker_pause_dialog_skill_tab_button:'技能',poker_pause_dialog_stage_tab_button:'舞台',
    poker_fes_match_pause_stage_idol_tab_button:'培育偶像',
    poker_fes_match_pause_support_idol_tab_button:'支援偶像',
    poker_blind_rank_sort_button:'點數',poker_blind_suit_sort_button:'位置'
  })) {
    const sort = id.startsWith('poker_blind_');
    for (const selected of [false,true]) {
      stageCaptions.set(id+(selected?'_on.png':'_off.png'),{
        bounds:sort?[.09,.15,.82,.70]:[.04,.16,.92,.69],
        color:selected!==sort?'#fff':'#514b5a',label
      });
    }
  }
  stageCaptionGroup([.11,.20,.78,.60],'#fff',{
    poker_fes_match_pause_skip_all_button:'全部跳過',poker_fes_match_pause_resume_button:'繼續演出'
  });
  stageCaptionGroup([.13,.10,.74,.80],'#fff',{poker_fes_match_pause_skip_round_button:'下一個舞台'});
  stageCaptionGroup([.16,0,.68,1],'#fff',{poker_fes_match_pause_activated_label:'生效中'});
  stageCaptionGroup([.095,.24,.46,.52],'#fff',{
    poker_blind_change_button:'換牌',poker_blind_open_button:'出牌'
  });
  stageCaptionGroup([.23,.28,.54,.45],'#fff',{poker_blind_strong_play_applied_mult_label:'專注狀態 ×1.5'});
  stageCaptionGroup([.12,.28,.76,.45],'#fff',{poker_blind_strong_play_unused_label:'尚未使用專注'});
  stageCaptionGroup([.067,.15,.51,.71],'#fff',{poker_blind_strong_play_open_button_base:'出牌'});
  stageCaptions.set('poker_pause_tips_button.png',{
    bounds:[58/224,14/70,95/224,37/70],label:'提示',fontSize:26,
    color:'#138020',outline:'#fff'
  });
  gradientCaptions([.08,.24,.84,.52],'#514b5a',{
    poker_fes_defense_setting_button:'防守隊伍',poker_fes_match_history_button:'演出紀錄',
    poker_fes_ranking_button:'演出排名',poker_fes_increase_button:'恢復次數',
    poker_fes_receive_keep_rewards_button:'領取獎勵',poker_fes_title_setting_clear_button:'卸下稱號'
  });
  gradientCaptions([.07,.26,.69,.45],'#514b5a',{poker_fes_update_list_button:'更換對手'});
  stageCaptionGroup([.095,.26,.81,.49],'#fff',{
    poker_fes_title_setting_decision_button:'使用此稱號',poker_pop_start_match_button:'挑戰演出'
  });
  for (const [type,label] of Object.entries({normal:'一般稱號',event:'活動稱號',special_training:'特訓稱號'})) {
    for (const state of ['on','off']) {
      stageCaptions.set('poker_fes_title_setting_tab_'+type+'_button_'+state+'.png',{
        bounds:[.316,.26,.627,.49],color:state==='on'?'#ed2482':'#514b5a',label,gradient:true
      });
    }
  }
  gradientCaptions([.19,.22,.62,.56],'#514b5a',{achievement_button:'成就'});
  gradientCaptions([.14,.23,.72,.56],'#514b5a',{poker_bulk_select_button:'批次選取'},true);
  gradientCaptions([.10,.23,.80,.53],'#fff',{group_setting_button:'群組設定'},true);
  gradientCaptions([.32,.23,.58,.54],'#514b5a',{poker_info_switch_button:'切換資訊'},true);
  gradientCaptions([.20,.29,.60,.42],'#514b5a',{poker_active_button:'穿著中',poker_cloth_detail_button:'解鎖條件'},true);
  gradientCaptions([.32,.29,.36,.42],'#fff',{poker_cloth_change_button:'穿上'},true);
  gradientCaptions([.19,.27,.62,.44],'#514b5a',{active_button:'穿著中'},true);
  gradientCaptions([.12,.27,.76,.44],'#514b5a',{cloth_detail_button:'解鎖條件'},true);
  gradientCaptions([.28,.27,.44,.44],'#fff',{cloth_change_button:'穿上'},true);
  for (const state of ['off','on']) {
    const color = state === 'on' ? '#ed2482' : '#514b5a';
    gradientCaptions([.19,.23,.62,.52],color,{
      ['talk_button_'+state]:'對話',['commu_button_'+state]:'團體劇情'
    },true);
  }
  gradientCaptions([.055,.17,.89,.61],'#514b5a',{business_unit_commu_button:'通告團體劇情'},true);
  gradientCaptions([.12,.15,.76,.64],'#514b5a',{comp_reward_button:'收集獎勵'},true);
  gradientCaptions([.14,.22,.72,.55],'#fff',{reset_button:'重設',decision_button:'確定'},true);
  gradientCaptions([.20,.26,.60,.45],'#514b5a',{clear_button:'清除'},true);
  gradientCaptions([.18,.25,.64,.50],'#514b5a',{poker_achievements_l_button:'成就',poker_nickname_search_off_button:'篩選'},true);
  gradientCaptions([.06,.22,.88,.56],'#ec378d',{poker_nickname_search_on_button:'篩選中'},true);
  gradientCaptions([.315,.22,.61,.57],'#514b5a',{poker_deck_edit_idol_info_mode_change_button:'切換資訊'},true);
  gradientCaptions([.13,.23,.74,.54],'#514b5a',{poker_throw_button:'移除'},true);
  gradientCaptions([.23,.25,.54,.50],'#fff',{poker_transfer_button_blue:'移籍'},true);
  gradientCaptions([.14,.26,.72,.48],'#fff',{
    poker_pop_append_button:'新增',poker_pop_decide_button:'確定',
    poker_pop_save_button:'儲存',poker_support_idol_detail_skill_button:'發動技能'
  },true);
  gradientCaptions([.06,.23,.88,.54],'#514b5a',{inquiry_button_l:'聯絡客服'},true);
  gradientCaptions([.06,.23,.88,.54],'#fff',{to_title_button:'回到標題'},true);
  gradientCaptions([.065,.26,.87,.48],'#514b5a',{poker_pop_clear_setting_button:'還原預設'},true);
  gradientCaptions([.23,.18,.54,.64],'#514b5a',{poker_detail_button:'詳情'},true);
  gradientCaptions([.085,.15,.83,.70],'#514b5a',{
    poker_idol_detail_pop_correction_value_label:'修正值',poker_idol_detail_pop_skill_gauge_label:'充能進度'
  },true);
  stageCaptions.set('poker_idol_detail_pop_skill_base.png',{
    size:[423,31],rows:[[9,4,66,23,'技能','#fff',19]]
  });
  stageCaptions.set('icon_status_mental.png',{
    bounds:[.14,.18,.72,.64],label:'精神',color:'#fff',fontSize:10,gradient:true
  });
  stageCaptions.set('poker_idol_deck_result_achievement_base.png',{
    size:[230,123],rows:[[98,58,72,30,'成就','#ca370a',24]]
  });
  stageCaptions.set('label_hand.png',{size:[540,30],rows:[[249,2,42,26,'牌型','#fff',19]]});
  stageCaptions.set('bg_custom_select_frame.png',{size:[104,31],rows:[[42,12,44,17,'使用中','#fff',13]]});
  for (const state of ['on','off']) {
    gradientCaptions([.13,.18,.74,.66],state==='on'?'#fff':'#514b5a',{
      ['tab_lesson_bg_'+state]:'課程背景',['tab_concert_bg_'+state]:'舞台背景'
    },true);
  }
  stageCaptions.set('achievements_progress_base.png',{size:[738,108],rows:[[54,29,176,45,'成就進度','#97315b',27]]});
  for (const [index,color] of ['#c93c9e','#bb7223','#287ac0'].entries()) {
    stageCaptions.set('poker_deck_detail_group_'+(index+1)+'_base.png',{
      size:[126,54],rows:[[4,15,77,24,'群組 '+(index+1),color,16]]
    });
  }
  for (const [name,width,valid] of [['valid',81,true],['invalid',80,false]]) {
    stageCaptions.set('poker_fes_skill_'+name+'_label.png',{
      size:[width,16],rows:[[9,1,width-18,14,valid?'條件已達成':'條件未達成','#fff',12]]
    });
  }
  stageCaptions.set('poker_stage_idol_layer2_base.png',{
    size:[434,169],rows:[[182,38,86,16,'演出評分','#fff',13]]
  });
  stageCaptions.set('poker_deck_detail_playing_cards_base.png',{
    size:[320,60],rows:[[6,6,72,48,'牌庫','#fff',23]]
  });
  stageCaptions.set('poker_playing_cards_count_by_rank_base.png',{
    size:[125,406],rows:[[27,4,85,27,'各點數張數','#fff',16],
      [2,40,16,100,'字母牌','#fff',14,true],[2,240,16,69,'數字牌','#fff',14,true]]
  });
  stageCaptions.set('poker_fes_deck_detail_playing_cards_base.png',{
    size:[399,60],rows:[[6,6,72,48,'牌庫','#fff',23],[143,10,36,16,'張數','#fff',13],
      [252,10,77,16,'最常打出的牌型','#fff',12]]
  });
  stageCaptions.set('poker_fes_match_result_final_score_base.png',{
    size:[823,79],rows:[
      [23,6,144,22,'我方最終分數','#fff',16],
      [298,6,144,22,'對手最終分數','#fff',16],
      [566,6,175,22,'每小時獲得的演出代幣','#fff',15]
    ]
  });
  for (const stage of [1,2,3]) {
    stageCaptions.set('poker_fes_match_result_party_base_'+stage+'.png',{
      size:[1003,104],rows:[[10,8,108,24,'第 '+stage+' 場演出','#fff',17]]
    });
  }
  for (const id of ['idol_count_base.png','poker_idol_count_base.png']) {
    stageCaptions.set(id,{
      size:[270,40],rows:[[16,10,133,20,'符合條件的偶像','#fff',15]]
    });
  }
  stageCaptions.set('knowhow_book_count_base.png',{
    size:[270,40],rows:[[16,10,163,20,'符合條件的訣竅書','#fff',15]]
  });
  stageCaptions.set('group_setting_deck_base.png',{
    size:[820,112],rows:[
      [546,15,74,22,'群組 1','#de55a8',15],
      [638,15,75,22,'群組 2','#c58300',15],
      [732,15,74,22,'群組 3','#407fb6',15]
    ]
  });
  stageCaptions.set('poker_fes_layer_base.png',{
    size:[294,99],rows:[[8,42,81,22,'最常用牌型','#fff',14],[7,77,42,20,'張數','#fff',15]]
  });
  stageCaptions.set('attack_deck_setting_dialog_base.png',{
    size:[1136,635],rows:[
      [78,542,268,40,'挑戰成員','#706573',27],
      [846,546,151,28,'剩餘演出次數','#706573',19]
    ]
  });
  stageCaptions.set('season_round_turn_genre_base.png',{
    size:[1044,48],rows:[0,1,2].map(index=>[
      3+348*index,11,43,26,'第'+(index+1)+'場','#fff',14
    ])
  });
  stageCaptions.set('poker_fes_defense_deck_idol_base_1row.png',{
    size:[1116,635],rows:[[125,543,247,42,'防守成員','#706573',27]]
  });
  stageCaptions.set('poker_fes_deck_container_blank.png',{
    size:[420,129],rows:[[130,50,159,31,'點擊編成','#615365',19]]
  });
  stageCaptions.set('poker_fes_deck_container_base.png',{
    size:[420,132],rows:[[125,55,54,23,'最常用牌型','#fff',11],[124,93,74,22,'心得資訊','#fff',15]]
  });
  stageCaptions.set('poker_deck_detail_pop_stage_idol_base.png',{
    size:[459,166],rows:[[6,3,144,21,'舞台偶像','#fff',17],[326,122,55,22,'心得數','#fff',15]]
  });
  stageCaptions.set('poker_deck_detail_pop_support_idol_base.png',{
    size:[459,128],rows:[[6,2,144,22,'支援偶像','#fff',17]]
  });
  stageCaptions.set('hands_and_deck_count_base.png',{
    size:[434,26],rows:[[6,3,55,20,'最常用牌型','#fff',11],[292,3,39,20,'張數','#fff',14]]
  });
  stageCaptions.set('poker_fes_binder_base.png',{
    size:[1126,563],rows:[[453,36,418,31,'請選擇這場演出的挑戰對手','#55495b',21]]
  });
  stageCaptions.set('poker_fes_player_info_base.png',{
    size:[364,332],rows:[
      [10,149,134,27,'演出總評價','#5188b1',18],
      [27,212,106,21,'排名維持獎勵','#fff',16],
      [34,257,104,22,'可領取','#fff',16],
      [23,307,116,24,'剩餘演出次數','#fff',16]
    ]
  });
  stageCaptions.set('poker_fes_rival_candidate_base.png',{
    size:[195,446],rows:[
      [28,294,140,25,'演出總評價','#685871',17],
      [17,373,80,19,'最常用牌型','#fff',15],
      [16,407,81,20,'相片卡張數','#fff',15]
    ]
  });
  stageCaptions.set('poker_fes_season_banner_base.png',{
    size:[286,53],rows:[[13,9,61,36,'賽季期間','#fff',14],[231,17,41,21,'截止','#fff',16]]
  });
  stageCaptions.set('rank_down_label_number_rank_unit.png',{
    bounds:[0,0,1,1],transparent:true,label:'名',color:'#e0fcff',outline:'#478ce5',fontSize:40
  });
  stageCaptions.set('poker_blind_result_stamp_failed.png',{endStamp:true});
  stageCaptions.set('fes_ranking_record_ranking_base_common.png',{
    size:[190,118],rows:[[151,47,31,29,'名','#fff',20]]
  });
  for (const [rank,bounds,color] of [
    ['1st',[84,51,58,55],'#ffdf58'],
    ['2nd',[98,44,51,51],'#f5f6ff'],
    ['3rd',[99,43,51,52],'#ffcf91']
  ]) {
    stageCaptions.set('poker_fes_ranking_record_base_'+rank+'.png',{
      size:[189,118],rankUnit:true,rows:[[...bounds,'名',color,32]]
    });
  }
  stageCaptions.set('fes_ranking_record_ranking_base_out_of_ranking.png',{
    size:[190,118],rows:[[18,36,159,47,'未上榜','#fff',33]]
  });
  stageCaptions.set('poker_fes_no_ranking.png',{
    size:[319,64],rows:[[69,9,185,49,'未上榜','#286eb7',33]]
  });
  stageCaptions.set('poker_fes_ranking_season_base.png',{
    size:[368,34],rows:[[32,4,136,26,'賽季期間','#fff',18]]
  });
  stageCaptions.set('poker_fes_ranking_hands_base.png',{
    size:[66,19],rows:[[7,2,52,15,'最常用牌型','#fff',12]]
  });
  stageCaptions.set('poker_fes_ranking_unit_num_base.png',{
    size:[52,19],rows:[[8,2,36,15,'張數','#fff',13]]
  });
  for (const [suffix,color] of [['','#514b5a'],['_selected','#ec378d']]) {
    gradientCaptions([.08,.23,.84,.54],color,{
      ['poker_fes_ranking_top100_button'+suffix]:'前 100 名',
      ['poker_fes_ranking_user_button'+suffix]:'我的排名'
    },true);
  }
  for (const [suffix,color] of [['','#514b5a'],['_selected','#ec378d']]) {
    const albumTabs={
      game_event_button:'活動',special_event_button:'特別篇',idol_album_button:'偶像',
      fes_match_honor_news_button:'專題報導',group_tab_collaboration_right_button:'聯動',
      group_tab_normal_left_button:'一般',group_tab_others_center_button:'其他',group_tab_others_right_button:'其他'
    };
    for (const [name,label] of Object.entries(albumTabs)) {
      gradientCaptions([.055,.22,.89,.56],color,{[name+suffix]:label},true);
    }
  }
  for (const width of [184,214]) {
    stageCaptions.set(width===184?'commu_open_label.png':'commu_open_label_l.png',{
      size:[width,24],rows:[[8,3,width-16,18,'劇情限時開放']]
    });
  }
  stageCaptions.set('liberation_count.png',{size:[147,24],rows:[[8,3,59,18,'已解鎖']]});
  gradientCaptions([.085,.16,.83,.68],'#514b5a',{
    all_on_button:'全部開啟',all_off_button:'全部關閉',btn_detail:'詳情',unlock_condition_button:'解鎖條件'
  },true);
  gradientCaptions([.045,.17,.91,.65],'#514b5a',{play_at_home_off_button:'首頁播放：關'},true);
  gradientCaptions([.045,.17,.91,.65],'#ec378d',{play_at_home_on_button:'首頁播放：開'},true);
  gradientCaptions([.22,.16,.72,.68],'#514b5a',{
    play_effect_button:'播放演出',continuous_playback_button:'連續播放'
  },true);
  gradientCaptions([.035,.24,.93,.52],'#fff',{play_gasha_button:'轉蛋演出',play_memory_button:'回憶演出'},true);
  stageCaptions.set('idol_album_costume_list_badge_lock.png',{size:[85,20],rows:[[24,2,53,16,'未解鎖']]});
  gradientCaptions([.045,.25,.91,.48],'#514b5a',{
    auto_select_button:'自動編成',cooking_button:'製作慰勞品',select_idol_reset_button:'清空隊伍'
  },true);
  gradientCaptions([.05,.20,.90,.54],'#514b5a',{work_activity_idol_leave_button:'移除'},true);
  gradientCaptions([.12,.24,.76,.53],'#fff',{work_start_button:'開始通告'},true);
  gradientCaptions([.09,.22,.82,.55],'#fff',{sale_retry_button:'再排通告'},true);
  gradientCaptions([.25,.22,.50,.55],'#514b5a',{sale_ok_button:'確定'},true);
  gradientCaptions([.17,.15,.66,.70],'#514b5a',{sale_idol_detail_button:'詳情'},true);
  stageCaptions.set('sales_score_base.png',{
    size:[1050,460],rows:[
      [581,28,176,30,'獲得的總經驗值','#5e5365',19],
      [581,70,176,30,'新增粉絲總數','#5e5365',19]
    ]
  });
  stageCaptionGroup([.16,0,.68,1],'#0876a5',{sale_skill_get_icon:'學會技能'},true);
  stageCaptionGroup([.12,0,.76,1],'#0876a5',{sale_skill_lv_up:'技能升級'},true);
  stageCaptionGroup([0,0,1,1],'#358b25',{sales_result_title:'通告報告'},true);
  stageCaptionGroup([.17,0,.66,1],'#fff',{touch_to_next:'點一下繼續'});
  stageCaptions.set('present__ribbon.png',{ribbon:'粉絲送來的禮物'});
  stageCaptions.set('create_button.png',{
    size:[148,70],rows:[[40,19,68,32,'製作','#fff',23]]
  });
  stageCaptions.set('create_item_inner_base.png',{
    size:[848,426],rows:[
      [24,31,302,26,'消耗體力即可製作','#514b5a',19],
      [24,57,302,28,'手作慰勞品。','#514b5a',19],
      [34,117,110,20,'所需體力'],[34,269,110,20,'手作慰勞品'],
      [389,25,72,20,'體力']
    ]
  });
  stageCaptions.set('create_item_result_inner_base.png',{
    size:[450,188],rows:['持有數量','體力','恢復汽水 30','恢復汽水 60','恢復汽水 100']
      .map((label,index)=>[28,12+35*index,151,22,label])
  });
  stageCaptions.set('work_start_dialog_inner_base.png',{
    size:[640,296],rows:[
      [91,2,100,20,'通告地點'],[91,36,100,20,'所需時間'],[85,70,111,20,'持有慰勞品'],
      [91,104,100,20,'加成'],[15,145,110,22,'參加偶像']
    ]
  });
  stageCaptions.set('motivation_item_container_base.png',{
    size:[522,422],rows:[
      [108,12,354,20,'通告時的幹勁加成越高，','#574e60',17],
      [108,32,354,22,'能拿到的獎勵就越多喔♪','#574e60',17],
      [41,243,168,20,'幹勁加成']
    ]
  });
  gradientCaptions([.06,.27,.88,.45],'#514b5a',{level_reward_button:'等級獎勵'},true);
  stageCaptionGroup([.075,.11,.37,.75],'#fff',{commu_liberation_count:'已解鎖'});
  stageCaptionGroup([.14,.13,.72,.74],'#fff',{base_cloth:'服裝'});
  stageCaptionGroup([.04,.12,.92,.76],'#fff',{skin_change_concert_costume_title:'演出服裝',skin_change_plain_costume_title:'便服'});
  for (const [suffix,color] of [['','#514b5a'],['_on','#ed2482']]) {
    for (const [key,label] of Object.entries({idol:'培育偶像',support_idol:'支援偶像'})) {
      stageCaptions.set('poker_'+key+'_button'+suffix+'.png',{
        bounds:[.09,.16,.82,.68],color,label,idolTab:true,fontSize:20
      });
    }
  }
  for (const [suffix,color] of [['','#514b5a'],['_on','#ed2482']]) {
    for (const [key,label] of Object.entries({all:'全部',group_1:'群組 1',group_2:'群組 2',group_3:'群組 3'})) {
      gradientCaptions([.15,.28,.70,.44],color,{['poker_fes_deck_'+key+'_button'+suffix]:label},true);
    }
    const state=suffix || '_off';
    gradientCaptions([.326,.24,.60,.53],color,{
      ['poker_lock_mode_button'+state]:'批次鎖定',['poker_trade_mode_button'+state]:'批次移籍'
    });
  }
  const stageHeadings = new Map(Object.entries({
    joker_title_label:'已習得的心得',p_idol_skill_title_label:'培育偶像持有技能',
    s_idol_skill_title_label:'支援偶像持有技能',poker_fes_match_pause_end_skill_title:'演出技能',
    poker_fes_match_pause_skill_title:'隊長舞台技能',poker_fes_match_pause_support_skill_title:'主動舞台技能'
  }).map(([key,text])=>[key+'.png',text]));
  const centeredLabels = new Map([
    ['poker_support_idol_detail_pop_correction_value_label.png','#514b5a'],
    ['next_button.png','#fff'],['growth_info_button.png','#514b5a'],
    ['possession_release_btn.png','#fff'],
    ['mini_game_portal_profile_button.png','#514b5a'],
  ]);
  const homeCaptions = new Map([
    ['poker_deck_edit_card_change_button.png','牌面設計'],['poker_deck_edit_cloth_button.png','更換服裝'],
    ['common_menu_notice_button.png','公告'],
    ['common_menu_present_button.png','禮物'],
    ['common_menu_shop_button.png','商店'],
    ['common_menu_mission_button.png','任務'],
    ['common_menu_gasha_button.png','轉蛋'],
    ['common_menu_idol_button.png','偶像'],
    ['common_menu_work_activity_button.png','工作'],
    ['common_menu_work_activity_button_active.png','工作'],
    ['my_page_work_activity_button.png','工作'],
    ['my_page_work_activity_button_active.png','工作'],
    ['my_page_grade_rehearsal_button.png','分級賽／彩排'],
    ['joint_fes_mission_button.png','任務'],['joint_fes_trophy_button.png','獎盃'],
    ['joint_fes_bonus_button.png','加成'],
  ]);
  const labels = new Map([
    ['stage_effect_random_icon.png','隨機'],
    ['sort_order_asc_button.png', '▲ 遞增'], ['sort_order_desc_button.png', '▼ 遞減'],
    ['foil_book_button.png', '閃卡圖鑑'],
    ['close_button.png','關閉'],
    ['all_receive_button.png','全部領取'],['receive_button.png','領取'],
    ['btn_all_receive.png','全部領取'],['btn_receive.png','領取'],
    ['received_button_off.png','已領取'],['received_button_on.png','已領取'],
    ['unreceived_button_off.png','未領取'],['unreceived_button_on.png','未領取'],
    ['merchandise_trade_button.png','兌換'],
    ['vip_point_purchase_short_button.png','購買 VIP 點數'],
    ['purchase_vip_point_button.png','購買 VIP 點數'],
    ['battle_pass_stamp_card_button.png','累計購買集章'],
    ['battle_pass_mission_reward_button.png','任務獎勵'],
    ['mini_game_portal_profile_button.png','查看個人資料'],
    ['p_level_reward_button.png','獎勵'],['p_desk_go_to_album_button.png','前往相簿'],
    ['p_desk_video_play_button.png','播放影片'],['costume_detail_button.png','服裝詳情'],
    ['release_condition_button.png','解鎖條件'],
    ['filter_off_button.png','篩選'],['filter_on_button.png','篩選'],
    ['costume_live_off.png','演出服'],['costume_live_on.png','演出服'],
    ['costume_off.png','私服'],['costume_on.png','私服'],
    ['growth_info_button.png','成長詳情'],['auto_produce_button.png','自動培育'],
    ['next_button.png','下一步'],['start_produce_button.png','開始培育'],
    ['info_change_button.png','切換資訊'],['skill_panel_button.png','技能面板'],
    ['ex_skill_button.png','Ex 技能'],['support_skill_off_button.png','支援技能'],
    ['support_skill_on_button.png','支援技能'],['special_mission_button.png','特別任務'],
    ['to_evolution_button.png','前往特訓'],['training_start_button.png','開始訓練'],
    ['evolution_start_button.png','開始特訓'],
    ['fes_idol_limit_release_button.png','擴充偶像欄位'],
    ['know_how_book_limit_release_button.png','擴充手冊欄位'],
    ['possession_release_btn.png','擴充持有欄位'],['preset_button.png','預設組合'],
    ['inquiry_button.png','聯絡客服'],['pickupcontents_button.png','精選內容'],
    ['joint_fes_unit_button.png','對戰隊伍編成'],['joint_fes_facility_button.png','設施一覽'],
    ['joint_fes_shop_button.png','商店'],['joint_fes_ranking_detail_button.png','排行榜'],
    ['joint_fes_skip_s_button.png','跳過'],['touch_balloon.png','點選區域以選擇關卡'],
    ['how_to_play_button.png','玩法說明'],['joint_fes_facility_items_button.png','設施道具'],
    ['produce_teaching_hint_setting_button_on.png','教學設定'],
    ['btn_produce_area_tips.png','培育攻略'],['produce_kind_tab_base.png','培育類型'],
    ['fast_button_4_off.png','快轉 ×4'],['fast_button_4_on.png','快轉 ×4'],
    ['fast_button_2_off.png','快轉 ×2'],['fast_button_2_on.png','快轉 ×2'],
    ['auto_button_off.png','自動'],['auto_button_on.png','自動'],
    ['skip_to_select_track_button.png','跳至選項'],
    ['detail_button.png','詳情'],['to_event_shop_button.png','前往活動商店'],
    ['specified_commercial_transactions_law_wide_button.png','特定商業交易法資訊'],
    ['act_on_settlement_wide_button.png','資金結算法資訊'],
    ['gasha_history_button.png','轉蛋紀錄'],
    ['payment_limitation_button.png','付款限額'],
    ['buy_button.png','購買'],['buy_jewel_button.png','購買寶石'],
    ['text_jewel.png','持有羽翼寶石'],['text_jewel_tiny.png','持有羽翼寶石'],
    ['gasha_button_limited_billed_jewel_text.png','限用付費寶石'],
    ['cancel_button.png','取消'],['ok_button.png','確定'],
    ['btn_sound_setting.png','音量設定'],
    ['btn_produce_setting.png','培育設定'],
    ['btn_home_setting.png','首頁設定'],
    ['btn_foil_setting.png','閃卡設定'],
    ['btn_fes_tours_setting.png','偶像祭巡演設定'],
    ['btn_push_notification.png','推播通知'],
    ['btn_clear_setting.png','還原預設值'],
    ['btn_enter_setting.png','儲存'],
    ['talk_commu_button.png','對話／交流'],
    ['business_select_button.png','選擇通告地點'],
    ['user_business_unlock_button.png','解鎖通告欄位'],
    ['cooking_button_s.png','製作慰勞品'],
    ['all_business_button.png','批次安排通告'],
    ['all_finish_button.png','批次完成'],
    ['business_finish_button.png','完成通告'],
    ['base_compensation.png','獎勵'],
    ['base_beginner_mission_count.png','已完成任務'],
    ['base_mission_count.png','已完成任務'],
    ['to_beginner_mission.png','前往新手任務'],
    ['to_special_training_button.png','前往特訓'],
    ['to_training_button.png','前往訓練'],
    ['to_unit_button.png','前往隊伍編成'],
    ['to_fes_button.png','前往偶像祭'],
    ['my_page_campaign_badge_limited_time_gasha.png','限時轉蛋'],
    ['common_menu_button.png','選單'],
    ['common_menu_produce_button_produce_text.png','培育'],
    ['common_menu_produce_button_resume_text.png','繼續培育'],
    ['common_menu_produce_button_auto_resume_text.png','繼續自動培育'],
    ['balloon_beginner_mission_badge.png','新手任務'],
    ['balloon_wing_mission_badge.png','W.I.N.G. 任務'],
    ['common_menu_72hour_sale_text.png','72 小時限定'],
    ['common_menu_p_desk_mini_game_button.png','製作人辦公桌／小遊戲'],
    ['my_page_fes_button.png','偶像祭'],
    ['my_page_joint_fes_button.png','對戰演唱會'],
    ['common_menu_poker_home_button_produce_text.png','283 舞台'],
    ['my_page_mini_game_button.png','小遊戲'],
    ['my_page_p_desk_button.png','製作人辦公桌'],
    ['common_menu_produce_start_button.png','開始培育'],
    ['common_menu_produce_resume_button.png','繼續培育'],
    ['common_menu_produce_auto_resume_button.png','繼續自動培育'],
    ['common_menu_jewel_sale_text.png','寶石特惠'],
    ['common_menu_jewel_set_text.png','寶石套組'],
    ['my_page_campaign_badge_free_gasha.png','每日免費轉蛋'],
    ['my_page_campaign_badge_higher_training_success_rate.png','超成功率提升'],
    ['my_page_campaign_badge_training_success_rate.png','大成功率提升'],
    ['common_menu_campaign_badge_higher_training_success_rate.png','超成功率提升'],
    ['common_menu_campaign_badge_training_success_rate.png','大成功率提升'],
  ]);
  for (const [suffix,label] of Object.entries({
    drop_up:'掉落率提升', stamina_halving:'體力減半', trust_point_up:'信賴度加成',
    drop_and_trust_point_up:'掉落率與信賴度提升', helper_staff_appearance_rate_up:'葉月出現率提升',
    satisfaction_point_up:'滿意度加成', money_up:'金幣加成', fes_event:'偶像祭活動',
  })) {
    labels.set('my_page_campaign_badge_' + suffix + '.png',label);
    labels.set('common_menu_campaign_badge_' + suffix + '.png',label);
  }
  // 入口的角色插畫由遊戲另外疊上，保留原圖框大小和上方的插畫空間。
  const portal = new Map([
    ['btn_portal_unit.png', ['隊伍編成','編組參與培育的隊伍','#b9e6ff',true]],
    ['btn_portal_training.png', ['訓練','提升支援偶像的等級','#ffcde7',true]],
    ['btn_portal_special_training.png', ['特訓','發掘偶像潛藏的魅力','#ffdda6',true]],
    ['btn_portal_awake.png', ['回憶強化','喚醒偶像潛藏的能力','#fff2b1',true]],
    ['btn_portal_ex_skill.png', ['Ex 技能','為每位偶像設定 Ex 技能','#f7c6ec',false]],
    ['btn_portal_idol_road.png', ['偶像之路','解放偶像的潛能','#bbefcd',false]],
    ['btn_portal_idol_list.png', ['偶像一覽','查看已擁有的偶像','#dbcefa',false]],
  ]);
  const menuCards = new Map(Object.entries({
    item:['道具一覽','查看和使用持有的道具'], album:['相簿','回顧與偶像共度的時光'],
    home_unit:['首頁隊伍','編組在首頁登場的偶像'], comic:['四格漫畫','閱讀四格漫畫'],
    music:['歌曲與 MV','試聽歌曲、觀看音樂影片'], info:['資訊','查看遊戲與服務資訊'],
    option:['設定','調整遊戲設定'], profile:['個人資料與名片','查看及編輯個人資料'],
    help:['遊戲說明','查閱遊戲玩法'], faq:['常見問題（外部連結）','查閱常見問題的解答'],
    game_commentary_policy:['遊戲實況規範（外部連結）','查看遊戲實況與直播指引'],
    parallel_commu:['同步觀看劇情','一邊遊玩一邊播放劇情'], back_to_title:['返回標題畫面','回到遊戲標題畫面'],
  }).map(([key,value])=>['menu_'+key+'_button.png',value]));
  for (const size of ['short','long','wide','long_wide','pink']) {
    labels.set('provide_rate_'+size+'_button.png','出現機率');
  }
  labels.set('provide_rate_button.png','出現機率');
  for (const [key, label] of Object.entries({
    top_joker:'心得',
    fes_shop:'商店', pop_buy_jewel:'購買寶石', pop_clear:'清除選擇',
    pop_ok:'確定', pop_recovery:'恢復', pop_transfer:'移籍',
    pop_specified_commercial_transactions_law_short:'特定商業交易法資訊'
  })) {
    const id = 'poker_'+key+'_button.png';
    labels.set(id,label);
    centeredLabels.set(id,'#514b5a');
  }
  for (const [id,label] of [
    ['poker_pop_shop_button_small.png','商店'],['poker_pop_use_button_small.png','使用'],
    ['poker_pop_card_back_label.png','牌背'],['poker_pop_card_front_label.png','牌面'],
    ['poker_fes_title_setting_set_label.png','使用中']
  ]) labels.set(id,label);
  labels.set('poker_support_idol_detail_pop_correction_value_label.png','修正值');
  labels.set('poker_deck_support_status_base.png','修正值');
  ${JSON.stringify(stagePositionLabels)}.forEach((label,index)=>labels.set('poker_deck_index_tab_'+(index+1)+'.png',label));
  for (const [id,label,color] of [
    ['log_button.png','紀錄','#514b5a'],
    ['hide_button.png','隱藏','#514b5a'],
    ['law_regulations_button.png','特定商業交易法資訊','#514b5a'],
    ['money_regulations_button.png','資金結算法資訊','#514b5a'],
    ['monthly_passport_status_unpossessed.png','未持有','#fff'],
    ['monthly_passport_status_possessed.png','已持有','#fff'],
    ['monthly_passport_status_expired.png','已到期','#fff'],
    ['monthly_pass_daily_reward_button.png','每日獎勵','#514b5a'],
  ]) {
    labels.set(id,label);
    centeredLabels.set(id,color);
  }
  for (const size of ['short','long']) {
    labels.set('specified_commercial_transactions_law_'+size+'_button.png','特定商業交易法資訊');
    labels.set('act_on_settlement_'+size+'_button.png','資金結算法資訊');
  }
  for (const quantity of [1,2,3,5,10]) labels.set('text_'+quantity+'_round.png','抽 '+quantity+' 次');
  for (const [key, label, color] of [
    ['top_stage_idol_list','舞台偶像一覽','#fff'],['top_bg_custom','自訂背景','#fff'],
    ['top_achievements','成就一覽','#fff'],['top_role','牌型'],['prologue','獨白','#fff'],
    ['pop_close','關閉'],['pop_cancel','取消'],['pop_back','返回'],['pop_change','變更'],
    ['pop_resume','繼續培育'],['pop_terminate','結束培育'],['pop_select','選擇'],
    ['pop_start_produce','開始培育'],['pop_use','使用'],['next','下一步'],
    ['continuous_playback','連續播放'],['commu_play','播放'],
    ['deck_edit_auto_select','自動編成'],['deck_edit_unit_copy','從其他隊伍複製'],
    ['deck_edit_decision','確定','#fff'],['pop_decision','確定','#fff'],
    ['filter_off','篩選'],['filter_on','篩選','#fff'],['pop_reset','重設','#fff'],
    ['sort_order_desc','遞減'],['sort_order_asc','遞增'],['sort_rarity_s','依稀有度'],['sort_acquisition_s','依取得順序']
  ]) {
    const id = 'poker_' + key + (key === 'prologue' ? '_button_blue.png' : '_button.png');
    labels.set(id,label);
    centeredLabels.set(id,color || '#514b5a');
  }
  const criteria = {
    default:'預設', fes_idol_point:'Fes 偶像點數', total_appeal:'總表現力', vocal:'歌唱',
    dance:'舞蹈', visual:'視覺', mental:'精神', memory:'回憶 Appeal', created:'建立時間',
    music_aptitude:'音樂適性', performance_aptitude:'表演適性', environment_aptitude:'環境適性',
    evolution:'特訓次數', released:'推出時間', level:'等級', know_how_count:'訣竅數量',
    know_how_value:'訣竅值', vocal_up:'歌唱提升', dance_up:'舞蹈提升', visual_up:'視覺提升',
    mental_up:'精神提升', get:'取得時間', poker_fes_deck_point:'Fes 牌組點數',
    vocal_bonus_rate:'歌唱加成率', dance_bonus_rate:'舞蹈加成率', visual_bonus_rate:'視覺加成率',
  };
  const missionTabs = new Map();
  for (const [key,label] of [['pop_card_front_label','正面'],['pop_card_back_label','背面']]) {
    const id = 'poker_'+key+'.png';
    labels.set(id,label);
    centeredLabels.set(id,'#fff');
  }
  const shopTabs = new Map();
  // The portal uses numbered textures in the order of the visible category row.
  const categoryTabs = new Map();
  for (const [index,[label,left]] of [
    ['寶石',.26],['服裝',.45],['活動',.36],['金幣',.41],['碎片',.40],
    ['葉月',.27],['回收',.27],['283 通行證',.26],['閃耀通行證',.30]
  ].entries()) {
    for (const state of ['on','off']) {
      const id = 'tab_button_shop_'+(index+1)+'_'+state+'.png';
      labels.set(id,label);
      categoryTabs.set(id,left);
      shopTabs.set(id,state);
    }
  }
  for (const [key,label] of Object.entries({topics:'焦點消息',update:'活動資訊',problem:'維護與問題',contents:'內容資訊',personal:'個人通知'})) {
    labels.set('btn_'+key+'_on.png',label);
    labels.set('btn_'+key+'_off.png',label);
  }
  for (const state of ['on','off']) {
    for (const [key,label] of [['produce','養成培育'],['training','特化培育']]) {
      const id = 'produce_kind_tab_'+key+'_'+state+'.png';
      labels.set(id,label);
      centeredLabels.set(id,state === 'on' ? '#fff' : '#514b5a');
    }
    for (const [key,label] of [['beginner','初級'],['middle','中級'],['master','大師']]) {
      labels.set('produce_mode_'+key+'_button_'+state+'.png',label);
    }
  }
  for (const [key,label] of Object.entries({fes_idol:'偶像祭偶像',idol:'培育偶像',support_idol:'支援偶像',
    reserved_idol:'培育偶像休息室',reserved_support_idol:'支援偶像休息室',knowhow_book:'訣竅手冊'})) {
    labels.set(key+'_button.png',label);
    labels.set(key+'_button_on.png',label);
  }
  for (const state of ['on','off']) {
    const jokerAll = 'joker_list_all_'+state+'.png';
    labels.set(jokerAll,'全部');
    centeredLabels.set(jokerAll,state === 'on' ? '#fff' : '#514b5a');
    const possession = 'poker_possession_button_'+state+'.png';
    labels.set(possession,'只顯示已取得');
    shopTabs.set(possession,'off');
    for (const [key,label] of [['tab_produce_idol','培育'],['tab_support_idol','支援'],
      ['trade_mode_button','批次移籍'],['lock_mode_button','批次保護']]) {
      const id = key+'_'+state+'.png';
      labels.set(id,label);
      // 保留左側的偶像類型徽章或勾選框。
      shopTabs.set(id,key.startsWith('tab_') ? state : 'off');
    }
  }
  for (const [key,label] of Object.entries({whiteboard:'白板',idol:'偶像',scenario:'回憶',costume:'服裝',shop:'等級商店'})) {
    for (const state of key === 'shop' ? ['off'] : ['off','on']) {
      const id = 'p_desk_'+key+'_'+state+'.png';
      labels.set(id,label);
      shopTabs.set(id,state);
    }
  }
  for (const [key,caption] of Object.entries({premium:'精選',skin:'服裝',game_event:'活動',money:'金幣',
    piece:'碎片',staff_item_point:'葉月',trade:'回收',monthly_passport:'283 通行證',battle_passport:'閃耀通行證'})) {
    for (const state of ['on','off']) {
      const id = 'tab_button_shop_'+key+'_'+state+'.png';
      labels.set(id,caption);
      shopTabs.set(id,state);
    }
  }
  for (const [key,caption] of Object.entries({daily:'每日',weekly:'每週',fes:'偶像祭',normal:'一般',
    special:'特別',event:'活動',point_reward:'點數獎勵',lap_reward:'圈數獎勵',best_score_reward:'最高分獎勵'})) {
    for (const state of ['on','off']) {
      const id = key+'_button_'+state+'.png';
      labels.set(id,caption);
      missionTabs.set(id,['daily','weekly','fes'].includes(key));
    }
  }
  for (const [key,label] of Object.entries(criteria)) {
    for (const prefix of ['sort_', 'poker_sort_']) {
      for (const suffix of ['_s_button.png','_button_off.png','_button_on.png']) {
        labels.set(prefix + key + suffix,label);
      }
    }
  }
  const missionButton = /(?:^|\\/)beginner_missions\\/to_button\\/[0-9]+\\.(?:png|webp)$/;
  const stampButton = /(?:^|\\/)beginner_missions\\/stamp_button\\/0*([1-9][0-9]*)\\.(?:png|webp)$/;
  const stamps = new Map([[13,'隊伍編成'],[15,'偶像祭隊伍編成'],[16,'偶像祭彩排①'],[17,'偶像祭彩排②'],[25,'完成所有任務']]);
  for (const [i,n] of Array.from('①②③④⑤').entries()) {
    stamps.set(3+2*i,'支援特訓'+n);
    stamps.set(4+2*i,'訓練'+n);
  }
  // 從畫面量得四張前景插畫中，角色下方原有日文標題的起點。
  const illustrationHeight = new Map([['unit_image.png',143],['training_image.png',134],
    ['special_training_image.png',135],['btn_portal_awake_image.png',144]]);
  function localized(texture,id) {
    const teamPage = teamTutorialFrames.get(id);
    if (teamPage) {
      // The tips dialog can read the image straight from PIXI's cache by its game path.
      const source = texture?.baseTexture?.source;
      if (source?.naturalWidth!==1042 || source.naturalHeight!==544 || source.src?.startsWith('data:image/png')) return texture;
      const canvas = document.createElement('canvas');
      canvas.width=1042;
      canvas.height=544;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(source,0,0);
      drawTeamTutorial(ctx,source,teamPage);
      return Texture.fromCanvas(canvas);
    }
    if (missionButton.test(id)) {
      labels.set(id,'前往任務');
    }
    const entry = portal.get(id);
    const cutoff = illustrationHeight.get(id);
    const stamp = stamps.get(Number(stampButton.exec(id)?.[1]));
    const businessLevels = id === 'level_base.png';
    const workFooter = id === 'business_footer_base.png';
    const caption = homeCaptions.get(id);
    const menuCard = menuCards.get(id);
    const workButton = workButtons.has(id);
    const playbackToggle = /^(fast_button_[24]|auto_button)_(on|off)[.]png$/.test(id);
    const skipToChoice = id === 'skip_to_select_track_button.png';
    const handTable = id === 'poker_hand_list_base.png';
    const badge = effectBadges.get(id);
    const stageCaption = stageCaptions.get(id);
    const heading = stageHeadings.get(id);
    const stageMode = stageModeCards.get(id);
    const positionTab = id.startsWith('poker_deck_index_tab_') && labels.has(id);
    const supportStats = id === 'poker_deck_support_status_base.png';
    if ((!entry && !labels.has(id) && !cutoff && !stamp && !businessLevels && !caption && !menuCard && !workFooter && !handTable && !stageMode && !badge && !stageCaption && !heading) || !texture?.orig?.width || !texture.orig.height) return texture;
    const canvas = document.createElement('canvas');
    if (stageCaption?.glyph) {
      // The original long vowel mark is only 55 px tall. Give every Chinese character the same drawing area.
      canvas.width=112;
      canvas.height=128;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';
      ctx.strokeStyle='#168cb6';
      ctx.lineJoin='round';
      ctx.lineWidth=6;
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      drawLabel(ctx,stageCaption.glyph,56,64+stageCaption.baselineOffset,104,88,true);
      return Texture.fromCanvas(canvas);
    }
    const w = canvas.width = texture.orig.width;
    const h = canvas.height = texture.orig.height;
    const ctx = canvas.getContext('2d');
    if (id === 'stage_effect_random_icon.png') {
      ctx.fillStyle = '#514b5a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawLabel(ctx,'隨機',w/2,h/2,w*.92,Math.min(h*.76,w*.42));
      return Texture.fromCanvas(canvas);
    }
    if (id === 'base_beginner_mission_count.png') {
      ctx.fillStyle = '#473f51';
      ctx.beginPath();
      ctx.roundRect(0,0,w,h,h/2);
      ctx.fill();
      ctx.fillStyle = '#fff';

      ctx.textBaseline = 'middle';
      drawLabel(ctx,labels.get(id),w*.08,h/2,w*.58,Math.round(h*.54));
      return Texture.fromCanvas(canvas);
    }
    const produceKindBase = id === 'produce_kind_tab_base.png';
    const matchShop = id === 'joint_fes_shop_button.png' || id === 'joint_fes_skip_s_button.png';
    const missionCount = id === 'base_mission_count.png';
    if (missionCount || cutoff || stamp || businessLevels || caption || workButton || centeredLabels.has(id) || menuCard || workFooter || playbackToggle || skipToChoice || produceKindBase || matchShop || shopTabs.has(id) || handTable || stageMode || positionTab || supportStats || badge || stageCaption || heading) {
      const base = texture.baseTexture, frame = texture.frame, trim = texture.trim || texture.orig;
      if (!base?.source || !frame || (texture.rotate && texture.rotate !== 2)) return texture;
      const scale = base.resolution || 1;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0,0,w,cutoff || h);
      ctx.clip();
      ctx.translate(texture.trim?.x || 0,texture.trim?.y || 0);
      if (texture.rotate) { ctx.translate(0,trim.height); ctx.rotate(-Math.PI/2); }
      ctx.drawImage(base.source,frame.x*scale,frame.y*scale,frame.width*scale,frame.height*scale,
        0,0,texture.rotate ? trim.height : trim.width,texture.rotate ? trim.width : trim.height);
      ctx.restore();
      if (stageCaption?.effectIcon) {
        if (w!==50 || h!==50) return texture;
        const {top,lines,color}=stageCaption.effectIcon;
        const height=top===0?32:50-top;
        const start=top===0?9:top;
        ctx.clearRect(0,start,w,height);
        ctx.fillStyle=color;
        ctx.strokeStyle='#fff';
        ctx.lineJoin='round';
        ctx.lineWidth=2.5;
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        lines.forEach((line,index)=>drawLabel(ctx,line,w/2,start+(index+.5)*height/lines.length,w-5,top===0?13:9,true));
        return Texture.fromCanvas(canvas);
      }
      if (stageCaption?.disc) {
        if (w!==44 || h!==44) return texture;
        const face=ctx.createLinearGradient(0,3,0,41);
        face.addColorStop(0,stageCaption.top);
        face.addColorStop(1,stageCaption.bottom);
        ctx.beginPath();
        ctx.arc(22,22,19,0,2*Math.PI);
        ctx.fillStyle=face;
        ctx.fill();
        ctx.fillStyle='#fff';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        const lines=stageCaption.disc;
        lines.forEach((line,i)=>drawLabel(ctx,line,22,22+(i-(lines.length-1)/2)*13,35,lines.length===1?14:12));
        return Texture.fromCanvas(canvas);
      }
      if (w===168 && h===70 && dialogCaptionWidths.has(id)) {
        const halfWidth=dialogCaptionWidths.get(id);
        if (id==='poker_pop_buy_jewel_button.png') {
          // This two-line orange caption sits on a horizontal colour band at each row.
          ctx.drawImage(canvas,25,10,1,50,26,10,116,50);
        } else if (id==='poker_pop_start_produce_button.png') {
          // Sample beside each line, inside the rounded rim at that height.
          ctx.drawImage(canvas,19,10,1,26,20,10,128,26);
          ctx.drawImage(canvas,54,36,1,23,55,36,58,23);
        } else {
          const top=id==='poker_pop_clear_setting_button.png'?21:18;
          restoreButtonFace(ctx,84-halfWidth,top,2*halfWidth,70-2*top);
        }
        ctx.fillStyle=/poker_pop_(back|cancel|clear|clear_setting|close)_button/.test(id)?'#514b5a':'#fff';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        drawLabel(ctx,stageCaption?.label || labels.get(id),84,35,144,22);
        return Texture.fromCanvas(canvas);
      }
      if (missionCount) {
        if (w !== 244 || h !== 40) return texture;
        ctx.drawImage(canvas,180,10,1,30,30,10,132,30);
        ctx.fillStyle='#fff';
        ctx.textAlign='left';
        ctx.textBaseline='middle';
        drawLabel(ctx,labels.get(id),35,26,122,16);
        return Texture.fromCanvas(canvas);
      }
      if (heading) {
        if (w !== 858 || (h !== 24 && h !== 25)) return texture;
        ctx.drawImage(canvas,310,1,1,h-2,13,1,294,h-2);
        ctx.textAlign='left';
        ctx.textBaseline='middle';
        ctx.fillStyle='#fff';
        drawLabel(ctx,heading,14,h/2,290,18);
      }
      if (stageCaption?.badgeLabel) {
        if (w!==stageCaption.size[0] || h!==stageCaption.size[1]) return texture;
        let face=stageCaption.color;
        if (!face) {
          face=ctx.createLinearGradient(0,0,w,0);
          face.addColorStop(0,'#ffae56');
          face.addColorStop(.5,'#e662c2');
          face.addColorStop(1,'#5ab8ff');
        }
        ctx.globalCompositeOperation='source-atop';
        ctx.fillStyle=face;
        ctx.fillRect(0,0,w,h);
        ctx.globalCompositeOperation='source-over';
        ctx.fillStyle='#fff';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        drawLabel(ctx,stageCaption.badgeLabel,w/2,h/2,w-8,15);
        return Texture.fromCanvas(canvas);
      }
      if (stageCaption?.ribbon) {
        if (w!==479 || h!==102) return texture;
        // The lettering extends above the ribbon. Keep the lower folds and the two tails.
        ctx.clearRect(31,0,417,65);
        ctx.beginPath();
        ctx.moveTo(37,40);
        ctx.quadraticCurveTo(239,-10,442,40);
        ctx.lineTo(424,80);
        ctx.quadraticCurveTo(239,39,55,80);
        ctx.closePath();
        const ribbon=ctx.createLinearGradient(0,14,0,80);
        ribbon.addColorStop(0,'#ce2867');
        ribbon.addColorStop(.55,'#f05490');
        ribbon.addColorStop(1,'#b81f5c');
        ctx.fillStyle=ribbon;
        ctx.fill();
        ctx.fillStyle='#fff6c2';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        drawLabel(ctx,stageCaption.ribbon,239,39,350,30);
      } else if (stageCaption?.endStamp) {
        if (w!==147 || h!==141) return texture;
        ctx.save();
        ctx.translate(w/2,h/2);
        ctx.rotate(-Math.PI/10);
        // Keep the upper and lower arcs of the original red seal around the new lettering.
        ctx.clearRect(-w,-40,w*2,80);
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.fillStyle='#ee3737';
        ctx.strokeStyle='#fff';
        ctx.lineWidth=6;
        ctx.lineJoin='round';
        drawLabel(ctx,'結束',0,0,133,62,true);
        ctx.restore();
      } else if (stageCaption?.stamp) {
        const {lines,color}=stageCaption.stamp;
        let labelWidth=w;
        if (stageCaption.seal) {
          const sealId='blind_result_effect_stamp_base_'+(lines[1]==='結束'?'fail':'success')+'.png';
          const seal=cache[sealId];
          // Both layers are drawn from the same atlas; a newly registered stamp may arrive before its seal.
          const knownAtlas=h===91 && (w===153 || w===155) && !texture.rotate &&
            [[1,760],[466,697],[163,662],[163,757]].some(([x,y])=>x===frame.x && y===frame.y);
          const sealFrame=seal?.baseTexture===base && !seal.rotate ? seal.frame :
            knownAtlas ? {x:877,y:lines[1]==='結束'?1:96,width:90,height:91} : null;
          if (!sealFrame || sealFrame.width!==90 || sealFrame.height!==91) return texture;
          ctx.clearRect(0,0,w,h);
          ctx.drawImage(base.source,sealFrame.x*scale,sealFrame.y*scale,90*scale,91*scale,w-90,0,90,91);
          labelWidth=w-86;
        } else ctx.clearRect(0,0,w,h);
        ctx.fillStyle=color;
        ctx.strokeStyle='#fff';
        ctx.lineWidth=3;
        ctx.lineJoin='round';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        const size=Math.min(21,h*.37);
        lines.forEach((line,index)=>drawLabel(ctx,line,labelWidth/2,h*.55+(index-.5)*size,labelWidth-4,size,true));
      } else if (stageCaption?.reflectionNotebook) {
        // The disabled notebook uses the same illustration without lettering.
        const clean=cache['produce_top_btn_reflection_disabled.png'];
        const matchingSheet=scale===1 && base.source.width===1395 && base.source.height===1395 &&
          frame.x===527 && frame.y===679 && w===297 && h===93;
        const background=clean?.baseTexture===base && !clean.rotate && clean.frame?.width===w && clean.frame.height===h
          ? clean.frame : matchingSheet ? {x:783,y:543} : null;
        if (!background) return texture;
        ctx.drawImage(base.source,(background.x+110)*scale,(background.y+23)*scale,153*scale,58*scale,110,23,153,58);
        ctx.fillStyle='#a539dc';
        ctx.strokeStyle='#fff';
        ctx.lineWidth=4;
        ctx.lineJoin='round';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        drawLabel(ctx,'技能回顧',185,52,139,28,true);
      } else if (stageCaption?.lessonTab) {
        const {top,icons}=stageCaption;
        const original=document.createElement('canvas');
        original.width=w;
        original.height=h;
        original.getContext('2d').drawImage(canvas,0,0);
        if (top) {
          // The selected tab has a gradient and a curved outer edge. Keep its original alpha mask.
          const area=ctx.getImageData(0,top,w,102);
          const above=ctx.getImageData(0,top-1,w,1).data;
          const below=ctx.getImageData(0,top+102,w,1).data;
          for (let y=0;y<102;y++) for (let x=0;x<w;x++) {
            const pos=(y*w+x)*4, src=Math.min(x,194)*4, t=(y+1)/103;
            for (let c=0;c<3;c++) area.data[pos+c]=above[src+c]*(1-t)+below[src+c]*t;
          }
          ctx.putImageData(area,0,top);
        } else ctx.clearRect(0,0,w,h);
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.lineJoin='round';
        ctx.lineWidth=4;
        icons.forEach(([x,y,r],index)=>{
          ctx.save();
          ctx.beginPath();
          ctx.arc(x,y,r,0,Math.PI*2);
          ctx.clip();
          ctx.drawImage(original,0,0);
          ctx.restore();
          ctx.fillStyle='#fff';
          ctx.strokeStyle=index?'#299744':'#9949ca';
          drawLabel(ctx,index?'工作':'課程',x+r+39,y,72,27,true);
        });
      } else if (stageCaption?.rows) {
        if (w!==stageCaption.size[0] || h!==stageCaption.size[1]) return texture;
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        for (const [x,y,width,height,label,color='#fff',fontSize=14,vertical=false] of stageCaption.rows) {
          ctx.fillStyle=color;
          if (id==='poker_additional_business_occurred_pop_base.png' && y===17) {
            // Carry the dotted header background through the title, preserving the stars on either side.
            for (let offset=0;offset<height;offset+=8)
              ctx.drawImage(canvas,x,81,width,8,x,y+offset,width,8);
          } else if (stageCaption.rankUnit) {
            ctx.drawImage(canvas,x+width,y,1,height,x,y,width,height);
            ctx.strokeStyle='#423039';
            ctx.lineWidth=3;
            ctx.lineJoin='round';
          } else if (id==='poker_fes_deck_container_blank.png' || id==='p_desk_shop_description.png') {
            ctx.clearRect(x,y,width,height);
            ctx.drawImage(canvas,x-1,y,1,height,x,y,width,height);
          } else if (id==='achievements_progress_base.png') {
            ctx.drawImage(canvas,240,y,width,height,x,y,width,height);
          } else ctx.drawImage(canvas,x,y,1,height,x,y,width,height);
          if (vertical) {
            const top=y+(height-label.length*fontSize)/2;
            Array.from(label).forEach((char,i)=>drawLabel(ctx,char,x+width/2,top+(i+.5)*fontSize,width-2,fontSize));
          } else drawLabel(ctx,label,x+width/2,y+height/2,width-2,fontSize,stageCaption.rankUnit);
        }
      } else if (stageCaption) {
        const [left,top,width,height] = stageCaption.bounds;
        const x=Math.round(w*left), y=Math.round(h*top), bw=Math.round(w*width), bh=Math.round(h*height);
        if (stageCaption.transparent) ctx.clearRect(x,y,bw,bh);
        else if (id==='poker_pause_tips_button.png') {
          // The face changes colour across its width. Sample above and below each column.
          const patch=ctx.getImageData(x,y-1,bw,44);
          const stride=bw*4;
          for (let row=1;row<patch.height-1;row++) {
            const glow=Math.pow(1-row/(patch.height-1),2.5);
            for (let col=0;col<bw;col++) {
              // The character's hand enters the bottom-right corner of the caption.
              if (col>=92 && row>=35) continue;
              for (let c=0;c<3;c++) {
                const i=col*4+c, base=patch.data[(patch.height-1)*stride+4*Math.min(col,90)+c];
                patch.data[row*stride+i]=base+(patch.data[i]-base)*glow;
              }
            }
          }
          ctx.putImageData(patch,x,y-1);
        }
        else if (id==='poker_blind_strong_play_open_button_base.png') {
          // Separate the multiplier from the shorter action label so the rounded rim stays visible.
          ctx.drawImage(canvas,107,10,1,5,16,10,92,5);
          ctx.drawImage(canvas,12,15,1,17,14,15,94,17);
          ctx.drawImage(canvas,95,32,1,18,26,32,65,18);
        } else if (id==='poker_blind_strong_play_unused_label.png') {
          ctx.drawImage(canvas,12,y,1,bh,x,y,bw,bh);
        } else if (stageCaption.idolTab) {
          const support=id.startsWith('poker_support_');
          const left=support?30:15;
          const top=ctx.getImageData(37,9,w-74,1);
          const bottom=ctx.getImageData(37,60,w-74,1);
          const patch=ctx.getImageData(left,11,w-2*left,48);
          for (let row=0;row<48;row++) {
            const t=(row+2)/51;
            for (let col=0;col<patch.width;col++) {
              const x=left+col;
              if (row>=24 && (x<32 || x>=w-32)) continue;
              const source=4*Math.max(0,Math.min(top.width-1,x-37));
              const pixel=4*(row*patch.width+col);
              for (let c=0;c<3;c++) patch.data[pixel+c]=(1-t)*top.data[source+c]+t*bottom.data[source+c];
            }
          }
          ctx.putImageData(patch,left,11);
        } else if (stageCaption.blendEdges) {
          restoreButtonFace(ctx,x,y,bw,bh);
        } else if (stageCaption.gradient) {
          // Rounded ends and checkmarks overlap the caption rows. Sample the clean face above and below.
          const strip=ctx.getImageData(Math.round(w*.60),y-2,1,bh+4).data;
          const ramp=ctx.createLinearGradient(0,y,0,y+bh);
          ramp.addColorStop(0,'rgb('+strip.slice(0,3).join(',')+')');
          ramp.addColorStop(1,'rgb('+strip.slice(-4,-1).join(',')+')');
          ctx.fillStyle=ramp;
          ctx.fillRect(x,y,bw,bh);
        } else if (stageCaption.tabPattern || id.includes('_tab_button_on')) {
          // The selected tabs have a two-pixel halftone pattern.
          const patch=ctx.getImageData(x,y,bw,bh);
          const sample=ctx.getImageData(stageCaption.patternX ?? (stageCaption.tabPattern?3:4),y,2,bh).data;
          for (let row=0;row<bh;row++) for (let col=0;col<bw;col++) {
            const start=(row*2+(x+col)%2)*4;
            patch.data.set(sample.subarray(start,start+4),(row*bw+col)*4);
          }
          ctx.putImageData(patch,x,y);
        } else if (id === 'poker_fes_match_pause_skip_round_button.png') {
          // The two lines have different widths; keep each strip within the blue face.
          ctx.drawImage(canvas,53,9,1,25,53,9,62,25);
          ctx.drawImage(canvas,25,33,1,25,25,33,118,25);
        } else if (id === 'poker_blind_change_button.png' || id === 'poker_blind_open_button.png') {
          const patch=ctx.getImageData(x,y,bw,bh);
          const left=ctx.getImageData(x-2,y,1,bh).data;
          const right=ctx.getImageData(x+bw+1,y,1,bh).data;
          for (let row=0;row<bh;row++) for (let col=0;col<bw;col++) {
            for (let ch=0;ch<3;ch++) {
              const a=left[row*4+ch], b=right[row*4+ch];
              patch.data[(row*bw+col)*4+ch]=a+(b-a)*(col+2)/(bw+3);
            }
          }
          ctx.putImageData(patch,x,y);
        } else ctx.drawImage(canvas,x,y,1,bh,x,y,bw,bh);
        ctx.fillStyle=stageCaption.color;
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        if (id==='poker_blind_strong_play_open_button_base.png') {
          ctx.fillStyle='#fff47e';
          drawLabel(ctx,'專注 ×1.5',x+bw/2,21,bw-4,16);
          ctx.fillStyle='#fff';
          drawLabel(ctx,stageCaption.label,x+bw/2,40,bw-4,16);
        } else {
          if (stageCaption.outline) {
            ctx.strokeStyle=stageCaption.outline;
            ctx.lineWidth=Math.max(2,Math.round(bh*.14));
            ctx.lineJoin='round';
          }
          drawLabel(ctx,stageCaption.label,x+bw/2,y+bh/2,bw-2,stageCaption.fontSize || bh*.75,Boolean(stageCaption.outline));
        }
        if (id === 'poker_blind_change_button.png' || id === 'poker_blind_open_button.png') {
          // Only the prefix is baked into the counter. The game draws the number separately.
          ctx.drawImage(canvas,133,29,1,13,115,29,15,13);
          drawLabel(ctx,'剩',122,36,15,12);
        }
      }
      if (badge) {
        if (w !== 64 || h !== 22) return texture;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(1,1,w-2,h-2,(h-2)/2);
        ctx.clip();
        // Stretch a clean horizontal strip to retain both colours of the combined badge.
        ctx.drawImage(canvas,10,3,w-20,1,0,1,w,h-2);
        ctx.restore();
        ctx.fillStyle='#fff';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        drawLabel(ctx,badge,w/2,h/2,w-9,12);
      }
      if (positionTab) {
        // The narrow position tab sits left of the portrait at x=62 in the deck row.
        const width = Math.min(50,w-7), top = Math.round(h*.59), height = Math.round(h*.24);
        ctx.drawImage(canvas,5,top,1,height,5,top,width,height);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,labels.get(id),5+width/2,top+height/2,width-3,height*.8);
      }
      if (supportStats) {
        // The three coloured attribute gauges are part of this same texture.
        const width = Math.min(54,w);
        ctx.clearRect(0,0,width,h);
        ctx.fillStyle = '#615365';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,'修正值',width/2,h/2,width-3,h*.62);
      }
      if (stageMode) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // The portrait is baked into the 474 × 384 card. Stop before its silhouette.
        const live = id === 'poker_fes_button_base.png';
        for (const [label,x,y,width,height,sampleY,size] of [
          live ? [stageMode[0],35,150,254,113,264,42]
            : [stageMode[0],30,165,273,91,259,42],
          live ? [stageMode[1],48,311,381,48,309,25]
            : [stageMode[1],114,322,250,33,313,25]
        ]) {
          const left=x*w/474, top=y*h/384, span=width*w/474, tall=height*h/384;
          ctx.drawImage(canvas,left,sampleY*h/384,span,1,left,top,span,tall);
          ctx.fillStyle = '#fff';
          ctx.strokeStyle = id === 'poker_fes_button_base.png' ? '#934e35' : '#963f79';
          ctx.lineJoin = 'round';
          const fontSize=h*size/384;
          ctx.lineWidth = Math.max(1,fontSize*.10);
          drawLabel(ctx,label,left+span/2,top+tall/2,span*.96,fontSize,true);
        }
      }
      if (handTable) {
        const unit = w / 540;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        const [red,green,blue] = ctx.getImageData(Math.floor(24*unit),Math.floor(15*unit),1,1).data;
        for (const [x,label] of [[92,'牌型'],[315,'技巧'],[519,'靈感']]) {
          ctx.fillStyle = 'rgb('+red+','+green+','+blue+')';
          ctx.fillRect((x-50)*unit,4*unit,100*unit,23*unit);
          ctx.fillStyle = '#fff';
          // Keep the last glyph out of the horizontally stretched right edge.
          drawLabel(ctx,label,(x === 519 ? 504 : x)*unit,15*unit,96*unit,17*unit);
        }
      }
      if (matchShop) {
        ctx.drawImage(canvas,w*.08,h*.08,1,h*.47,w*.08,h*.08,w*.84,h*.47);
        ctx.fillStyle = '#514b5a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,labels.get(id),w/2,h*.32,w*.80,h*.27);
      }
      if (produceKindBase) {
        ctx.fillStyle = '#faf9fc';
        ctx.fillRect(w*.04,h*.20,w*.305,h*.60);
        ctx.fillStyle = '#514b5a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,labels.get(id),w*.19,h*.5,w*.28,h*.37);
      }
      if (playbackToggle || skipToChoice) {
        // 70px 圖框的第 4 欄仍是底色，第 6 欄已碰到原字的白邊。
        const inset = Math.round(w*4/70);
        const top = Math.round(h*(skipToChoice ? 5 : 10)/70);
        const bottom = Math.round(h*(skipToChoice ? 40 : 33)/70);
        const height = bottom-top;
        ctx.drawImage(canvas,inset,top,1,height,inset,top,w-2*inset,height);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#514b5a';
        drawLabel(ctx,labels.get(id),w/2,top+height/2,w-2*inset,h*.21);
      }
      if (shopTabs.has(id)) {
        if (categoryTabs.has(id)) {
          const left = categoryTabs.get(id);
          const top = h*.12, height = h*.78;
          ctx.drawImage(canvas,w*.967,top,1,height,w*left,top,w*(.97-left),height);
          ctx.fillStyle = shopTabs.get(id)==='on' ? '#fff' : '#514b5a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          drawLabel(ctx,labels.get(id),w*(left+.96)/2,h*.5,w*(.94-left),h*.38);
          return Texture.fromCanvas(canvas);
        }
        const checkbox = id.startsWith('lock_mode_button_') || id.startsWith('trade_mode_button_') || id.startsWith('poker_possession_button_');
        const top = checkbox ? .2 : .06, height = checkbox ? .6 : .87;
        if (id === 'p_desk_shop_off.png') {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(2,2,w-4,h-4,h/2);
          ctx.clip();
          ctx.drawImage(canvas,w*.33,h*.08,1,h*.84,w*.31,h*.08,w*.685,h*.84);
          ctx.restore();
        } else if (id.startsWith('poker_possession_button_')) {
          ctx.drawImage(canvas,w*.27,h*top,1,h*height,w*.28,h*top,w*.67,h*height);
        } else if (checkbox) ctx.drawImage(canvas,w*.95,h*top,1,h*height,w*.30,h*top,w*.65,h*height);
        else ctx.drawImage(canvas,w*.968,h*.06,1,h*.87,w*.29,h*.06,w*.68,h*.87);
        ctx.fillStyle = shopTabs.get(id)==='on' ? '#fff' : '#514b5a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,labels.get(id),w*.625,h/2,w*.65,h*.36);
      }
      if (workFooter) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const [x,y,label] of [[89,41,'持有數量'],[481,11,'體力']]) {
          ctx.fillStyle = '#918997';
          ctx.beginPath();
          ctx.roundRect(x,y,80,23,12);
          ctx.fill();
          ctx.fillStyle = '#fff';
          drawLabel(ctx,label,x+40,y+11.5,70,15);
        }
      }
      if (menuCard) {
        const start = id === 'menu_game_commentary_policy_button.png' ? .045 : .255;
        ctx.drawImage(canvas,w*.971,h*.045,1,h*.55,w*start,h*.045,w*(.971-start),h*.55);
        ctx.drawImage(canvas,w*.047,h*.666,1,h*.202,w*.047,h*.666,w*.905,h*.202);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#514b5a';
        drawLabel(ctx,menuCard[0],w*(start+.965)/2,h*.33,w*(.945-start),h*.22);
        ctx.fillStyle = '#fff';
        drawLabel(ctx,menuCard[1],w*.5,h*.764,w*.87,h*.15);
      }
      if (workButton || centeredLabels.has(id)) {
        const regulation = id === 'law_regulations_button.png' || id === 'money_regulations_button.png';
        const inset = regulation ? Math.max(3,Math.round(w*.033)) : Math.max(3,Math.round(w*.055));
        const top = Math.round(h*.14);
        const height = h-2*top;
        if (regulation) {
          const fill = ctx.createLinearGradient(0,top,0,top+height);
          fill.addColorStop(0,'#fafaff');
          fill.addColorStop(1,'#dcdcf5');
          ctx.fillStyle = fill;
          ctx.fillRect(inset,top,w-2*inset,height);
        } else if (id.startsWith('monthly_passport_status_')) {
          const edge = Math.ceil(h*.5);
          ctx.drawImage(canvas,edge,top,1,height,edge,top,w-2*edge,height);
        } else {
          ctx.drawImage(canvas,inset,top,1,height,inset,top,w-2*inset,height);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = centeredLabels.get(id) || '#514b5a';
        // 同組按鈕都預留六字寬度，使「批次完成」與長標籤維持同級大小。
        drawLabel(ctx,labels.get(id),w/2,h/2,w*.82,workButton ? Math.min(h*.42,w*.82/6) : h*.42);
      }
      if (caption) {
        const deckIcon = id.startsWith('poker_deck_edit_');
        const top = Math.floor(h * (deckIcon ? .73 : .61));
        const height = Math.max(1,h-top-3);
        // 沿用標籤旁的原圖底色，逐列保留漸層和外框。
        const inset = Math.max(3,Math.round(w*.045));
        if (deckIcon) ctx.clearRect(0,top,w,h-top);
        else ctx.drawImage(canvas,inset,top,1,height,inset,top,w-2*inset,height);
        ctx.fillStyle = id === 'my_page_grade_rehearsal_button.png' ? '#fff' : '#514b5a';

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        drawLabel(ctx,caption,w/2,top+height/2,w-8,Math.max(10,Math.floor(height*.83)),deckIcon);
      }
      if (businessLevels) {
        if (w!==374 || h!==190) return texture;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        for (const [row,label] of ['經驗值','道具','粉絲數','EX 技能'].entries()) {
          const y = row * 47 + 9;
          // x=178 is inside the solid colour. x<48 contains the original icon.
          ctx.drawImage(canvas,178,y,1,29,48,y,130,29);
          drawLabel(ctx,label,113,y+14.5,126,18);
        }
      }
      if (stamp) {
        ctx.drawImage(canvas,5,h*.48,1,h*.47,5,h*.48,w-10,h*.47);
        ctx.fillStyle = '#514b5a';

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawLabel(ctx,stamp,w/2,h*.73,w-10,Math.min(h*.26,w/(stamp.length+1)));
      }
      return Texture.fromCanvas(canvas);
    }
    const foil = id === 'foil_book_button.png';
    const selected = id.endsWith('_on.png');
    // 培育與 283 舞台的底圖、圖示和體力條是獨立圖層。
    if ((id.startsWith('common_menu_') && id.includes('_button_') && id.endsWith('_text.png'))
      || id === 'text_jewel.png' || id === 'text_jewel_tiny.png' || (id.startsWith('text_') && id.endsWith('_round.png'))) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.strokeStyle = '#70416e';
      ctx.fillStyle = '#fff';
      ctx.lineWidth = Math.max(1,h/20);
      ctx.lineJoin = 'round';

      drawLabel(ctx,labels.get(id),w/2,h/2,w-4,Math.round(h * 0.83),true);
      return Texture.fromCanvas(canvas);
    }
    const fill = ctx.createLinearGradient(0,0,0,h);
    fill.addColorStop(0,foil ? '#80dfef' : selected ? '#ffe5f4' : '#fff');
    fill.addColorStop(1,entry ? entry[2] : foil ? '#2798c5' : selected ? '#fabfdf' : '#e8e6ef');
    ctx.fillStyle = fill;
    ctx.strokeStyle = foil ? '#267eae' : selected ? '#ce69a5' : '#b4aebe';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(1,1,w-2,h-2,Math.min(10,h/4));
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = foil ? '#143f65' : '#514b5a';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (entry) {
      const [title,description,,tall] = entry;

      drawLabel(ctx,title,w/2,h*(tall ? 0.69 : 0.37),w-12,Math.round(w * 0.13));

      drawLabel(ctx,description,w/2,h*(tall ? 0.88 : 0.75),w-14,Math.round(w * 0.071));
    } else if (id === 'common_menu_p_desk_mini_game_button.png') {

      drawLabel(ctx,'製作人辦公桌',w/2,h*.35,w-6,Math.floor(Math.min(h*.26,w/6.5)));
      drawLabel(ctx,'小遊戲',w/2,h*.68,w-6,Math.floor(Math.min(h*.26,w/6.5)));
    } else {
      const hasTimer = missionTabs.get(id);
      drawLabel(ctx,labels.get(id),w/2,h*(hasTimer ? .29 : .5),w-8,Math.max(10,Math.round(h*(hasTimer ? .32 : .48))));
    }
    return Texture.fromCanvas(canvas);
  }
  const add = Texture.addToCache;
  const frameReplacements = new WeakMap();
  function localizeSafely(texture,id) {
    try { return localized(texture,id); }
    catch (error) { console.warn('[ShinyColors-TW] 按鈕沿用原圖',id,error); return texture; }
  }
  Texture.addToCache = function(texture,id) {
    const translated=localizeSafely(texture,id);
    if (translated!==texture) frameReplacements.set(texture,{id,translated});
    return add.call(this,translated,id);
  };
  // PIXI also hands sheet.textures directly to the loader, independently of TextureCache.
  const sheetPrototype=pixi.Spritesheet?.prototype;
  const finishSheet=sheetPrototype?._parseComplete;
  if (typeof finishSheet==='function') {
    sheetPrototype._parseComplete=function() {
      for (const id of this._frameKeys) {
        const replacement=frameReplacements.get(this.textures[id]);
        if (replacement?.id===id) this.textures[id]=replacement.translated;
      }
      return finishSheet.apply(this,arguments);
    };
  }
  for (const id of ['level_base.png','business_footer_base.png','poker_hand_list_base.png',...effectBadges.keys(),...stageCaptions.keys(),...stageHeadings.keys(),...stageModeCards.keys(),...menuCards.keys(),...homeCaptions.keys(),...labels.keys(),...portal.keys(),...illustrationHeight.keys(),...teamTutorialFrames.keys(),...Object.keys(cache).filter(id=>missionButton.test(id)||stampButton.test(id))]) {
    if (cache[id]) cache[id] = localizeSafely(cache[id],id);
  }
}
// 座標依這一版共用圖集的 900 × 900 預覽標記，繪製時換回原圖尺寸。
const translatedAtlases = new Map();
const workAreaBanners = new Map([
  ['914bf098de9301dedca51b412ba949d311d5ad8603438c3d25d4b55d04c3e273','迷你演唱會'],
  ['b9b5722cfe3c00a26f07323bac516aa120704c840efd2f2d2b7272c8a3cba924','電視演出'],
  ['153b5be7585c22c6d59cc932425ad54cddba3cf30fcdbc2dcbd7f0f5c532ba38','雜誌專訪']
]);
const teamTutorialPages = new Map([
  ['3fc5d4aa012f1e1cc26bbe2f7d7155e1d2b7f37fcf8f92e968f5c0e9e1e58fff',1],
  ['685c45920547765cf9b9e5e33cdc6bf9cfed0c52312276ce17ddcd6014b0381b',2],
  ['382f7d64367941ca2034f80f2f561876c5cfe0c1bf90187b2329f02e5274691a',3],
  ['2d58f81a5f2af29107fa5ca7ddf3f389ca76eef642a4e730bedc77c1f312ff8c',4]
]);
// Each illustration is cropped from the original teaching slide at its native aspect ratio.
// The captions explain the example directly below it.
const stageLessonPages = new Map([
  ['5787e46495a5e54e0c0a4dc660b64a62e67dd8dc2eb1f86dedca367b7a7bd68d',[1,'用手牌組成牌型，賺取表演點數吧！',[
    [[82,221,347,180],'從手牌中選出相片卡。組成的牌型不同，\\n獲得的表演點數也不同。'],
    [[531,338,433,74],'點選「出牌」即可得分。\\n牌型不理想時，可用「換牌」交換相片卡。']]]],
  ['09ca97e2271a6d6bc0ab2edcce4b930fbbcb70e8a22479a0164f6a1749cc12e1',[2,'把握時機進入專注狀態吧！',[
    [[128,203,310,171],'每次培育只能使用一次專注。\\n發動時會消耗精神。'],
    [[604,203,352,171],'這次出牌的表演點數會大幅提高。\\n留到關鍵時刻再用吧！']]]],
  ['0c11754b13de0733b608c77959d36bddd0c87704c27f3b7fdbc3788ca8756060',[1,'累計表演點數，達成課程目標吧！',[
    [[81,211,373,200],'累計表演點數超過成功目標，\\n即可通過課程。'],
    [[521,218,451,139],'每回合的「指導」都會消耗精神。\\n精神一旦歸零，培育就會結束。']]]],
  ['231f64fed1898881268eea05ade93beb070b8c198d5bb52cc79f6cd00119d614',[2,'課程未達目標，仍可繼續培育。',[
    [[99,218,362,160],'參加通告賺取經驗，\\n就能在自主練習時用來學習心得。'],
    [[566,220,387,158],'相片卡和心得的效果會由左至右發動。\\n試著調整順序，找出得分更高的組合。']]]],
  ['fbbf3ea8c02875129a07769206346f092a02bf6a4be003e50d5f6bd9df672fcd',[1,'上舞台演出時，留意每回合的加成類型！',[
    [[119,215,353,166],'在舞台演出中得分時，\\n還能獲得基礎能力加成。'],
    [[535,214,180,170],'每回合採用的加成類型都會改變。\\n例如歌唱回合就看偶像的歌唱能力。']],
    '舞台演出時，精神不會逐回合減少，但舞台效果或技能仍可能消耗精神。']],
  ['78adceb9b44a1bba88ce726569b22f4948b3c84072c8e37ac94e6ce4270c9262',[1,'精神歸零時，培育就會結束。',[
    [[108,212,383,170],'安排行程時選擇「休息」，\\n就能恢復精神。'],
    [[597,250,332,171],'用較少的回合達成課程目標，\\n就能保留更多精神。']]]],
  ['8531e4d0ba2695acb9812970ac694da13f837726dac6b0bcb6c8fbb4fdca90c8',[2,'舞台演出未達成功目標，培育就會結束。',[
    [[124,213,334,153],'留意回合的加成類型，\\n趁偶像擅長的類型出現時出牌。'],
    [[577,221,373,185],'善用心得和支援偶像的舞台技能，\\n提高表演點數。']]]],
  ['ea0565f5376eaca8d29974a0cada241196e221dc68d8377813cd57b0a61c8ed3',[2,'每季最後都有舞台演出，展現培育成果吧！',[
    [[105,265,368,123],'演出設有「成功」和「大成功」兩個目標。\\n至少要達到成功目標，才能繼續培育。'],
    [[579,248,376,134],'每個舞台的效果不同，會影響偶像的表現。\\n可以消耗經驗更換舞台效果。']]]],
  ['75ff0314d8652d3e3a0fbe5d53a6129204b2173fab9359ec74801cf7e89050f0',[1,'在自主練習中學習心得吧！',[
    [[246,199,550,170],'心得能在課程和舞台演出中發揮不同效果，\\n例如增加技巧或靈感。']]]],
  ['68c7e7d922b86ac5f7716334df6e8f83a37c57e7c21059a5eb4387fbcad1a0c2',[2,'消耗經驗，選擇適合隊伍的心得。',[
    [[95,214,433,202],'消耗經驗即可學習心得。\\n隨著賽季推進，可選的心得也會增加。'],
    [[623,207,387,193],'也可以花經驗換一批心得來選。\\n已經學會的心得也可以忘記。']]]],
  ['2898a8466e5c367376100c7832a46dfba64fe1cd70b67680861baafe21766e31',[2,'支援偶像充能完畢，就能發動主動舞台技能！',[
    [[105,209,350,178],'充能量表集滿後，點選技能圖示，\\n即可查看技能內容。'],
    [[510,213,445,175],'點選「發動技能」，\\n讓支援偶像在課程或舞台演出中助你一臂之力。']]]],
  ['f7b8bb12ebee5705f95627a63bc3d2f9f1722ae6aba0954b001992b47b3c0312',[3,'全新的 283 舞台培育登場！',[
    [[31,221,507,206],'用相片卡完成課程和舞台演出，\\n培育專屬的舞台偶像。'],
    [[604,221,376,186],'帶著培育好的舞台偶像，\\n挑戰「283 舞台演出」吧！']]]],
  ['1a21b6891765b1dc48b0a98358e67f672b26500139f0792bde13a4301edc6421',[2,'想培育出 A 級以上的舞台偶像嗎？',[
    [[94,193,385,174],'相片卡和心得的效果會由左至右發動。\\n試著調整順序，找出得分最高的組合。'],
    [[569,195,384,159],'把有加成效果的相片卡加入牌庫，\\n再移除多餘的牌，就更容易抽到想要的牌。']]]],
  ['35242e4d417788fd9a9f7c716c0812e7d640260257606d2029c8d6e0c6ef78ad',[2,'想培育出 B 級以上的舞台偶像嗎？',[
    [[107,206,380,171],'選擇同一類型有加成的培育偶像和支援偶像，\\n再看看她們的舞台技能能不能互相配合。'],
    [[558,221,396,151],'想想隊伍擅長什麼，\\n再選擇適合的心得吧。']]]],
  ['ecb84cdc8c13e526e8f767a52e9f2ac99754e54a831ff52d59b2b9d457a6d192',[2,'想培育出 D 級以上的舞台偶像嗎？',[
    [[111,209,360,169],'到自主練習中學習心得，\\n搭配不同效果，挑戰更高等級。'],
    [[590,201,331,178],'善用行程：參加通告可獲得經驗，\\n休息則能恢復精神。']]]]
]);
const stageHelpPages = new Map([
  ['64d07f8c395ae3a2f3ecb147d868886da39a27a0c8e8873721b8c6d817dbac21',{revision:'2',title:'課程玩法',captions:[
    [140,84,762,69,904,'選擇相片卡組成牌型，賺取表演點數。\\n搭配心得與技能，還能進一步提高得分！',24],
    [65,176,241,32,315,'點選要打出的相片卡',19],
    [423,176,197,32,628,'確認組成的牌型',19],
    [800,176,113,32,916,'點選「出牌」',18]
  ]}],
  ['05816ed5d5854734c3674688b80bddec774e9fb14719787c140bca19e37fe473',{revision:'2',title:'課程玩法',captions:[
    [226,84,590,69,825,'湊不出想要的牌型時，可以換牌。\\n換掉幾張，就會從牌庫補回幾張。',24],
    [180,169,248,30,437,'選擇要換掉的相片卡',18],
    [494,169,466,30,480,'點選「換牌」，以新牌替換選取的手牌。',18],
    [375,390,327,32,711,'換牌次數有限，請留意剩餘次數。',17,'#bc2869']
  ]}],
  ['c9b6a38edd253179a02630f93eebaa10be321b4e2bf33c2567e46fc6b044476f',{revision:'2',title:'課程玩法',captions:[
    [122,84,796,69,927,'相片卡和心得都能調整順序。\\n善用發動順序，就能提高表演點數。',24],
    [144,192,335,33,489,'長按相片卡並拖曳，調整出牌順序。',18],
    [651,192,184,33,844,'長按並拖曳心得。',18]
  ]}],
  ['d5f859113a72b6fe951a118ab04da2914b03d3de5be3a7d317b7292b8ec4a418',{revision:'2',title:'課程玩法',captions:[
    [245,84,548,45,808,'組成牌型並出牌，累積點數達成課程目標。',24],
    [195,158,144,28,347,'查看成功目標',18],
    [533,141,390,54,518,'每次出牌都會受到訓練員指導，\\n使偶像的精神下降。',19],
    [588,350,394,32,982,'精神降至 0 時，培育就會結束。',19,'#6a35a3'],
    [216,390,642,32,864,'即使沒達到課程目標，只要還有精神，就能繼續培育。',17,'#bc2869']
  ]}],
  ['bdafe52353ee0ee5d018919b2b48cdf7006e372490293348a417e07b5c439968',{revision:'1',title:'課程玩法',captions:[
    [155,84,736,47,899,'善用專注，在課程與舞台演出中爭取高分！',24],
    [320,140,400,29,728,'每次培育只能發動一次專注。',18],
    [167,340,280,47,461,'消耗精神，\\n大幅提高這次出牌的表演點數。',18],
    [548,328,351,59,910,'把握關鍵回合，\\n讓最有把握的牌型打出高分！',19]
  ]}],
  ['ac56b02eee278dc13a74ba0f1271d6df7fdf8aebd468ababa6796d8647711cdc',{revision:'2',title:'舞台演出規則',captions:[
    [198,84,646,45,851,'舞台演出與課程有四項規則不同。',24],
    [107,151,179,32,289,'類型與基礎能力',18,'#fff'],[344,151,150,32,501,'舞台效果',18,'#fff'],
    [549,151,161,32,717,'精神變化',18,'#fff'],[737,151,200,32,939,'成功與大成功目標',18,'#fff'],
    [393,391,292,32,698,'各項規則詳見遊戲說明。',17,'#bc2869']
  ]}],
  ['252847df13d9591af518ca7abc51ad8ec5db11739f5bc6196a6e5edab402e410',{revision:'2',title:'舞台規則①',captions:[
    [26,84,991,70,20,'每回合的演出類型都會改變。\\n計算表演點數時，會乘上該類型的基礎能力。',24],
    [198,171,226,51,432,'每回合都會\\n切換演出類型。',18],
    [490,194,405,54,900,'演出得分的計算方式\\n技巧 × 靈感 × 當回合類型的基礎能力',19]
  ]}],
  ['a0ccdac6417d554500cba1273c7be8e10b132c617890f637ab3254d49337bbd7',{revision:'2',title:'舞台規則②',captions:[
    [96,83,851,45,951,'舞台效果會影響心得和出牌效果。',24],
    [78,146,451,32,535,'培育開始時選擇的舞台效果會在演出中生效。',18],
    [145,211,345,44,495,'範例：包含樹里的相片卡\\n都會受到削弱。',17],
    [205,303,251,39,462,'換牌次數從 0 次開始',17,'#fff'],
    [205,347,258,41,465,'起手牌會以背面朝上發出',17,'#fff'],
    [115,390,375,29,504,'組牌前先確認舞台效果。',18],
    [590,389,365,33,965,'消耗經驗即可更換舞台效果。',18]
  ]}],
  ['a09a5a71f1cd34dd901ec7b6a6ee62bca33b8c30fc09f1fc8c81d810e4895cb9',{revision:'2',title:'舞台規則③',captions:[
    [170,84,702,69,883,'演出時，出牌本身不會消耗精神。\\n請在限定出牌次數內達成演出目標。',24],
    [72,391,932,44,1010,'舞台演出沒有訓練員指導，但舞台效果或使用專注仍可能消耗精神。\\n精神降至 0 時，培育也會結束。',17,'#bc2869']
  ]}],
  ['c4f0939a30952e465bedc8b519cd0b06d4dea9a6161d44852ffae86b6771eea3',{revision:'2',title:'舞台規則④',captions:[
    [141,84,759,45,907,'舞台演出分為「成功」和「大成功」兩個目標。',24],
    [207,158,204,36,425,'成功目標',20,'#fff'],[630,158,230,36,870,'大成功目標',20,'#fff'],
    [154,294,309,58,472,'累計表演點數達到這個門檻，\\n舞台演出就會成功。',18],
    [561,294,373,58,939,'累計表演點數達到這個門檻，\\n偶像就能獲得更多成長。',18],
    [262,391,550,31,821,'連第一階段的成功目標都未達成時，本次培育就會結束。',17,'#bc2869']
  ]}],
  ['74d555d8522f5b75434e5f10cd6e85dc9b57ca550785c88e0aef0dd042a459d3',{revision:'2',title:'283 舞台培育流程',captions:[
    [174,84,703,69,882,'舞台培育共有四個賽季。\\n透過四季的課程與演出，發掘偶像的魅力吧！',24],
    [585,168,280,28,870,'在這裡查看本季進度。',18]
  ]}],
  ['a7699307afabc8f600891e30c6eba3a91dff0086087fe2a0035f748ed3fcb796',{revision:'2',title:'283 舞台培育流程',captions:[
    [163,84,719,69,891,'上課時，先選擇想培養的基礎能力。\\n達成課程目標，就能提升這項能力。',24],
    [82,174,227,34,315,'選擇要提升的能力',19],
    [610,174,160,34,775,'開始課程',19]
  ]}],
  ['62ba9b776cb6114cefc1211d0d40bca1a308b43a45122bdfb7c28bf34ecb0e6a',{revision:'2',title:'283 舞台培育流程',captions:[
    [280,84,504,40,792,'安排行程，為課程與舞台演出做準備。',24],
    [149,168,138,35,298,'選擇行程',19],
    [423,214,151,29,572,'加入相片卡',18,'#fff'],
    [598,214,380,29,584,'將新的相片卡加入牌庫。',18,'#fff'],
    [423,252,151,29,572,'移除相片卡',18,'#fff'],
    [598,252,380,29,584,'從牌庫移除一張相片卡。',18,'#fff'],
    [423,290,151,29,572,'通告',18,'#fff'],
    [598,290,380,29,584,'消耗精神，獲得經驗。',18,'#fff'],
    [423,327,151,29,572,'休息',18,'#fff'],
    [598,327,380,29,584,'恢復精神。',18,'#fff']
  ]}],
  ['63349704a465c2892c7d07102e225abd47acaf736b6d3b1fe6da326a13d2e289',{revision:'2',title:'283 舞台培育流程',captions:[
    [218,84,605,42,832,'在自主練習中學習心得，提高表演點數！',24],
    [174,148,252,27,432,'消耗經驗即可學習心得。',18],
    [536,148,389,27,524,'忘記心得可取回部分經驗。',18],
    [204,391,670,32,879,'可學習的心得數量有限，挑選適合的心得來應付課程與演出吧。',17,'#bc2869']
  ]}],
  ['37b8d5d5d60aff5a1a3c5e5dabaf8af989a9a0fa09c9c241465dfaab1c3a5cad',{revision:'2',title:'283 舞台培育流程',captions:[
    [302,84,440,42,755,'每個賽季的最後，都有一場舞台演出！',24],
    [221,144,217,54,450,'確認舞台效果後，\\n開始演出。',18],
    [575,152,272,41,856,'取得足夠分數，達成演出目標！',18],
    [356,391,365,31,732,'未達演出目標，本次培育就會結束。',17,'#bc2869']
  ]}],
  ['31d8515d21b840f2a5ed588aea8f55c4ed46dadb4c9cdac87a59d825b9317d7c',{revision:'1',title:'舞台演出玩法',captions:[
    [220,84,600,41,829,'在演出中獲勝，提升演出排名！',24],
    [98,156,211,61,314,'選擇排名較高的對手，\\n挑戰舞台演出！',19],
    [426,162,240,49,673,'每個舞台都以分數決勝負。',19],
    [769,158,211,60,690,'先贏兩個舞台即獲勝，\\n並與對手交換排名。',19]
  ]}],
  ['a0d0a382ec6551e44a8ed61239211cf3cf49465fba0f73c12791fd60cc988586',{revision:'1',title:'成員編成',captions:[
    [221,84,600,41,829,'分別編成挑戰成員與防守成員。',24],
    [187,145,240,55,434,'挑戰成員\\n主動挑戰對手時上場。',20],
    [627,145,213,55,858,'防守成員\\n受到其他玩家挑戰時上場。',20]
  ]}],
  ['5648e41f3f77df2d02e005e37f9a98adffa6a213855ee6c7c878ea32f425aa6f',{revision:'1',title:'賽季與獎勵',captions:[
    [193,84,657,42,860,'提升排名，領取維持排名獎勵與賽季獎勵。',24],
    [84,160,222,55,313,'每小時依目前排名\\n累積演出代幣。',19],
    [402,160,238,55,646,'賽季結束時，\\n依最終排名發放獎勵。',19],
    [734,160,224,55,700,'利用準備期間，\\n為下一個賽季做好準備。',19]
  ]}],
  ['c250eedda21b524eec19d74cd12ddfbb68f446b80dcd20bd73220018c073301f',{revision:'1',title:'演出技能與心得',captions:[
    [97,85,851,42,951,'舞台偶像擁有「283 舞台演出」專用的演出技能。',24],
    [78,162,265,54,345,'不同的舞台偶像\\n擁有各式各樣的演出技能。',19],
    [411,162,217,54,635,'達成條件後，技能就會\\n在演出中自動發動。',19],
    [738,162,225,54,719,'心得的發動方式\\n與 283 舞台培育時相同。',19]
  ]}],
  ['3a0b4dd7c0770c9fb86727eaeb60f6458508210e998fb0d46e43adc63590844e',{revision:'2',captions:[
    [171,85,696,40,878,'在 283 舞台完成培育，偶像就能以「舞台偶像」的身分登場！',25],
    [92,145,200,55,294,'選擇「偶像培育」',20],
    [437,145,218,55,658,'培育偶像四個賽季',20],
    [792,145,192,55,788,'舞台偶像誕生！',20]
  ]}],
  ['9a0b48eac66619e4e850999c06668fe9300b491ed0bf8f5f456f8f45e8f43b3c',{revision:'3',captions:[
    [147,85,746,40,899,'用相片卡組成牌型，提高表演點數！',25],
    [646,143,246,50,625,'學習心得，\\n讓課程與舞台演出更順利！',20],
    [684,398,55,27,742,'點選',16]
  ]}],
  ['cc6e5d668a5ab55ae26bb40e163d1193f4c45768a8bc1c48175d655edbcce18c',{revision:'3',captions:[
    [304,81,428,70,739,'帶著培育好的舞台偶像，\\n參加「283 舞台演出」吧！',24]
  ]}]
]);
async function translateCommonButtons(resource) {
  if (!resource.url || resource.url.startsWith('data:') || resource.url.startsWith('blob:')) return;
  const url = new URL(resource.url, document.baseURI);
  const assetId=url.pathname.startsWith('/assets/') && url.pathname.slice(8);
  const revision=url.searchParams.get('v');
  const banner = revision==='2' && workAreaBanners.get(assetId);
  const lesson=stageLessonPages.get(assetId);
  const help=stageHelpPages.get(assetId);
  const tutorialPage = (revision==='2' && teamTutorialPages.get(assetId))
      || (help && help.revision===revision && help)
      || (lesson && String(lesson[0])===revision && lesson);
  const home = url.pathname === '/assets/7f697481939646e7371fd37596e0055b265b229c4f94dffac38bf51b87fce6a4'
      && url.searchParams.get('v') === '50';
  const idolList = ['/data/image/idol_list_parts.webp','/data/image/idol_list_parts.png'].includes(url.pathname)
      && url.searchParams.get('v') === '3b7e04d';
  const filters = ['/data/image/common_parts_filter.webp','/data/image/common_parts_filter.png'].includes(url.pathname)
      && url.searchParams.get('v') === '6a0a355';
  if (!banner && !tutorialPage && !home && !idolList && !filters && !(url.pathname === '/assets/8f5a4652a6d1d7a160fa53c7c06f245463066358eaf592a4be18e5a7a634f24a'
      && url.searchParams.get('v') === '85')) return;
  const size = banner ? 200 : tutorialPage || (filters ? 828 : idolList ? 874 : home ? 1085 : 1607);
  const cacheKey = banner ? assetId : size;
  let entry = translatedAtlases.get(cacheKey);
  if (entry?.url !== url.href) {
    entry = { url: url.href, result: renderTranslatedAtlas(url,size,filters,idolList,home,tutorialPage,banner) };
    translatedAtlases.set(cacheKey,entry);
  }
  try {
    const result = await entry.result;
    if (result) resource.url = result;
    else if (translatedAtlases.get(cacheKey) === entry) translatedAtlases.delete(cacheKey);
  } catch (error) {
    if (translatedAtlases.get(cacheKey) === entry) translatedAtlases.delete(cacheKey);
    throw error;
  }
}
async function renderTranslatedAtlas(url,size,filters,idolList,home,tutorialPage,banner) {
  const original = new Image();
  original.crossOrigin = 'anonymous';
  original.src = url.href;
  await Promise.all([original.decode(),huninnReady]);
  const width=tutorialPage?1042:size, height=banner?96:tutorialPage?544:size;
  if (original.naturalWidth !== width || original.naturalHeight !== height) return;
  const canvas = document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(original, 0, 0);
  if (banner) {
    ctx.drawImage(original,8,4,1,26,12,4,163,26);
    ctx.textAlign='left';
    ctx.textBaseline='middle';
    ctx.fillStyle='#fff';
    drawLabel(ctx,banner,14,18,157,18);
    return encodeTranslatedCanvas(canvas);
  }
  if (tutorialPage) {
    if (Array.isArray(tutorialPage)) drawStageLesson(ctx,original,tutorialPage);
    else drawTeamTutorial(ctx,original,tutorialPage);
    return encodeTranslatedCanvas(canvas);
  }
  const scale = idolList || filters ? 1 : size / 900;
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [x,y,w,h,lines,outline] of filters ? [
    [257,63,139,27,['建議說明']],
    [462,63,59,27,['篩選']],
    [598,63,97,27,['篩選中']],
    [258,106,94,26,['切換資訊']],
  ] : idolList ? [
    [15,546,111,28,['擴充容量'],'#9b541c'],
    [184,552,92,29,['批次保護']],
    [335,552,91,29,['批次保護']],
    [289,607,210,32,['批次換成回憶碎片']],
    [284,663,217,30,['批次換成回憶碎片']],
    [634,738,99,34,['訣竅書']],
    [7,790,136,44,['訣竅書']],
    [320,462,98,28,['全選']],
    [12,718,127,39,['全選']],
    [487,504,91,29,['解除保護']],
    [620,504,114,29,['預設組合']],
    [562,608,89,30,['批次移籍']],
    [711,617,91,29,['批次移籍']],
    [593,556,83,30,['批次出售']],
    [757,565,73,28,['批次出售']],
    [154,784,140,59,['培育偶像','休息室']],
    [307,784,140,59,['培育偶像','休息室']],
    [463,808,132,52,['支援偶像','休息室']],
    [613,807,133,53,['支援偶像','休息室']],
  ] : home ? [
    [562,309,112,31,['相簿'],'#92245b'],
    [548,377,91,25,['小遊戲'],'#a44c17'],
    [813,301,80,24,['轉蛋']],
    [812,351,82,24,['對戰演唱會'],'#78295b'],
    [596,712,45,15,['公告']],
    [653,704,43,15,['商店']],
    [828,650,48,15,['任務']],
    [646,652,46,15,['禮物']],
    [736,590,64,23,['偶像']],
    [822,590,66,23,['製作人辦公桌']],
    [523,715,47,20,['工作']],
    [528,813,44,20,['工作']],
    [428,744,45,21,['工作']],
    [280,747,99,25,['培育'],'#92245b'],
    [10,747,110,49,['自動培育中'],'#92245b'],
  ] : [
    [775,725,57,18,['特定商業交易法','資訊揭露']],
    [517,290,73,28,['重新選擇']],
    [432,291,74,26,['確認']],
    [155,507,132,30,['登入']],
    [604,139,71,24,['放棄']],
    [519,181,72,26,['取消']],
    [603,181,73,26,['領取'],'#92245b'],
    [603,221,73,25,['恢復'],'#92245b'],
    [519,375,70,26,['繼續'],'#92245b'],
    [603,373,71,28,['儲存'],'#92245b'],
    [518,335,71,24,['重設'],'#136898'],
    [428,371,74,21,['資料連結'],'#92245b'],
    [429,413,73,22,['隱藏顯示內容']],
    [431,454,69,23,['刪除'],'#136898'],
    [518,417,66,23,['退出'],'#136898'],
    [517,454,69,15,['團體詳情']],
    [605,412,66,23,['選擇'],'#92245b'],
    [601,454,70,23,['設定'],'#92245b'],
    [688,367,73,30,['前往大師','偶像祭'],'#92245b'],
    [685,413,72,23,['前往小遊戲'],'#92245b'],
    [684,454,74,23,['前往任務'],'#92245b'],
    [793,136,66,20,['返回首頁'],'#92245b'],
    [771,177,78,17,['填寫個人資料'],'#92245b'],
    [771,213,78,29,['填寫個人資料','（外部網站）'],'#92245b'],
    [775,254,72,29,['前往 283 舞台'],'#92245b'],
    [772,301,77,20,['前往禮物箱'],'#92245b'],
    [773,344,76,19,['前往培育'],'#92245b'],
    [772,384,76,20,['前往回顧'],'#92245b'],
    [778,425,58,20,['前往出售'],'#92245b'],
    [770,466,75,20,['前往商店'],'#92245b'],
    [316,512,45,21,['詳細資訊']],
    [386,494,75,19,['靈感筆記']],
    [562,495,69,20,['回顧']],
    [640,494,74,20,['前往相簿']],
    [469,537,76,20,['偶像一覽'],'#92245b'],
    [557,537,71,21,['跳過'],'#92245b'],
    [638,537,80,21,['前往試鏡'],'#92245b'],
    [365,578,75,21,['偶像一覽']],
    [453,578,69,21,['發動'],'#92245b'],
    [541,578,64,21,['跳過']],
    [620,573,77,33,['每日任務'],'#92245b'],
    [706,585,76,28,['所需票券','詳細資訊']],
    [807,590,42,20,['是'],'#92245b'],
    [272,91,56,18,['相簿']],
    [221,117,132,12,['回顧與偶像的回憶'],'#51435d'],
    [244,143,77,21,['選項']],
    [205,169,127,13,['調整系統設定'],'#51435d'],
    [237,197,93,23,['同步觀看劇情']],
    [200,223,135,13,['遊玩時可同時播放劇情'],'#51435d'],
    [187,252,101,23,['個人檔案與名片']],
    [156,277,131,13,['編輯及查看個人檔案'],'#51435d'],
    [184,312,103,25,['變更版面配置']],
    [178,366,110,25,['副畫面音量設定']],
    [184,419,101,24,['關閉副畫面']],
    [187,468,70,23,['報名規則']],
    [43,241,87,21,['服裝商店']],
    [9,266,130,13,['兌換及查看特別服裝'],'#51435d'],
    [53,293,77,23,['刪除資料']],
    [9,319,130,13,['刪除已下載的遊戲資料'],'#51435d'],
    [37,344,105,26,['下載資料']],
    [9,373,130,13,['一次下載遊戲資料'],'#51435d'],
    [39,398,103,26,['常見問題（外部連結）']],
    [9,427,130,13,['查看常見問題'],'#51435d'],
    [6,452,135,29,['實況直播規範（外部連結）']],
    [9,480,130,13,['查看遊戲實況指南'],'#51435d'],
    [48,510,83,22,['遊戲說明']],
    [9,533,130,13,['查看遊戲操作說明'],'#51435d'],
    [41,564,97,21,['首頁團體']],
    [9,587,130,13,['編組首頁顯示的團體'],'#51435d'],
    [39,617,102,24,['資訊']],
    [9,641,130,13,['查看各項資訊'],'#51435d'],
    [44,672,94,21,['道具一覽']],
    [9,695,130,13,['查看及使用道具'],'#51435d'],
    [39,720,101,29,['回憶碎片商店']],
    [9,749,130,13,['兌換回憶碎片'],'#51435d'],
    [39,776,103,23,['更換裝置與資料轉移']],
    [9,802,130,13,['設定遊戲資料轉移'],'#51435d'],
    [39,831,103,24,['試聽歌曲與觀看 MV']],
    [9,856,130,13,['播放歌曲與 MV'],'#51435d'],
    [699,8,76,20,['四格漫畫']],
    [676,34,92,11,['閱讀四格漫畫'],'#51435d'],
    [814,9,43,23,['成長']],
    [802,50,68,23,['挑戰'],'#92245b'],
    [805,91,57,22,['清除']],
    [602,93,65,33,['儲存預設']],
    [721,104,56,18,['演出服裝']],
    [735,79,49,18,['切換資訊']],
    [680,98,28,12,['動畫'],'#51435d'],
    [679,111,30,12,['全跳過']],
    [719,57,67,15,['舞台技能']],
    [280,555,73,21,['不同意']],
    [267,597,76,20,['不使用'],'#136898'],
    [271,638,68,21,['使用'],'#92245b'],
    [388,533,72,27,['培育偶像']],
    [470,491,76,29,['培育偶像']],
    [349,614,77,31,['解鎖訣竅書','持有上限'],'#a55d14'],
    [351,146,70,20,['同意'],'#92245b'],
    [433,140,73,32,['儲值萬代','南夢宮代幣'],'#92245b'],
    [519,140,72,32,['購買寶石'],'#a55d14'],
    [351,187,70,21,['全部領取'],'#92245b'],
    [436,187,65,21,['開始'],'#92245b'],
    [363,223,77,16,['僅顯示未持有']],
    [465,223,78,16,['僅顯示未持有'],'#ac3175'],
    [565,223,25,14,['遞增']],
    [306,472,63,22,['刪除'],'#92245b'],
    [353,247,65,31,['更改報名對象'],'#92245b'],
    [436,252,65,22,['變更'],'#92245b'],
    [524,252,60,23,['移除']],
    [827,548,45,22,['使用'],'#92245b'],
    [827,508,45,21,['移籍'],'#136898'],
    [449,621,54,19,['稍後']],
    [527,620,67,21,['開始'],'#92245b'],
    [612,616,65,29,['活動首頁'],'#92245b'],
    [357,661,67,21,['登入'],'#92245b'],
    [438,661,74,22,['重新載入'],'#92245b'],
    [526,661,68,22,['開始'],'#92245b'],
    [609,661,77,22,['前往活動'],'#92245b'],
    [366,702,46,20,['下一步'],'#92245b'],
    [444,703,62,20,['否']],
    [521,699,75,29,['開始培育'],'#92245b'],
    [616,701,59,21,['前往特訓'],'#92245b'],
    [439,745,68,21,['播放'],'#92245b'],
    [528,741,62,28,['支援偶像']],
    [610,745,69,21,['前往偶像祭'],'#92245b'],
    [353,786,73,21,['稍後播放']],
    [439,780,70,32,['MV','（另一版本）'],'#92245b'],
    [606,786,77,21,['前往 Fes Tours'],'#92245b'],
    [529,781,61,28,['支援偶像']],
    [410,828,69,21,['報名規則']],
    [509,828,43,21,['結束'],'#136898'],
    [582,827,70,22,['前往轉蛋'],'#92245b'],
    [425,869,40,19,['儲存']],
    [509,869,43,20,['結束'],'#92245b'],
    [582,869,70,20,['前往說明'],'#92245b'],
  ]) {
    // 延展左側同列的底色，保留漸層及文字區外的圖元。
    ctx.drawImage(original, (x-1)*scale, y*scale, scale, h*scale, x,y,w,h);
    if (idolList && !outline) {
      const selected = [[335,552],[284,663],[7,790],[711,617],[757,565],[307,784],[613,807]]
        .some(([left,top])=>x===left && y===top);
      ctx.fillStyle = selected ? '#fcecf7' : '#eeedf7';
      ctx.fillRect(x,y,w,h);
    }
    if (outline === '#51435d') {
      ctx.fillStyle = '#635572';
      ctx.fillRect(x,y,w,h);
    }
    if ((home && h === 15) || ['遞增','副畫面音量設定'].includes(lines[0])) {
      ctx.fillStyle = '#eeedf7';
      ctx.fillRect(x,y,w,h);
    }
    if (home && lines[0] === '自動培育中') {
      const pink = ctx.createLinearGradient(0,y,0,y+h);
      pink.addColorStop(0,'#ff97d6');
      pink.addColorStop(1,'#f348ab');
      ctx.fillStyle = pink;
      ctx.fillRect(x,y,w,h);
    }
    ctx.fillStyle = outline ? '#fff' : '#514b5a';
    const lineHeight = h / lines.length;

    lines.forEach((line,i)=>{
      const baseline = y+(i+0.5)*lineHeight;
      if (outline) {
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1;
        ctx.lineJoin = 'round';

      }
      drawLabel(ctx,line,x+w/2,baseline,w-2,Math.min(16,lineHeight * 0.85),Boolean(outline));
    });
  }
  return encodeTranslatedCanvas(canvas);
}
function drawStageLesson(ctx,original,[,title,examples,note]) {
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  const intro=examples.length===2 && title==='全新的 283 舞台培育登場！';
  const left=intro?331:260, right=intro?987:900;
  ctx.drawImage(original,left-8,47,8,43,left,47,right-left,43);
  ctx.fillStyle='#514b5a';
  drawLabel(ctx,title,(left+right)/2,69,right-left-10,25);
  ctx.fillStyle='#e7f3ff';
  ctx.fillRect(23,137,996,300);
  const cell=988/examples.length;
  examples.forEach(([[x,y,w,h],description],i)=>{
    const cx=27+cell*(i+.5);
    const scale=Math.min((cell-28)/w,180/h,1.15);
    const width=Math.round(w*scale),height=Math.round(h*scale);
    ctx.drawImage(original,x,y,w,h,Math.round(cx-width/2),Math.round(235-height/2),width,height);
    ctx.fillStyle='#514b5a';
    description.split('\\n').forEach((line,row)=>drawLabel(ctx,line,cx,351+row*28,cell-22,20));
  });
  if (note) {
    ctx.fillStyle='#a42d67';
    drawLabel(ctx,note,521,411,942,18);
  }
}
function drawTeamTutorial(ctx,original,page) {
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  function caption(x,y,w,h,sample,text,size,color='#514b5a') {
    // Tile a clean strip on the same rows to preserve the page's patterned background.
    for (let offset=0;offset<w;offset+=8) {
      const width=Math.min(8,w-offset);
      ctx.drawImage(original,sample,y,width,h,x+offset,y,width,h);
    }
    ctx.fillStyle=color;
    const lines=text.split('\\n');
    const lineHeight=h/lines.length;
    lines.forEach((line,i)=>drawLabel(ctx,line,x+w/2,y+(i+.5)*lineHeight,w-4,size));
  }
  if (page.captions) {
    const headingWidth = page.title === '283 舞台培育流程' ? 410 : 326;
    caption(115,18,headingWidth,46,115+headingWidth+11,page.title || '283 舞台玩法',29,'#fff');
    for (const args of page.captions) caption(...args);
    return;
  }
  caption(113,18,301,46,420,'隊伍編成說明',29,'#fff');
  if (page===1) {
    caption(110,86,829,40,944,'選擇培育偶像和支援偶像，組成你的隊伍。',25);
    caption(58,151,216,34,277,'培育偶像 1 位',21,'#c6256c');
    caption(433,151,198,34,636,'支援偶像 4 位',21,'#207ca6');
    caption(828,262,174,80,1005,'開始培育',24,'#224c82');
    caption(294,391,492,32,790,'四位支援偶像的排列順序決定相片卡的位置。',18,'#c6256c');
  } else if (page===2) {
    caption(46,86,951,38,20,'點選「切換資訊」，即可查看培育偶像與支援偶像的技能效果。',24);
    caption(186,145,175,31,369,'點選「切換資訊」',18);
    caption(677,141,189,34,874,'查看技能詳情',20);
  } else if (page===3) {
    caption(185,85,683,34,875,'修正值越高，對應的基礎能力越容易在課程中成長。',23);
    caption(59,120,929,33,28,'選擇能提升目標能力的隊員，培育出更有魅力的偶像吧！',23);
    caption(224,169,134,27,365,'查看修正值',18);
    caption(647,165,283,30,635,'舞台中的基礎能力提升時，',17);
    caption(658,194,260,22,634,'',16);
    caption(640,217,279,27,623,'加成等於全隊修正值總和',19,'#c6256c');
  } else {
    caption(161,86,719,39,890,'使用「自動編成」，即可自動選出支援偶像。',24);
    caption(99,144,280,49,395,'選好培育偶像，點選「自動編成」',16);
    caption(499,152,153,34,657,'選擇編成方針',17);
    caption(731,139,232,58,707,'自動選出符合方針的支援偶像',16);
    caption(368,391,341,33,719,'培育偶像需由你親自選擇。',18,'#c6256c');
  }
}
async function encodeTranslatedCanvas(canvas) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('圖集編碼失敗');
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
// 新手任務直接顯示伺服器代入數值後的標題，已經沒有可查詢的詞條 ID。
const numberMissions = [
  ['【２８３ステージ】２８３ステージを#回プロデュースしよう','【283 舞台】完成 $1 次舞台培育'],
  ['【２８３ステージ】シーズン#のステージを#回クリアしよう','【283 舞台】通過第 $1 季的舞台 $2 次'],
  ['【２８３ステージ】自主練で「心得」を#回習得しよう','【283 舞台】在自主練習中學習心得 $1 次'],
  ['【２８３ステージ】【残光】田中摩美々を編成して#回クリアしよう','【283 舞台】將【殘光】田中摩美美編入隊伍並通關 $1 次'],
  ...['ハイカード','ワンペア','ツーペア','スリーカード','ストレート','フラッシュ','フルハウス','フォーカード','ストレートフラッシュ','シックスストレート','ファイブカード','フラッシュハウス','フラッシュファイブ'].map(hand=>['【２８３ステージ】役「'+hand+'」を#回確定しよう','【283 舞台】打出「'+stageLines.get(hand)+'」$1 次']),
  ['サポートアイドル#人をLv.#以上にしよう','將 $1 名支援偶像提升至 Lv.$2 或以上'],
  ['Lv.#以上のサポートアイドル#人を編成しよう','編入 $2 名 Lv.$1 或以上的支援偶像'],
  ['シーズン#を#回クリアしよう','通過第 $1 季共 $2 次'],
  ['シーズン#をクリアしよう','通過第 $1 季'],
  ['シーズン#のオーディションすべてに合格しよう','通過第 $1 季的所有試鏡'],
  ['フェスアイドルを#人誕生させよう','培育出 $1 名 Fes 偶像'],
  ['フェスを#回プレイしよう','參加 $1 次偶像祭'],
  ['グレードフェスまたはフェスリハーサルに#回参加しよう','參加分級賽或偶像祭彩排，共 $1 次'],
  ['グレードフェスに参加して、スターを累計#個獲得しよう','在分級賽中累計獲得 $1 顆星'],
  ['ファンを累計で#人獲得しよう','累計獲得 $1 名粉絲'],
  ['ファン数を累計#人以上獲得しよう','累計獲得至少 $1 名粉絲'],
  ['営業を#回しよう','參加 $1 次通告'],
  ['営業を#回完了しよう','完成 $1 次通告'],
  ['予選オーディションに#回合格しよう','通過 $1 次預選試鏡'],
  ['アビリティを#個獲得しよう','習得 $1 項能力'],
  ['思い出レベルを#以上にしてW.I.N.G.に出場しよう','將回憶等級提升至 $1 或以上，並參加 W.I.N.G.'],
  ['プロデューサーLvを#にしよう','將製作人等級提升至 $1'],
  ['イベントミッションを#個達成しよう','完成 $1 項活動任務'],
  ['いずれかのアイドルのTrueEndを#回見よう','觀看任意偶像的 True End 共 $1 次'],
  ['ファン感謝祭でMVPを#回取ろう','在粉絲感謝祭獲得 $1 次 MVP'],
].map(([source,translation])=>[
  new RegExp('^'+source.split('#').map(escapeRegExp).join('([0-9０-９]+(?:[,，][0-9０-９]{3})*)')+'$'),
  translation,
]);
const trainingTickets = new Map([
  ['ゴールド','黃金'],['シルバー','白銀'],['ブロンズ','青銅'],['プラチナ','白金'],
]);
const skillStats = new Map([
  ['Vocal','歌唱'],['ボーカル','歌唱'],['Dance','舞蹈'],['ダンス','舞蹈'],
  ['Visual','視覺'],['ビジュアル','視覺']
]);
function translateSkillEffects(text) {
  const effects = text
    .replace(/(?:(Vocal|Dance|Visual|ボーカル|ダンス|ビジュアル)[＆&])?(Vocal|Dance|Visual|ボーカル|ダンス|ビジュアル)(最大)?([0-9]+(?:[.][0-9]+)?(?:[～〜][0-9]+(?:[.][0-9]+)?)?)倍(?:Appeal|アピール)/g,
      (_,first,stat,max,ratio)=>(max?'最高 ':'')+ratio+' 倍'+(first?skillStats.get(first)+'與':'')+skillStats.get(stat)+'表現')
    .replace(/(?:(Vocal|Dance|Visual|ボーカル|ダンス|ビジュアル)[＆&])?(Vocal|Dance|Visual|ボーカル|ダンス|ビジュアル)([0-9]+(?:[.][0-9]+)?)[%％](UP|DOWN)/g,
      (_,first,stat,percent,direction)=>(first?skillStats.get(first)+'與':'')+skillStats.get(stat)+(direction==='UP'?'提升 ':'下降 ')+percent+'%')
    .replace(/(ボーカル|ダンス|ビジュアル)アピール([IVXⅠ-Ⅹ]+[+＋]*)/g,
      (_,stat,rank)=>skillStats.get(stat)+'表現 '+rank);
  return effects===text ? text : effects.replace(/\\[([0-9]+)(?:回合|ターン)\\]/g,'（持續 $1 回合）');
}
const rewardNames = new Map([
  ['フェスP','偶像祭點數'],['FesP','偶像祭點數'],
  ['秘密のメモ帳','秘密筆記本'],['モーニングコミュパン','晨間交流吐司'],
  ['こんがりモーニングコミュパン','香烤晨間交流吐司'],['スペシャルモーニングコミュパン','特製晨間交流吐司'],
  ['SSR or SR確定ガシャチケット','SSR 或 SR 必得轉蛋券'],
  ['フェザージュエル','羽翼寶石'],['羽石','羽翼寶石'],
  ...['営業ミニコミュ','メモリーチャーム','はづきさんシール'].map(name=>[name,missingTranslations.get(name)])
]);
for (const [jp,tw] of [
  ['283プロ','283 事務所'],['イルミネーションスターズ','illumination STARS'],
  ['アンティーカ','L’Antica'],['放課後クライマックスガールズ','放課後 Climax Girls'],
  ['アルストロメリア','ALSTROEMERIA'],['ストレイライト','Straylight'],
  ['ノクチル','noctchill'],['シーズ','SHHis'],['コメティック','CoMETIK']
]) {
  for (const [item,label] of [['キーホルダー','鑰匙圈'],['タオル','毛巾'],['Tシャツ','T 恤']]) {
    rewardNames.set(jp+'の'+item,tw+' '+label);
  }
  for (const space of ['',' ','　']) {
    for (const title of ['営業称号','營業稱號']) rewardNames.set(jp+space+title,tw+' 通告稱號');
  }
}
const trainingKinds={ボーカル:'歌唱',ダンス:'舞蹈',ビジュアル:'魅力',ユニット:'團隊'};
const trainingStats={Vo:'Vo',Da:'Da',Vi:'Vi',Vocal:'Vo',Dance:'Da',Visual:'Vi',SP:'SP',体力:'體力',體力:'體力'};
function translateSupportTraining(text) {
  const mastery=/^(ボーカル|ダンス|ビジュアル|ユニット)(滞在)?マスタリー(Vo|Da|Vi|SP|体力|體力)?(上限)?$/.exec(text);
  if (mastery) return trainingKinds[mastery[1]]+(mastery[2]?'出席':'')+'精通'+
    (mastery[3]?'（'+trainingStats[mastery[3]]+(mastery[4]||'')+'）':'');
  const attendance=/^(ボーカル|ダンス|ビジュアル)レッスン滞在率が(小|中|大)UP$/.exec(text);
  if (attendance) return ({小:'小幅',中:'適度',大:'大幅'})[attendance[2]]+'提高出現在'+trainingKinds[attendance[1]]+'課程的機率';
  const party=/^行動した場所に自分以外のユニットメンバーがいると1人につき(Vocal|Dance|Visual|SP|体力|體力)(上限)?[+＋]?([0-9]+)(回復)?$/.exec(text);
  if (party) return '同一地點每多一位同組成員，'+(party[4]?'恢復 '+party[3]+' 點體力':trainingStats[party[1]]+(party[2]||'')+' +'+party[3]);
  const rest=/^「休む」を選択時に([0-9]+)%の確率で[体體]力回復量[+]([0-9]+)$/.exec(text);
  if (rest) return '選擇休息時，有 '+rest[1]+'% 機率額外恢復 '+rest[2]+' 點體力';
  const save=/^レッスンかお仕事を選択する時に([0-9]+)%の確率で[体體]力消費量[-−]([0-9]+)%$/.exec(text);
  if (save) return '上課或工作時，有 '+save[1]+'% 機率減少 '+save[2]+'% 體力消耗';
}
function s2t(text) {
  if (!text || typeof text !== 'string') return text;
  const source = text;
  if (missingTranslations.has(text)) return missingTranslations.get(text);
  if (rewardNames.has(text)) return rewardNames.get(text);
  if (text.startsWith('W.I.N.G.')) {
    const difficulty = /^W[.]I[.]N[.]G[.][編篇]?\\s*(ビギナー|ミドル|マスター)(?:モード)?$/.exec(text);
    if (difficulty) return 'W.I.N.G. 篇・'+{ビギナー:'初級',ミドル:'中級',マスター:'大師'}[difficulty[1]];
  }
  if (text.startsWith('エリア')) {
    const area = /^エリア[ 　]*([0-9０-９]+)$/.exec(text);
    if (area) return '區域 '+area[1];
  }
  if (/^[0-9 :.,%/+−-]+$/.test(text)) return text;
  if (s2tCache.has(text)) return s2tCache.get(text);
  if (text.includes('上限') && text.startsWith('每月')) {
    const monthly = /^每月上限[ 　]*(兌換|購買)上限$/.exec(text);
    if (monthly) return cacheConversion(source,monthly[1]==='兌換'?'每月限換':'每月限購');
  }
  if (text.startsWith('マニー')) {
    const money = /^マニー[ 　]*[×x][ 　]*([0-9][0-9,]*)$/.exec(text.normalize('NFKC'));
    if (money) return cacheConversion(source,'金幣 ×'+money[1]);
  }
  if (text.startsWith('キャッチコピー') || /^[称稱][号號]/.test(text)) {
    const key = dialogueKey(text).replace(/[ 　]/g,'').normalize('NFKC');
    const item = /^(キャッチコピー|[称稱][号號])「([^」]+)」(です)?(?:\\[(限1人1個|お1人様1個まで)\\])?$/.exec(key);
    if (item) {
      const names = {
        'わたしが世界一!':'我是世界第一！',
        '大舞台の常連名プロデューサー':'大舞台的常客・名製作人',
        'はなまるアイドル認定!':'滿分偶像認證！',
        'はなまるアイドル':'滿分偶像',
        'イケてるアイドル':'超有型偶像'
      };
      const label = names[item[2].replace('大舞臺','大舞台')];
      if (label) {
        const kind = item[1]==='キャッチコピー'?'宣傳標語':'稱號';
        return cacheConversion(source,(item[3]?'可獲得':'')+kind+'「'+label+'」'+(item[3]?'。':'')+(item[4]?'\\n每人限換 1 個。':''));
      }
    }
  }
  if (text.startsWith('デザイナーズノート') || text.startsWith('エスペランルトゥール')) {
    const key = dialogueKey(text).replace(/[ 　]/g,'');
    const note = /^デザイナーズノートVol\\.([0-9]+)[〜～~](?:灯織|燈織|千雪)[〜～~]$/.exec(key);
    if (note) return cacheConversion(source,'設計師筆記 Vol.'+note[1]+' ～'+(key.includes('千雪')?'千雪':'燈織')+'～');
    const design = /^エスペランルトゥール[・･](ココア|ミルク)(灯織|燈織|千雪)についてのデザイナーコメントを見ることができます(?:[\\[［](?:限1人1個|お1人様1個まで)[\\]］])?$/.exec(key);
    if (design) {
      const idol=design[2]==='千雪'?'千雪':'燈織';
      const colour=design[1]==='ココア'?'可可':'牛奶';
      return cacheConversion(source,'可閱讀設計師對'+idol+'的「希望薄紗・'+colour+'」服裝所寫的設計筆記。'+(/[\\[［]/.test(key)?'\\n每人限換 1 個。':''));
    }
  }
  if (text.startsWith('メンタルキュア')) {
    const cure=/^メンタルキュア[ 　]*([Ⅰ-ⅩIVX]+)([＋+]*)$/.exec(text);
    if (cure) return cacheConversion(source,'精神療癒 '+cure[1]+cure[2]);
  }
  if (text.startsWith('Mental') || text.startsWith('メンタル')) {
    const recovery=/^(?:Mental|メンタル)(?:恢復|恢复|回復) *([0-9]+(?:[.][0-9]+)?)%$/.exec(text.normalize('NFKC'));
    if (recovery) return cacheConversion(source,'恢復 '+recovery[1]+'% 精神');
  }
  if (text.includes('マスタリー') || text.includes('滞在率') || text.startsWith('行動した場所に') ||
      text.startsWith('「休む」を選択時に') || text.startsWith('レッスンかお仕事を選択する時に')) {
    const effect=translateSupportTraining(text.normalize('NFKC').replace(/[ 　]/g,''));
    if (effect) return cacheConversion(source,effect);
  }
  if (text.includes('Appeal') || text.includes('アピール') || text.includes('UP') || text.includes('DOWN')) {
    text = translateSkillEffects(text);
  }
  if (text.startsWith('Produce') || text.startsWith('プロデュース開始時に絆')) {
    const bond = /^(?:Produce(?:开始时羁绊|開始時羈絆)|プロデュース開始時に絆)[ 　]*[+＋]([0-9０-９]+)$/.exec(text);
    if (bond) return cacheConversion(source,'開始培育時，羈絆增加 '+bond[1]);
  }
  if (text.endsWith('アイドルです') && text.includes('イベント報酬')) {
    const reward = /^([0-9０-９]+)年([0-9０-９]+)月開催の([^「」]+?)\\s*「([^「」]+)」の\\s*イベント報酬([SP])-(SSR|SR|R)アイドルです$/.exec(text);
    if (reward && missingTranslations.has(reward[3])) {
      const kind=missingTranslations.get(reward[3]);
      return cacheConversion(text,reward[1]+' 年 '+reward[2]+' 月'+kind+'「'+reward[4]+'」\\n可獲得的 '+reward[6]+' '+(reward[5]==='S'?'支援':'培育')+'偶像。');
    }
  }
  if (text.startsWith('グレードフェスまたは')) {
    const entry = /^グレードフェスまたは[参參]加([0-9０-９]+)次Fes彩排$/.exec(text);
    if (entry) return cacheConversion(text,'參加分級賽或偶像祭彩排，共 '+entry[1]+' 次');
  }
  if (text.includes('Fes彩排')) {
    const entry = /^[参參]加(?:(EASY|NORMAL|HARD|VERY ?HARD)(以上)?的)?Fes彩排[並并](.+)$/.exec(text);
    if (entry) {
      const difficulty = entry[1] ? ' '+entry[1].replace('VERYHARD','VERY HARD')+(entry[2]?' 或以上難度的':' 難度的') : '';
      const place = /^取得([0-9０-９]+)次第([0-9０-９]+)位$/.exec(entry[3]);
      const achievement = /^[达達]成([0-9０-９]+)次(.+)$/.exec(entry[3]);
      if (place) return cacheConversion(text,'在'+difficulty+'偶像祭彩排中取得第 '+place[2]+' 名，共 '+place[1]+' 次');
      if (achievement) {
        const name = achievement[2].replace('Link Appeal','連結表現').replace('Perfect Live','完美演出');
        const action = name==='連結表現'?'使出':'達成';
        return cacheConversion(text,'在'+difficulty+'偶像祭彩排中'+action+' '+achievement[1]+' 次'+s2t(name));
      }
    }
  }
  if (text.startsWith('プチセレクションチケット')) {
    const ticket = /^(プチセレクションチケット)([ 　\\s]*\\[[0-9０-９]+[/][0-9０-９]+\\])$/.exec(text);
    if (ticket) return cacheConversion(text,missingTranslations.get(ticket[1])+ticket[2]);
  }
  if (text.startsWith('进行') || text.startsWith('進行')) {
    const mission = /^(?:进行|進行)([0-9０-９]+)次(Fes|营业|營業)$/.exec(text);
    if (mission) return cacheConversion(text,'參加 '+mission[1]+' 次'+(mission[2]==='Fes'?'偶像祭':'通告'));
  }
  if (text.startsWith('参加排位Fes') || text.startsWith('參加排位Fes')) {
    const stars = /^(?:参加|參加)排位Fes累[計计][獲获]得([0-9０-９]+)[個个]星星$/.exec(text);
    if (stars) return cacheConversion(text,'在分級賽中累計獲得 '+stars[1]+' 顆星');
  }
  if (/[0-9０-９]$/.test(text)) {
    const stack = /^(.+?)([ 　]*[×x][ 　]*[0-9０-９,，]+)$/.exec(text);
    if (stack && rewardNames.has(stack[1])) return cacheConversion(text,rewardNames.get(stack[1])+stack[2]);
  }
  if (text.includes('２８３ステージ') || text.includes('AXE8')) {
    const key = dialogueKey(text).replace(/[　 ]/g,'');
    if (missingTranslations.has(key)) return cacheConversion(text,missingTranslations.get(key));
    const cardBack = /^２８３ステージで設定できるフォトカードの裏面です(?:\\[お1人様([0-9]+)個まで\\])?$/.exec(key);
    if (cardBack) return cacheConversion(text,'可在 283 舞台設定的相片卡牌背。'+(cardBack[1] ? '\\n每人限換 '+cardBack[1]+' 個。' : ''));
  }
  if (text.includes('【')) {
    const card = /^(【[^】]+】)([ 　\\r\\n]*)([^【】]*)$/.exec(text);
    if (card) text = (missingTranslations.get(card[1]) || card[1]) + card[2] + (missingTranslations.get(card[3]) || card[3]);
    text = text.replaceAll('放課後スノーガールズ！','放學後的雪地少女！')
      .replaceAll('迷走チョコロード','迷途巧克力之路');
    if (text.endsWith('を最大まで特訓しよう')) text = '將' + text.replace(/を最大まで特訓しよう$/,'特訓至最高階段');
  }
  if (text.includes('トレーニングチケット')) {
    const ticket = /^(ゴールド|シルバー|ブロンズ|プラチナ)トレーニングチケット([ 　]*[×x][ 　]*[0-9０-９,，]+)?$/.exec(text);
    if (ticket) return trainingTickets.get(ticket[1]) + '訓練券' + (ticket[2] || '');
  }
  if (/[0-9０-９]/.test(text) && /[ぁ-んァ-ヶ]/.test(text)) {
    for (const [pattern,translation] of numberMissions) {
      if (!pattern.test(text)) continue;
      const result = text.replace(pattern,translation);
      return cacheConversion(text,result);
    }
  }
  // PIXI 有時收到已代入數量的文字，此時無法再用原始詞條鍵查表。
  const countLabel = /^([0-9０-９]+(?:[,，][0-9０-９]{3})*)枚$/.exec(text);
  if (countLabel) return countLabel[1] + '張';
  const knowHowLabel = /^ノウハウ([0-9０-９]+)$/.exec(text);
  if (knowHowLabel) return '訣竅' + knowHowLabel[1];
  let str = text.replace(regexPhrases, matched => phraseMap.get(matched) || matched);
  let res = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    res += s2tMap.get(ch) || ch;
  }
  if (res.includes('有棲川')) res = res.replaceAll('有棲川','有栖川');
  return cacheConversion(source,res);
}

const TW_FONT_FAMILY = '"SCZH Huninn", sans-serif';
const huninnReady = (async () => {
  try {
    const url = GM_getResourceURL('huninn');
    const face = new FontFace('SCZH Huninn',
      'local("jf open 粉圓 2.1"), local("jf-openhuninn-2.1"), url("' + url + '")');
    await face.load();
    document.fonts.add(face);
  } catch (error) {
    console.warn('[ShinyColors-TW] 粉圓字型載入失敗',error);
  }
})();

(function localizeCookieNotice() {
  function convert(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement || node.parentElement.closest('script,style')) continue;
      const translated = s2t(node.data);
      if (translated !== node.data) node.data = translated;
    }
  }
  function attach() {
    const root = document.getElementById('onetrust-consent-sdk');
    if (!root) return;
    waiting.disconnect();
    convert(root);
    new MutationObserver(() => convert(root)).observe(root, {
      subtree: true, childList: true, characterData: true
    });
  }
  const waiting = new MutationObserver(attach);
  waiting.observe(document, { subtree: true, childList: true });
  attach();
})();
`;

// ⚠️ 注意：這裡讀的是「已注入過的輸出檔本身」，repo 內沒有保存未修改過的原廠遊戲程式碼。
// 若遊戲官方更新了 ji()/Wi 的原始邏輯，下方的正則比對可能會抓不到目標（見下方的比對失敗防呆）。
// 真的遇到官方更新導致比對失敗時，建議先手動另存一份「當次原始（未注入）程式碼」快照，
// 當作之後 diff 新舊官方邏輯差異的基準，不要直接在舊的注入結果上硬套新邏輯。
// 讀取原始主體邏輯
let currentCode = fs.readFileSync(path.join(__dirname, 'ShinyColors-enza-userscript-Traditional-Mandarin.user.js'), 'utf8');

const logicStartIndex = currentCode.indexOf('var e="undefined"!=typeof globalThis');
if (logicStartIndex === -1) {
  console.error('Logic start not found!');
  process.exit(1);
}

let mainLogic = currentCode.slice(logicStartIndex);
mainLogic = mainLogic.replace('const r=await t.apply(this,e),n=e[0];if(!n)return r;if(T.dev&&n.includes("/assets/json/")',
  'const r=await t.apply(this,e),n=e[0];translateStageTracks(r);if(!n)return r;if(T.dev&&n.includes("/assets/json/")');
// 劇情字幕和劇情工具共用 Canvas 的字型。
mainLogic = mainLogic.replace(/font-family: "jf-openhuninn-2\.1"[^;]+;/g,
  'font-family: "SCZH Huninn", sans-serif;');

// 首頁回傳多項已完成的新手任務，W.I.N.G. 任務則另外回傳單一物件。
// 沿用任務頁的處理函式，同時翻譯標題、說明與獎勵道具。
mainLogic = mainLogic.replace(
  't&&(t.clearedLectureMission&&Fo([t.clearedLectureMission]),t.progressLectureMission&&Fo([t.progressLectureMission]))',
  't&&(t.clearedLectureMission&&Fo([t.clearedLectureMission]),t.progressLectureMission&&Fo([t.progressLectureMission]),Fo(t.clearedBeginnerLectureMissions),t.clearedWingLectureMission&&Fo([t.clearedWingLectureMission]))'
);

// 空譯文與原文仍可交給本地詞表，包含遊戲以 CR 傳入的多行台詞。
mainLogic = mainLogic.replace('return t.has(n)&&(r=t.get(n)),r},Ci=',
  'const translated=t.get(n);return typeof translated==="string"&&translated.trim()&&translated!==n?translated:missingTranslations.get(n)||r},Ci=');

// 先記住遊戲當下的人數，避免遠端舊詞條覆寫教學台詞。
mainLogic = mainLogic
  .replace('hi.map((e,t)=>[e,B(r[t])])','hi.map((e,t)=>[e,profileLabels[e]||B(r[t])])')
  .replace('for(let t in e)e[t]=U(e[t]);pi.set(t,e)',
    'for(let t in e){const raw=e[t];e[t]=((t==="hobby"||t==="specialty")&&profilePhrases.get(raw))||U(raw)}pi.set(t,e)');

mainLogic = mainLogic
  .replace('if(e){applyBundledPhrases(e);wi=await', 'if(e){const originalIntro=e["tutorial.openingMessage.mes7"];applyBundledPhrases(e);wi=await')
  .replace('intro=e[introKey]?.match(', 'intro=originalIntro?.match(')
  .replace('for(let[t,r]of wi)e[t]=s2t(r);', 'for(let[t,r]of wi)if(Object.prototype.hasOwnProperty.call(e,t))e[t]=s2t(r);');

mainLogic = mainLogic
  .replace('})(e);const o=await ps();if(t){await fillStoryGaps',
    '})(e);const o=await ps().catch(error=>{J(error);return new Map});if(t){await fillStoryGaps')
  .replace('for(let e of r)await Ia(e)}catch(e){J(e)}return r',
    'for(let e of r)await Ia(e)}catch(e){J(e);for(const track of r){for(const field of ["text","select"]){const value=track?.[field];if(typeof value==="string"){const local=missingTranslations.get(W(value));if(local)track[field]=local}}}}return r');
mainLogic = mainLogic
  .replace(/(?:n\.includes\("\/produce_communication_judges\/"\)\|\|)*n\.includes\("\/produce_communication_auditions\/"\)/,
    'n.includes("/produce_communication_judges/")||n.includes("/produce_communication_auditions/")')
  .replace('translateStageTracks(r);if(!n)return r;', 'const reviewed=reviewedStoryFields(r,n);if(!n)return r;')
  .replace('translateStageTracks(r);const reviewed=reviewedHomeFields(r,n);','const reviewed=reviewedStoryFields(r,n);')
  .replace('if(local)track[field]=local}}}}return r', 'if(local)track[field]=local}}}}if(reviewed.length&&!Wa.preview.has(n.replace(/^\\/assets\\/json\\//,"")))for(const [track,field,text] of reviewed)track[field]=text;return r');

mainLogic = mainLogic
  .replace('["PHRASE",e=>{var t,r;return null==e||null===(t=e.A)||void 0===t||null===(r=t._polyglot)||void 0===r?void 0:r.phrases}]',
    '["PHRASE",e=>typeof e?.A?.init==="function"&&typeof e.A.transformPhrase==="function"&&"_polyglot" in e.A]')
  .replace('e?.A&&"_polyglot" in e.A&&typeof e.A.init==="function"&&typeof e.A.transformPhrase==="function"',
    'typeof e?.A?.init==="function"&&typeof e.A.transformPhrase==="function"&&"_polyglot" in e.A')
  .replace('["PHRASE",e=>e.A._polyglot.phrases]', '["PHRASE",e=>e.A]')
  .replace('const e=await Oa("PHRASE");if(e)', 'const e=await gamePhrasesReady(await Oa("PHRASE"));if(e)');

// 遠端清單無法讀取時，用已核對的模組編號及既有型別檢查啟用本地翻譯。
mainLogic = mainLogic.replace('const Oa=async e=>{const{moduleId:t}=await Kr;',
  'const Oa=async e=>{let manifest;try{manifest=await Kr}catch(error){J(error)}if(!manifest?.moduleId){const ids={AOBA:77528,PHRASE:40257,SCENARIO:11254,WEBP:1025,TRACK_MANAGER:16375};try{const mod=Aa(ids[e]);return Ca.get(e)(mod)?ja.get(e)(mod):null}catch{return null}}const t=manifest.moduleId;');

// 先套用封裝譯文，讓網路詞表延遲或失敗時仍有中文可顯示。
mainLogic = mainLogic.replace('Oa("PHRASE");if(e){wi=await', 'Oa("PHRASE");if(e){applyBundledPhrases(e);wi=await');

mainLogic = mainLogic
  .replace('else{await translateCommonButtons(this);J(this.name,this.url)}', 'else J(this.name,this.url)')
  .replace(/n=await Pi\(\)(?:\.catch\(error=>\{J\(error\);return new Map\}\))?;if\(Ni\)return/,
    'n=Pi().catch(error=>{J(error);return new Map});if(Ni)return')
  .replace('else n.has(null===', 'else (await n).has(null===')
  .replace('v=${n.get(this.name.replace("images/",""))}', 'v=${(await n).get(this.name.replace("images/",""))}')
  .replace('if(e!=="image")return o.call(this,e);T.dev&&"image"===e&&$i',
    `if(e!=="image")return o.call(this,e);if(this.name?.startsWith("images/tips/")||this.name?.startsWith("images/content/poker/tutorial/")){
    const original=this.url;
    try{await translateCommonButtons(this)}catch(error){J(error)}
    if(this.url!==original)return o.call(this,e);
  }T.dev&&"image"===e&&$i`)
  .replace('catch(e){J(e)}return o.call(this,e)},Ni=!0',
    'catch(e){J(e)}if(e==="image"){try{await translateCommonButtons(this)}catch(error){J(error)}}return o.call(this,e)},Ni=!0');

// 圖集版本是查詢參數，其他參數的排列不應令同版本的翻譯圖失效。
mainLogic = mainLogic.replace(
  'this.url.endsWith("v="+e.version)',
  'new URL(this.url,document.baseURI).searchParams.get("v")===e.version'
);

// 腳本自己的提示有些直接送到選單、錯誤訊息或開發主控台。
mainLogic = mainLogic
  .replaceAll('BGM後台播放', ' BGM 背景播放')
  .replace('加载${e}超时', '載入 ${e} 逾時')
  .replace('这段剧情由 ${s}(LLM) 机翻', '本段劇情由 ${s}（LLM）機器翻譯')
  .replace('查询到的图片：', '找到的圖片：');

// 姓名會直接寫回角色資料，建立姓名表時便將譯名統一為繁中。
mainLogic = mainLogic.replace(
  'for(let[r,n]of t){const t=r.split(" "),o=n.split(" ");',
  'for(let[r,name]of t){const n=s2t(name),t=r.split(" "),o=n.split(" ");'
);

// 能力篩選也會回傳斜線分隔的複合標籤，每個片段都要查本地補譯。
mainLogic = mainLogic.replace(
  'e.split("/").map(e=>a(e,t)).join("/")',
  'e.split("/").map(part=>{const value=a(part,t);return value===part?(missingTranslations.get(part)||part):value}).join("/")'
);

// 共用表可能以空字串或日文原句佔位，讓下一個來源繼續提供譯文。
mainLogic = mainLogic.replace(
  't.has(i)?e[a]=s2t(t.get(i)):r.has(i)?e[a]=s2t(r.get(i)):missingTranslations.has(i)?e[a]=missingTranslations.get(i):(n.push({key:a,index:s}),o.push(i))',
  '(()=>{const translated=[t.get(i),r.get(i)].find(value=>typeof value==="string"&&value.trim()&&value!==i) || missingTranslations.get(i);if(translated)e[a]=s2t(translated);else{n.push({key:a,index:s});o.push(i)}})()'
);
mainLogic = mainLogic.replace('t.has(n)&&(s=t.get(r.select))', 't.has(n)&&(s=t.get(n))');

// 替換 ji 函數，在 PIXI Text 渲染時注入 TW_FONT_FAMILY
const oldJiPattern = /async function ji\(\)\{[\s\S]*?Reflect\.set\(this,"_text",t\),r\.call\(this,e\);\s*\}\s*\};\s*\}/;
const newJiCode = `async function ji(){
  const e=await Oa("AOBA");
  await huninnReady;
  installButtonFrames(e);
  await Promise.all([
    (async()=>{if(!Ei){ki=await _i();const common=await un();ki=new Map([...common,...ki]);Ei=true}Si=ki})().catch(J),
    (async()=>{xi=await gs()})().catch(J)
  ]);
  
  const t=e.Text.prototype.typeText;
  e.Text.prototype.typeText=function(...e){
    const r=e[0];
    if(this._style){
      this._style.fontFamily=TW_FONT_FAMILY;
      this._style.fontWeight='normal';
    }
    return e[0]=Ci(r,!0),t.apply(this,e);
  };
  
  const r=e.Text.prototype.updateText;
  e.Text.prototype.updateText=function(e){
    if(this._style && (this._style.fontFamily!==TW_FONT_FAMILY || this._style.fontWeight!=='normal')){
      this._style.fontFamily=TW_FONT_FAMILY;
      this._style.fontWeight='normal';
      this.dirty=!0;
    }
    if(this.localStyleID!==this._style.styleID&&(this.dirty=!0,this._style.styleID),this.dirty||!e){
      T.dev,0;
      const t=Ci(this._text);
      return Reflect.set(this,"_text",t),r.call(this,e);
    }
  };
}`;

mainLogic = mainLogic.replace(oldJiPattern, newJiCode);
// 字幕與狀態提示只顯示文字，底下的遊戲仍須接收滑鼠和觸控事件。
for (const [selector,firstProperty] of [['#sczh-trans-cover','color'],['#sczh-aitrans-hint','background-color']]) {
  mainLogic = mainLogic.replace(selector+' {\\n    '+firstProperty+':',
    selector+' {\\n    pointer-events: none;\\n    '+firstProperty+':');
}
mainLogic = mainLogic.replace('const Ii=[],Ai=', 'const Ai=')
  .replace(/,Ci=\(e,t=!1\)=>\{if\("string"!=typeof e\)return e;let r=e;return e\.trim\(\)[^\n]*?s2t\(r\)\};async function ji\(/,
    ',Ci=translateRenderedText;async function ji(');

// 保留 loader 的原型鏈、非列舉方法及既有實例，只覆寫需要的載入方法。
mainLogic = mainLogic.replace('e.loaders.Resource.prototype=Object.assign({},e.loaders.Resource.prototype);','');
mainLogic = mainLogic.replace('const o=await Li();if("image"===e){','if("image"===e){const o=await Li();');
mainLogic = mainLogic.replace('e.loaders.Resource.prototype._loadElement=async function(e){T.dev',
  'e.loaders.Resource.prototype._loadElement=async function(e){if(e!=="image")return o.call(this,e);T.dev');

// 替換 Wi 函數
const oldWiPattern = /const Ui=[\s\S]*?document\.body\.appendChild\(e\);?\s*\};/;
const newWiCode = `const Ui=e=>{},
Hi=(e,t)=>\`/data/font/\${e}.woff2?v=\${t[\`font/\${e}.woff2\`]}\`,
Wi=async()=>{};`;

mainLogic = mainLogic.replace(oldWiPattern, newWiCode);

// 完成度檢查：驗證「輸出有沒有該有的特徵」，而不是「有沒有比對到舊樣式」。
// 本檔是冪等的：跑過一次之後，上面兩個舊樣式就不會再比對到
// （例如 oldWiPattern 找的 document.body.appendChild(e) 只存在於未注入過的
// 上游原始碼），那是正常的 no-op，不是錯誤。
// 若改成檢查「有沒有比對到」，第二次編譯就會誤判失敗。
const endStateChecks = [
  { name: '字幕點擊穿透', ok: mainLogic.includes('#sczh-trans-cover {\\n    pointer-events: none;') },
  { name: '翻譯提示點擊穿透', ok: mainLogic.includes('#sczh-aitrans-hint {\\n    pointer-events: none;') },
  { name: '逐字顯示翻譯', ok: mainLogic.includes('Ci=translateRenderedText;') },
  { name: 'ji 的字型注入（TW_FONT_FAMILY）', ok: mainLogic.includes('TW_FONT_FAMILY') },
  { name: 'Wi 的字型載入攔截', ok: /Wi=async\(\)=>/.test(mainLogic) },
];
const failedChecks = endStateChecks.filter(c => !c.ok);
if (failedChecks.length) {
  console.error('編譯中止：輸出缺少下列必要結構，可能遊戲原始碼已變更：');
  failedChecks.forEach(c => console.error('  - ' + c.name));
  process.exit(1);
}

// 字典完整性檢查：sChars/tChars 是兩條必須等長、同索引對應的平行陣列，
// 這個格式本身抓不出自己的錯位（b4d5be1 版的「艺 → 豔」就是這樣來的）。
const dictProblems = [];
if (dict.sChars.length !== dict.tChars.length) {
  dictProblems.push(`sChars(${dict.sChars.length}) 與 tChars(${dict.tChars.length}) 長度不一致，字元對應會整批錯位`);
}
const seenChar = new Set();
for (const ch of dict.sChars) {
  if (seenChar.has(ch)) dictProblems.push(`sChars 出現重複字元「${ch}」，後者會覆蓋前者`);
  seenChar.add(ch);
}
const seenPhrase = new Set();
for (const [s] of dict.phrases) {
  if (seenPhrase.has(s)) dictProblems.push(`phrases 出現重複詞條「${s}」，後者會覆蓋前者`);
  seenPhrase.add(s);
}
if (dictProblems.length) {
  console.error('編譯中止：s2t_dict.json 完整性檢查未通過：');
  dictProblems.forEach(p => console.error('  - ' + p));
  process.exit(1);
}

const header = `// ==UserScript==
// @name         偶像大師 Shiny Colors 繁體中文化與字體增強插件 (ShinyColors-enza-userscript-Traditional-Mandarin)
// @namespace    https://github.com/vulm30/ShinyColors-enza-userscript-Traditional-Mandarin
// @version      ${scriptVersion}
// @description  偶像大師 Shiny Colors 繁體中文（Traditional Mandarin）漢化與字體增強腳本。基於 biuuu/ShinyColors 漢化專案衍生，整合 OpenCC 繁中詞庫即時轉換、優先套用「jf open 粉圓 2.1」字型並保持字形比例。
// @icon         https://shinycolors.enza.fun/icon_192x192.png
// @author       biuuu (Original Author)
// @homepage     https://github.com/sknctk/ShinyColors-enza-userscript-Traditional-Mandarin
// @supportURL   https://github.com/sknctk/ShinyColors-enza-userscript-Traditional-Mandarin/issues
// @updateURL    https://raw.githubusercontent.com/sknctk/ShinyColors-enza-userscript-Traditional-Mandarin/main/ShinyColors-enza-userscript-Traditional-Mandarin.user.js
// @downloadURL  https://raw.githubusercontent.com/sknctk/ShinyColors-enza-userscript-Traditional-Mandarin/main/ShinyColors-enza-userscript-Traditional-Mandarin.user.js
// @match        https://shinycolors.enza.fun/*
// @run-at       document-start
// @resource     huninn https://raw.githubusercontent.com/justfont/open-huninn-font/master/font/jf-openhuninn-2.1.ttf
// @grant        GM_getResourceURL
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @connect      api.interpreter.caiyunai.com
// @connect      translate.google.cn
// @connect      fanyi.baidu.com
// @connect      cdn.jsdelivr.net
// ==/UserScript==
/*
 * =========================================================================
 * 偶像大師 Shiny Colors 繁體中文化與字體增強插件
 * (ShinyColors-enza-userscript-Traditional-Mandarin)
 *
 * 專案首頁: https://github.com/sknctk/ShinyColors-enza-userscript-Traditional-Mandarin
 * 授權條款: MIT License
 *
 * 致謝與第三方開源聲明 (Credits & Acknowledgements):
 * 1. 漢化主框架與資料攔截: 原作者 biuuu (https://github.com/biuuu/ShinyColors) - MIT License
 * 2. 繁簡中文轉換詞庫與字符對照: OpenCC 開放中文轉換 (https://github.com/BYVoid/OpenCC) - Apache 2.0 License
 * 3. 預設推薦字型: justfont / jf open 粉圓 (https://justfont.com/huninn/) - SIL Open Font License 1.1
 * =========================================================================
 */
!function(){"use strict";
console.info('[ShinyColors-TW] 已載入繁中腳本 ${scriptVersion}');
`;

const finalScript = header + s2tEngineCode + '\n' + mainLogic;

const dest1 = path.join(__dirname, 'ShinyColors-enza-userscript-Traditional-Mandarin.user.js');

fs.writeFileSync(dest1, finalScript, 'utf8');

console.log('Successfully compiled', path.basename(dest1));
const scriptBytes = Buffer.byteLength(finalScript, 'utf8');
console.log('File size:', scriptBytes, 'bytes (~', Math.round(scriptBytes / 1024), 'KiB)');
