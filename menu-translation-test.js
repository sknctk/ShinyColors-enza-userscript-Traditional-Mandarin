const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const script = fs.readFileSync(path.join(__dirname,
  'ShinyColors-enza-userscript-Traditional-Mandarin.user.js'), 'utf8');

test('一般與偶像祭任務保留門檻數字，並統一上游繁簡譯文', () => {
  const convert = vm.runInNewContext(section('const S_CHARS','const typingLines')
    + section('function dialogueKey','const renderedDialogueKeys')
    + section('const missingTranslations','// 排序選項')
    + section('const trainingTickets','const TW_FONT_FAMILY') + '\ns2t');
  for (const [input,expected] of [
    ['ショーコイン','演出代幣'],
    ['デザイナーズノート\nVol.1 ～灯織～','設計師筆記 Vol.1 ～燈織～'],
    ['エスペランルトゥール・ミルク\r\n千雪についてのデザイナーコメントを見ることができます\n[限1人1個]','可閱讀設計師對千雪的「希望薄紗・牛奶」服裝所寫的設計筆記。\n每人限換 1 個。'],
    ['裏面「星降るステージ」','牌背「星光灑落的舞台」'],
    ['稱號「大舞臺の常連\n名プロデューサー」','稱號「大舞台的常客・名製作人」'],
    ['キャッチコピー「はなまるアイドル」です\n[限1人1個]','可獲得宣傳標語「滿分偶像」。\n每人限換 1 個。'],
    ['マニー×１００','金幣 ×100'],
    ['每月上限 兌換上限','每月限換'],
    ['每月上限 購買上限','每月限購'],
    ['每月上限 2','每月上限 2'],
    ['进行营业','參加通告'],['進行50次營業','參加 50 次通告'],
    ['进行10次营业','參加 10 次通告'],['進行15次Fes','參加 15 次偶像祭'],
    ['グレードフェスまたは参加3次Fes彩排','參加分級賽或偶像祭彩排，共 3 次'],
    ['参加Fes彩排并达成1次Link Appeal','在偶像祭彩排中使出 1 次連結表現'],
    ['參加HARD以上的Fes彩排並達成1次「Perfect Live」','在 HARD 或以上難度的偶像祭彩排中達成 1 次「完美演出」'],
    ['参加VERYHARD的Fes彩排并取得3次第1位','在 VERY HARD 難度的偶像祭彩排中取得第 1 名，共 3 次'],
    ['プチセレクションチケット\n[1/2]','迷你自選券\n[1/2]'],
    ['FesP x1000','偶像祭點數 x1000'],
    ['参加排位Fes累计获得10个星星','在分級賽中累計獲得 10 顆星'],
    ['參加排位Fes累計獲得75個星星','在分級賽中累計獲得 75 顆星']
  ]) assert.equal(convert(input),expected);
});

test('對戰商店僅重畫上方標籤，保留下半部點數列', () => {
  const copies = [];
  const captions = [];
  const ctx = {save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(...args){ copies.push(args); },measureText(){ return {width:30}; },
    fillText(text){ captions.push(text); }};
  const document = {createElement:()=>({getContext:()=>ctx})};
  const cache = {};
  const Texture = {fromCanvas:canvas=>canvas,addToCache(texture,id){cache[id]=texture;}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + '\ninstallButtonFrames(pixi)', {document,TW_FONT_FAMILY:'sans-serif',pixi:{Texture,utils:{TextureCache:cache}}});
  const frame = {x:0,y:0,width:100,height:80};
  Texture.addToCache({frame,orig:frame,baseTexture:{source:{}}},'joint_fes_shop_button.png');
  assert.deepEqual(captions,['商店']);
  assert.equal(copies.length,2);
  const [, , , , , , y, , height] = copies[1];
  assert.ok(y + height <= frame.height * .55);
});
test('舞台模式卡重畫兩處文字，保留獨立的角色、體力及鎖定圖層', () => {
  const frame = {x:0,y:0,width:480,height:340};
  const original = {frame,orig:frame,baseTexture:{source:{}}};
  const cache = {'poker_produce_button_base.png':original,'poker_top_closed_time_display_base.png':original};
  const writes = [], labels = [];
  const ctx = {save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(...args){writes.push(args)},measureText(){return {width:90}},strokeText(){},
    fillText(text){labels.push(text)}};
  const Texture = {fromCanvas:canvas=>canvas,addToCache(texture,key){cache[key]=texture}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + '\ninstallButtonFrames(pixi)',{document:{createElement:()=>({getContext:()=>ctx})},
    pixi:{Texture,utils:{TextureCache:cache}},TW_FONT_FAMILY:'sans-serif'});
  Texture.addToCache(original,'poker_fes_button_base.png');
  assert.deepEqual(labels,['偶像培育','培育舞台偶像','舞台演出','與舞台偶像一起挑戰更高排名']);
  assert.equal(cache['poker_top_closed_time_display_base.png'],original);
  for (const [, , , , , , y, , height] of writes.filter(args=>args[0]!==original.baseTexture.source)) {
    const gaugeY = frame.height/2+71;
    assert.ok(y+height < gaugeY || y > gaugeY+30);
  }
});

test('舞台篩選與群組圖框使用繁中標籤，保留人數與勾選區', () => {
  const labels = [], patches = [], cache = {};
  const ctx = {save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(source,...args){if (source.getContext) patches.push(args.slice(4));},
    measureText(){return {width:45};},fillText(text){labels.push(text);}};
  const Texture = {fromCanvas:canvas=>canvas,addToCache(texture,key){cache[key]=texture;}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + '\ninstallButtonFrames(pixi)', {document:{createElement:()=>({getContext:()=>ctx})},
    TW_FONT_FAMILY:'sans-serif',pixi:{Texture,utils:{TextureCache:cache}}});
  for (const [id,width,height,expected] of [
    ['poker_idol_count_base.png',270,40,['符合條件的偶像']],
    ['group_setting_deck_base.png',820,112,['群組 1','群組 2','群組 3']]
  ]) {
    const frame = {x:1,y:1,width,height};
    const original = {frame,orig:frame,baseTexture:{source:{}}};
    Texture.addToCache(original,id);
    assert.notEqual(cache[id],original);
    assert.deepEqual(labels.splice(0),expected);
    const rects = patches.splice(0);
    assert.equal(rects.length,expected.length);
    for (const [x,y,w,h] of rects) {
      if (width===270) assert.ok(x+w<=150);
      else assert.ok(y+h<=45);
    }
  }
  Object.assign(ctx,{createLinearGradient:()=>({addColorStop(){}}),arc(){},fill(){}});
  const frame={x:97,y:145,width:44,height:44};
  const original={frame,orig:frame,baseTexture:{source:{}}};
  Texture.addToCache(original,'poker_fes_deck_mark/icon/2013.png');
  assert.deepEqual(labels.splice(0),['技巧','＋靈感']);
  for (const [id,expected] of [[2015,['經驗']],[2016,['再次','發動']],[2019,['換牌']]]) {
    Texture.addToCache(original,'poker_fes_deck_mark/icon/'+id+'.png');
    assert.deepEqual(labels.splice(0),expected);
  }
  Texture.addToCache(original,'unrelated/icon/2013.png');
  assert.equal(cache['unrelated/icon/2013.png'],original);
});

test('舞台玩法四頁各自載入對應的繁中標題與規則', async () => {
  const captions = [];
  const translate = vm.runInNewContext(section('const translatedAtlases','async function encodeTranslatedCanvas')
    + '\ntranslateCommonButtons', {
    URL, document:{baseURI:'https://example.test/',createElement:()=>({getContext:()=>({drawImage(){}})})},
    Image:class {naturalWidth=1042; naturalHeight=544; async decode(){}},
    huninnReady:Promise.resolve(), drawLabel:(_ctx,label)=>captions.push(label),
    encodeTranslatedCanvas:async()=> 'data:image/png,localized'
  });
  for (const [hash,title,rule] of [
    ['31d8515d21b840f2a5ed588aea8f55c4ed46dadb4c9cdac87a59d825b9317d7c','舞台演出玩法','並與對手交換排名。'],
    ['a0d0a382ec6551e44a8ed61239211cf3cf49465fba0f73c12791fd60cc988586','成員編成','受到其他玩家挑戰時上場。'],
    ['5648e41f3f77df2d02e005e37f9a98adffa6a213855ee6c7c878ea32f425aa6f','賽季與獎勵','依最終排名發放獎勵。'],
    ['c250eedda21b524eec19d74cd12ddfbb68f446b80dcd20bd73220018c073301f','演出技能與心得','在演出中自動發動。']
  ]) {
    const resource={url:'/assets/'+hash+'?v=1'};
    captions.length=0;
    await translate(resource);
    assert.equal(resource.url,'data:image/png,localized');
    assert.equal(captions[0],title);
    assert.ok(captions.includes(rule));
  }
});

function section(start, end) {
  const from = script.indexOf(start);
  const to = script.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return script.slice(from, to);
}

test('服裝卡名在清單與解鎖詳情採用同一譯名，重畫時可依原文命中快取', () => {
  const {convert, cache} = vm.runInNewContext(section('const S_CHARS','const typingLines')
    + section('const missingTranslations','// 排序選項')
    + section('const trainingTickets','const TW_FONT_FAMILY')
    + '\n({convert:s2t,cache:s2tCache})');
  const title = '【メイドインナツハ】';
  assert.equal(convert(title), '【夏葉製造】');
  for (const suffix of [' 有栖川 夏葉', ' 有栖川 夏葉\n特訓至最終階段']) {
    const original = title + suffix;
    assert.equal(convert(original), '【夏葉製造】' + suffix);
    assert.equal(cache.get(original), '【夏葉製造】' + suffix);
  }
  assert.equal(convert('【cheer+】有栖川 夏葉'), '【cheer+】有栖川 夏葉');
  assert.equal(convert('【永遠の方程式】風野 灯織'), '【永恆的方程式】風野 燈織');
  assert.equal(convert('【夜になって】\n斑鳩 ルカ'),'【入夜後】\n斑鳩 路加');
  assert.equal(convert('2024年5月開催のシナリオイベント\n「THE（CoMETIK）EPISODE」の\nイベント報酬S-SSRアイドルです'),
    '2024 年 5 月劇情活動「THE（CoMETIK）EPISODE」\n可獲得的 SSR 支援偶像。');
});

test('通告獎勵清單保留每種道具的數量、稀有度及團體名稱', () => {
  const convert = vm.runInNewContext(section('const S_CHARS','const typingLines')
    + section('const missingTranslations','// 排序選項')
    + section('const trainingTickets','const TW_FONT_FAMILY') + '\ns2t');
  for (const [input,expected] of [
    ['秘密のメモ帳 x10','秘密筆記本 x10'],
    ['こんがりモーニングコミュパン x1','香烤晨間交流吐司 x1'],
    ['SSR or SR確定ガシャチケット x2','SSR 或 SR 必得轉蛋券 x2'],
    ['イルミネーションスターズ　營業稱號 x1','illumination STARS 通告稱號 x1'],
    ['283プロのキーホルダー ×１','283 事務所 鑰匙圈 ×１'],
    ['羽石 x300','羽翼寶石 x300'],['はづきさんシール×10','葉月貼紙×10'],
    ['x10','x10'],['Lv.2','Lv.2']
  ]) assert.equal(convert(input),expected);
});

test('支援卡技能保留倍率、回合數、技能階級及雙屬性', () => {
  const convert = vm.runInNewContext(section('const S_CHARS','const typingLines')
    + section('const missingTranslations','// 排序選項')
    + section('const trainingTickets','const TW_FONT_FAMILY') + '\ns2t');
  for (const [input,expected] of [
    ['Vocal2.8倍Appeal/\nVocal30%UP[4回合]','2.8 倍歌唱表現/\n歌唱提升 30%（持續 4 回合）'],
    ['Dance＆Visual最大1.5～3倍アピール','最高 1.5～3 倍舞蹈與視覺表現'],
    ['ボーカルアピールⅣ＋＋＋','歌唱表現 Ⅳ＋＋＋'],
    ['メンタルキュアⅠ','精神療癒 Ⅰ'],
    ['Mental恢復5%','恢復 5% 精神'],
    ['W.I.N.G.編 ミドル','W.I.N.G. 篇・中級'],
    ['W.I.N.G.編　マスターモード','W.I.N.G. 篇・大師'],
    ['メンタル回復１２.５％','恢復 12.5% 精神'],
    ['Produce開始時羈絆＋25','開始培育時，羈絆增加 25']
  ]) assert.equal(convert(input),expected);
});

test('首頁劇情載入後使用審定的對白與選項，保留分支及預覽譯文', async () => {
  const file = 'mypage_communications/490102501.json';
  const scenario = {load:async()=>[{select:'左を食べる',nextLabel:'1'},
    {text:'──では、\r\n次へ',voice:'v1'},{text:'未知の台詞'}]};
  const preview = new Map();
  const ctx = {location:{pathname:'/home'}, T:{}, Wa:{preview}, Ja:true,
    Oa:async()=>scenario, Ua(){}, ls:new Map(), ps:async()=>new Map(),
    ei:async tracks=>{for (const r of tracks) r[r.select?'select':'text']='上游譯文'},
    qa:tracks=>{for (const r of tracks) r[r.select?'select':'text']='預覽譯文'},
    fillStoryGaps:async()=>{}, Ia:async()=>{}, J:error=>{throw error},
    missingTranslations:new Map([['左を食べる','吃左邊的蛋糕'],['──では、\n次へ','──那就繼續吧。']])};
  await vm.runInNewContext(section('const typingLines','const phraseTranslations')
    +'\nconst '+section('Ga=async()=>{const e=await Oa("SCENARIO")',';let Ka,Va')+';Ga()',ctx);
  assert.deepEqual(await scenario.load('/assets/json/'+file),[{select:'吃左邊的蛋糕',nextLabel:'1'},
    {text:'──那就繼續吧。',voice:'v1'},{text:'上游譯文'}]);
  preview.set(file,new Map());
  assert.equal((await scenario.load('/assets/json/'+file))[0].select,'預覽譯文');
});

test('繼續培育標題及賽季格式可覆蓋上游舊譯', async () => {
  const title='commonMenu.produceResume.produceTitle', progress='produce.resumePop.progress';
  const phrases={[title]:'プロデュース再開',[progress]:'シーズン %{season} / 残り %{restOfSeasonWeek}週'};
  const upstream=[{id:title,trans:'Produce繼續'},{id:progress,trans:'季度 %{season} /剩餘 %{restOfSeasonWeek}周'}];
  await vm.runInNewContext(section('const phraseTranslations','async function fillStoryGaps')+
    section('const vi=new Map','let Ei=')+'\nbi()', {
    Oa:async()=>({_polyglot:{phrases}}),nn:async()=>upstream,U:value=>value,s2t:value=>value
  });
  assert.equal(phrases[title],'繼續培育');
  assert.equal(phrases[progress],'第 %{season} 季／剩餘 %{restOfSeasonWeek} 週');
});

test('遊戲錯誤提示保留查詢編號與代碼，並依視窗寬度換行', async () => {
  const key='errorDialog.other';
  const phrases={[key]:'エラーが発生しました。'};
  await vm.runInNewContext(section('const phraseTranslations','async function fillStoryGaps')+
    section('const vi=new Map','let Ei=')+'\nbi()', {
    Oa:async()=>({_polyglot:{phrases}}),nn:async()=>[],U:value=>value,s2t:value=>value
  });
  assert.match(phrases[key],/「公告」\n選擇「聯絡客服」。/);
  assert.match(phrases[key],/查詢編號：%\{requestId\}\n錯誤代碼：%\{errorCode\}$/);
});

test('舞台技能圖框首次載入便使用圖集對應的繁中標籤', () => {
  const cache={},labels=[],cleared=[];
  const ctx={save(){},restore(){},beginPath(){},rect(){},roundRect(){},clip(){},translate(){},drawImage(){},
    strokeText(){},clearRect(...bounds){cleared.push(bounds)},
    measureText(){return {width:30}},fillText(text){labels.push(text)}};
  const Texture={fromCanvas:canvas=>canvas,addToCache(texture,id){cache[id]=texture}};
  class Spritesheet {
    _parseComplete(callback) { return callback(this.textures); }
  }
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')+'\ninstallButtonFrames(pixi)',
    {pixi:{Texture,Spritesheet,utils:{TextureCache:cache}},document:{createElement:()=>({getContext:()=>ctx})},TW_FONT_FAMILY:'sans-serif'});
  const frame={x:1,y:1,width:64,height:22},texture={orig:frame,frame,baseTexture:{source:{}}};
  for(const key of ['add_multiplier','multiply_base_multiplier','double_card','money','unknown']){
    Texture.addToCache(texture,'card_effect_label_'+key+'.png');
  }
  assert.deepEqual(labels,['＋靈感','×靈感','雙重卡','經驗']);
  assert.equal(cache['card_effect_label_unknown.png'],texture);
  const sheet=new Spritesheet();
  const badge='card_effect_label_add_multiplier.png',other='untranslated.png';
  sheet._frameKeys=[badge,other];
  sheet.textures={[badge]:{...texture},[other]:texture};
  Texture.addToCache(sheet.textures[badge],badge);
  const parsed=sheet._parseComplete(frames=>frames);
  assert.equal(parsed[badge],cache[badge]);
  assert.notEqual(parsed[badge],texture);
  assert.equal(parsed[other],texture);
  const iconFrame={x:269,y:1,width:38,height:48};
  const icon={orig:{width:50,height:50},trim:{x:6,y:1,width:38,height:48},frame:iconFrame,baseTexture:{source:{}}};
  const effect='stage_effect_icon/mental_damage.png';
  Texture.addToCache(icon,effect);
  assert.notEqual(cache[effect],icon);
  assert.deepEqual(cleared.at(-1),[0,30,50,20]);
  assert.deepEqual(labels.slice(-2),['每回合','扣精神']);
});

test('首頁劇情重排換行時優先使用該場景的語氣，其餘台詞沿用共用譯文', () => {
  const src='あいにく、今は────……持っていないんだ';
  const track={text:src};
  const common={text:'遠くで\r\n鳴っている'};
  const context={T:{},Wa:{preview:new Map()},missingTranslations:new Map([
    [src,'共用說法'],['遠くで鳴っている','遠處傳來聲響。']
  ])};
  const review=vm.runInNewContext(section('const typingLines','const phraseTranslations')+'\nreviewedStoryFields',context);
  const fields=review([track,common],'/assets/json/mypage_communications/490160001.json');
  assert.equal(fields[0][2],'真不巧，我現在──\n……手邊沒有餅乾。');
  assert.equal(fields[1][2],'遠處傳來聲響。');
  assert.equal(review([track],'/assets/json/mypage_communications/490160002.json')[0][2],'共用說法');
});

test('對白晚載入或新增歧義時，重畫同一句仍依目前詞庫取值', () => {
  const upstream=new Map([['また\n明日','明天見。']]);
  const context={xi:upstream,missingTranslations:new Map(),Si:new Map()};
  const find=vm.runInNewContext(section('const typingLines','const phraseTranslations')+'\nfindDialogue',context);
  assert.equal(find('こんにちは\r\n！'),undefined);
  upstream.set('こんにちは！','你好！');
  assert.equal(find('こんにちは\r\n！'),'你好！');
  upstream.set('こんにちは\n！','午安！');
  assert.equal(find('こんにちは\r\n！'),undefined);
  context.Si=new Map([['こんにちは！','哈囉！']]);
  assert.equal(find('こんにちは\r\n！'),'哈囉！');
});

test('首頁真乃台詞在逐字動畫及靜態文字中，都能跨換行格式取得同一譯文', () => {
  const lines = require('./story_tw.json');
  const source = Object.keys(lines).find(line=>line.startsWith('プロデューサーさんと一緒に過ごす'));
  const context = {missingTranslations:new Map(Object.entries(lines)),xi:new Map(),Si:new Map(),
    performance:{now:()=>0},s2t:text=>text,Ai:(text,table)=>table.get(text)||text};
  context.xi.set('ほわぁ！\\n夢みたい！','哇！像做夢一樣！');
  const render = vm.runInNewContext(section('const typingLines','const phraseTranslations')
    + '\ntranslateRenderedText',context);
  for (const separator of ['', '\r\n', '\\n']) {
    const input = source.split('\n').join(separator);
    assert.equal(render(input,true),lines[source]);
    assert.equal(render(input,false),lines[source]);
    const displayed = input.replace('出会えて','出會えて');
    assert.equal(render(displayed,true),lines[source]);
    assert.equal(render(displayed,false),lines[source]);
  }
  context.Si.set('おはようございます','早安');
  assert.equal(render('おはようございます',true),'早安');
  assert.equal(render('ほわぁ！夢みたい！',false),'哇！像做夢一樣！');
  context.location = {pathname:'/home'};
  const wrapped = source.replaceAll('\n','\r\n');
  context.xi.set(wrapped,'和制作人一起度過的毎日');
  context.Si.set(wrapped,'和制作人一起度過的毎日');
  assert.equal(render(wrapped,true),lines[source]);
  assert.equal(render(wrapped,false),lines[source]);
  assert.equal(render('お姉さんも、 小學生？'),'姊姊也是小學生嗎？');
  assert.equal(render('そうだよ！　６年生！\r\n小學生ってわかったのスゴいね！'),'對呀！我六年級！\n妳居然看得出我是小學生，好厲害！');
  assert.equal(render('True End 研修でお好きな SSR アイドルを GET しましょう'),'完成 True End 研修，領取自選 SSR 偶像！');
  assert.equal(render('コーヒー……それ、おいしいですか？\n……おいしそうにのんでいるので\n私には………………なんか黒いし',true),
    '咖啡……那個好喝嗎？\n……看您好像喝得很開心。\n可是在我看來……黑漆漆的。');
  assert.equal(render('ぶ、ぶつかっちゃって\\nごめんなさい……！'),'對、對不起，\n我撞到妳了……！');
  context.location.pathname = '/produce';
  assert.equal(render('お姉さんも、小學生？'),'お姉さんも、小學生？');
});

test('舞台獨白與培育教學保留換行，短句只在舞台頁翻譯', () => {
  const context = {location:{pathname:'/283StageHome'}, xi:new Map(), Si:new Map(),
    missingTranslations:new Map(), performance:{now:()=>0}, s2t:text=>text, Ai:text=>text};
  const render = vm.runInNewContext(section('const typingLines','const phraseTranslations')
    + '\ntranslateRenderedText',context);
  assert.equal(render('何も　遺せない',true),'什麼也留不下。');
  assert.equal(render('モノローグ②'),'獨白②');
  assert.equal(render('283 舞臺劇情'),'283 舞台劇情');
  assert.equal(render('フルハウス　センス+1.6'),'葫蘆的靈感 +1.6');
  assert.equal(render('ワンペア センス＋2'),'一對的靈感 +2');
  context.location.pathname = '/283StageFesTop';
  assert.equal(render('SELECT 1'),'SELECT 1');
  assert.equal(render('283 舞臺演出'),'283 舞台演出');
  assert.equal(render('再発動'),'再次發動');
  assert.equal(render('再發動'),'再次發動');
  assert.equal(render('現在設定中の称号'),'目前使用的稱號');
  assert.equal(render('獲得方法'),'取得方式');
  assert.equal(render('白いツバサ'),'白色羽翼');
  assert.equal(render('283プロで最初の一歩を踏み出した証'),'在 283 事務所踏出第一步的證明。');
  assert.equal(render('獲得数'),'獲得數量');
  assert.equal(render('無償ジュエル'),'免費羽翼寶石');
  assert.equal(render('有償ジュエル'),'付費羽翼寶石');
  context.location.pathname = '/283StageProduceReady';
  assert.equal(render('SELECT 1'),'方案 1');
  assert.equal(render('ステージ内容選択'),'選擇舞台內容');
  assert.equal(render('【白いツバサ】西城 樹里'),'【白色羽翼】西城 樹里');
  assert.equal(render('称号は選択されていません'),'尚未選用稱號。');
  assert.equal(render('ミッション達成数'),'已完成任務數');
  assert.equal(render('実績を\r獲得していません'),'尚未取得成就。');
  assert.equal(render('ページ ３/１２'),'第 3／12 頁');
  assert.equal(render('1,500マニー'),'1,500 金幣');
  assert.equal(render('の移籍により'),'移籍後，');
  assert.equal(render('を獲得しました'),'已入帳。');
  assert.equal(render('選擇舞臺內容'),'選擇舞台內容');
  assert.equal(render('1ランク開きがあっても、ストレートを作ることができる（例: 2,4,6,8,10）'),
    '組成順子時，相鄰兩張牌之間可以跳過一個點數，例如 2、4、6、8、10。');
  assert.equal(render('確定回數-1'),'出牌次數減少 1 次。');
  assert.equal(render('初期手札数−１'),'起手牌少 1 張。');
  assert.equal(render('引くフォトカードが可能な限り\n別々のランクになる'),'抽到的相片卡會盡量分屬不同點數。');
  assert.equal(render('ターン終了時、手札からランダムなフォトカードを２枚使用済みにする'),'每回合結束時，隨機將手牌中的 2 張相片卡標記為已使用。');
  assert.equal(render('【◎もちもちよこ◎】園田 智代子'),'【◎軟綿綿的智代子◎】園田 智代子');
  assert.equal(render('這裡顯示隊長舞臺技能升到滿級時的效果。'),'此處顯示隊長舞台技能滿級時的效果。');
  assert.equal(render('確定した後、残りの手札全てが星辰または明月を含む場合、センス×1.8'),'出牌後，若剩餘的每張手牌都含有星辰或明月，靈感 ×1.8。');
  assert.equal(render('確定した後、残りの手札全てが太陽または新星を含む場合、センス×1.8'),'出牌後，若剩餘的每張手牌都含有太陽或新星，靈感 ×1.8。');
  assert.equal(render('すべての心得が裏向きになり\nシャッフルされる'),'將所有心得翻至背面，再打亂順序。');
  assert.equal(render('すべての 樹里\nを含むフォトカードにデバフがかかる'),'所有含有「樹里」的相片卡都會受到削弱。');
  assert.equal(render('すべての果穂を含むフォトカードにデバフがかかる'),'所有含有「果穗」的相片卡都會受到削弱。');
  assert.equal(render('すべてのStellaを含むフォトカードにデバフがかかる'),'所有含有「星辰」的相片卡都會受到削弱。');
  assert.equal(render('変更回数が0でスタートする'),'換牌次數從 0 次開始。');
  assert.equal(render('毎ターンメンタルダメージが１２発生する'),'每回合受到 12 點精神傷害。');
  assert.equal(render('チャージ：ツーペアを９回確定する\n発動時、メンタル４０回復'),'充能：打出兩對 9 次\n發動時，恢復 40 點精神');
  assert.equal(render('最初の手札が裏向きで配られる'),'起手牌會以背面朝上發出。');
  assert.equal(render('只有打出「ストレートフラッシュ」才能得分。'),'只有打出「同花順」才能得分。');
  assert.equal(render('このステージでは[葫蘆]しか得点されません'),'只有打出「葫蘆」才能得分。');
  assert.equal(render('このステージでは［葫蘆］しか得点されません'),'只有打出「葫蘆」才能得分。');
  assert.equal(render('チャージ：兩對を９回確定する\n発動時、メンタル４０回復'),'充能：打出兩對 9 次\n發動時，恢復 40 點精神');
  assert.equal(render('［条件：一對を累計３回確定］フラッシュ　センス＋１．５'),'【條件】累計打出一對 3 次\n同花的靈感 +1.5');
  assert.equal(render('同花順の成立数が３回以上'),'組成「同花順」至少 3 次');
  assert.equal(render('ステージ'),'舞台');
  assert.equal(render('チャージ：フルハウスを7回確定する\n確定時、センス＋6'),'充能：打出葫蘆 7 次\n確認牌型時，靈感 +6');
  assert.equal(render('チャージ：ツーペアを9回確定する\nフォトライブラリーからフォトカードを1枚引き手札に加える'),'充能：打出兩對 9 次\n從牌庫抽 1 張相片卡加入手牌');
  assert.equal(render('チャージ：ワンペアを11回確定する\n発動時、経験250獲得'),'充能：打出一對 11 次\n發動時，獲得 250 點經驗');
  assert.equal(render('チャージ：ワンペアを11回確定する\n発動時、メンタル40回復'),'充能：打出一對 11 次\n發動時，恢復 40 點精神');
  assert.equal(render('[条件:フルハウスを累計7回確定]フルハウス　センス+4.8'),'【條件】累計打出葫蘆 7 次\n葫蘆的靈感 +4.8');
  assert.equal(render('隊長舞臺技能'),'隊長舞台技能');
  assert.equal(render('【ほわっとスマイル】櫻木 眞乃'),'【暖暖的微笑】櫻木 真乃');
  assert.equal(render('【はじけてスマイル】櫻木 真乃'),'【綻放笑容】櫻木 真乃');
  assert.equal(render('ワンペア　テクニック+7'),'一對的技巧 +7');
  assert.equal(render('[条件:ワンペアを累計4回確定]ワンペア　テクニック+14'),'【條件】累計打出一對 4 次\n一對的技巧 +14');
  assert.equal(render('[条件:ワンペアを累計8回確定]ワンペア　テクニック+21'),'【條件】累計打出一對 8 次\n一對的技巧 +21');
  assert.equal(render('［條件：葫蘆を累計７回確定］フルハウス　テクニック＋\n６０'),'【條件】累計打出葫蘆 7 次\n葫蘆的技巧 +60');
  assert.equal(render('[条件:不明を累計4回確定]ワンペア　テクニック+14'),'[条件:不明を累計4回確定]ワンペア　テクニック+14');
  const tutorial = 'シーズン中のステージ効果を選択できますよ～\r\n編成したユニットに有利な効果を選びましょう～';
  assert.equal(render(tutorial,true),'可以選擇這一季的舞台效果喔～\n挑個適合目前隊伍的效果吧～');
  context.location.pathname = '/283StageProduce';
  assert.equal(render('レッスンでアイドルの基礎能力を成長させましょう',true),'上課可以提升偶像的基礎能力。');
  assert.equal(render('育成したいジャンルを選んでレッスンを開始しましょう',true),'選擇想加強的項目，開始上課吧。');
  context.location.pathname = '/home';
  assert.equal(render('私は',true),'私は');
});

test('舞台獨白從劇情檔取得譯文，保留語音指令及其他場景的短句', async () => {
  const source = '砂は　両の手から　容易く零れてしまう';
  const scenario = {load:async()=>[{speaker:'なみ',text:source,voice:'voice-1'},
    {command:'fadeOut',duration:300},{text:'はい'}]};
  const context = {location:{pathname:'/album'},T:{},Wa:{preview:new Map()},Ja:true,
    Oa:async()=>scenario,Ua(){},ls:new Map(),ps:async()=>new Map(),
    ei:async()=>{},Ia:async()=>{},missingTranslations:new Map(),J:e=>{throw e}};
  await vm.runInNewContext(section('const typingLines','const phraseTranslations')
    +'\nconst '+section('Ga=async()=>{const e=await Oa("SCENARIO")',';let Ka,Va')+';Ga()',context);
  const load=id=>scenario.load('/assets/json/produce_events/'+id+'.json');
  const lines=await load('3000000103');
  assert.deepEqual(lines,[{speaker:'なみ',text:'雙手捧著的沙，輕易便從指縫間流走，',voice:'voice-1'},
    {command:'fadeOut',duration:300},{text:'はい'}]);
  assert.equal((await load('3000000105'))[2].text,'嗯。');
  assert.equal((await load('unrelated'))[0].text,source);
});

test('首頁在載入前後註冊的圖框都保留原尺寸、圖示和繁中標籤', () => {
  const frame = {width:80,height:84};
  const original = {orig:frame,frame,baseTexture:{source:{}}};
  const cache = {'common_menu_notice_button.png':original};
  const draws = [];
  const captions = [];
  const ctx = {save(){},beginPath(){},rect(){},clip(){},translate(){},restore(){},
    drawImage(image){draws.push(image)},measureText(){return {width:200}},fillText(text){
      assert.equal(arguments.length,3);
      assert.ok(parseFloat(this.font)<20);
      assert.match(this.font,/px "SCZH Huninn", sans-serif$/);
      captions.push(text);
    }};
  const Texture = {fromCanvas:canvas=>canvas, addToCache(texture,id){cache[id]=texture}};
  const document = {createElement:()=>({getContext:()=>ctx})};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + '\ninstallButtonFrames(pixi)', {document,TW_FONT_FAMILY:'"SCZH Huninn", sans-serif',
      pixi:{Texture,utils:{TextureCache:cache}}});
  Texture.addToCache(original,'common_menu_idol_button.png');
  Texture.addToCache(original,'unrelated.png');
  assert.equal(cache['unrelated.png'],original);
  assert.deepEqual(captions,['公告','偶像']);
  assert.deepEqual(draws,[original.baseTexture.source,cache['common_menu_notice_button.png'],
    original.baseTexture.source,cache['common_menu_idol_button.png']]);
  for (const id of ['common_menu_notice_button.png','common_menu_idol_button.png']) {
    assert.equal(cache[id].width,frame.width);
    assert.equal(cache[id].height,frame.height);
  }
});

test('舞台教學可在上游圖片清單仍在載入時顯示繁中', async () => {
  class Resource { _loadElement() { return this.url; } }
  let finish;
  const pending=new Promise(resolve=>{finish=resolve});
  const context={Oa:async key=>key==='AOBA'?{loaders:{Resource}}:{},
    Pi:()=>pending, URL,document:{baseURI:'https://example.test/'},
    renderTranslatedAtlas:async (_url,_size,_filters,_idol,_home,page)=>'translated:'+page.title};
  const install=vm.runInNewContext(section('const translatedAtlases','async function renderTranslatedAtlas')
    + section('let Ni=!1;async function Bi','const Ui=')+'\nBi',context);
  const installing=install();
  try {
    await new Promise(resolve=>setImmediate(resolve));
    const image=Object.assign(new Resource(),{name:'images/tips/poker_fes_top/001.jpg',
      url:'/assets/31d8515d21b840f2a5ed588aea8f55c4ed46dadb4c9cdac87a59d825b9317d7c?v=1'});
    assert.equal(await image._loadElement('image'),'translated:舞台演出玩法');
  } finally {finish(new Map());await installing;}
});

test('隊伍編成教學可直接從遊戲的圖片快取取得繁中版本', () => {
  const cached = {}, captions = [];
  const ctx = {drawImage(){},measureText(text){return {width:10*text.length}},fillText(text){captions.push(text)}};
  const Texture = {fromCanvas:canvas=>canvas,addToCache(texture,id){cached[id]=texture}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + section('function drawTeamTutorial','async function encodeTranslatedCanvas')+'\ninstallButtonFrames(pixi)',
  {pixi:{Texture,utils:{TextureCache:cached}},document:{createElement:()=>({getContext:()=>ctx})},TW_FONT_FAMILY:'sans-serif'});
  const id = 'images/tips/poker_ready/001.jpg';
  const source = {naturalWidth:1042,naturalHeight:544,src:'blob:original'};
  const raw = {baseTexture:{source}};
  Texture.addToCache(raw,id);
  assert.notEqual(cached[id],raw);
  assert.equal(cached[id].width,1042);
  assert.equal(cached[id].height,544);
  assert.ok(captions.includes('四位支援偶像的排列順序決定相片卡的位置。'));
  const translated = {baseTexture:{source:{...source,src:'data:image/png;base64,translated'}}};
  Texture.addToCache(translated,id);
  assert.equal(cached[id],translated);
});

test('尺寸不符時保留原圖，重入後並行請求共用成功的譯圖', async () => {
  const url = '/data/image/idol_list_parts.png?v=3b7e04d';
  let attempts = 0;
  const translate = vm.runInNewContext(section('const translatedAtlases','async function renderTranslatedAtlas')
    + '\ntranslateCommonButtons', {URL,document:{baseURI:'https://example.test/'},
    renderTranslatedAtlas:async()=> (++attempts === 1 ? undefined : 'data:image/png,translated')});
  const first = {url};
  await translate(first);
  assert.equal(first.url,url);
  const batch = Array.from({length:50},()=>({url}));
  await Promise.all(batch.map(translate));
  const again = {url};
  await translate(again);
  assert.equal(attempts,2);
  assert.ok(batch.every(resource=>resource.url === again.url));
  assert.equal(again.url,'data:image/png,translated');
});

test('賽季開場四字以相同字級對齊，季數保留獨立動畫', () => {
  const glyphs=[];
  const cache={};
  const Texture={fromCanvas:canvas=>canvas,addToCache(texture,id){cache[id]=texture}};
  const anchors=[327,327,318,328];
  const frames=[[112,122],[128,55],[118,139],[110,116]];
  const document={createElement(){
    const ctx={measureText:()=>({width:88}),strokeText(){},
      fillText(text,x,y){glyphs.push([text,this.font,x,y])}};
    return {getContext:()=>ctx};
  }};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')+'\ninstallButtonFrames(pixi)',
    {pixi:{Texture,utils:{TextureCache:cache}},document,TW_FONT_FAMILY:'粉圓'});
  frames.forEach(([width,height],index)=>{
    const id='season_effect_text_'+(index+1)+'.png';
    Texture.addToCache({orig:{width,height}},id);
    const canvas=cache[id];
    assert.equal(glyphs[index][3]+anchors[index]-canvas.height/2,327);
    assert.deepEqual(glyphs[index].slice(0,3),['舞台賽季'[index],'88px 粉圓',canvas.width/2]);
  });
  const number={orig:{width:48,height:93}};
  Texture.addToCache(number,'season_effect_number_1.png');
  assert.equal(cache['season_effect_number_1.png'],number);
});

test('通告長短標籤使用相同字級、正常字重和左右留白', () => {
  const samples = [];
  const ctx = {save(){},beginPath(){},rect(){},clip(){},translate(){},restore(){},drawImage(){},
    measureText(text){return {width:parseFloat(this.font)*text.length}},
    fillText(text,x,y){assert.equal(arguments.length,3); samples.push({text,font:this.font,x,y})}};
  const frame = {width:148,height:68};
  const original = {orig:frame,frame,baseTexture:{source:{}}};
  const Texture = {fromCanvas:c=>c,addToCache(){}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    + '\ninstallButtonFrames(pixi)',{document:{createElement:()=>({getContext:()=>ctx})},
    TW_FONT_FAMILY:'"SCZH Huninn", sans-serif',pixi:{Texture,utils:{TextureCache:{}}}});
  for (const id of ['business_select_button.png','user_business_unlock_button.png','all_finish_button.png']) {
    Texture.addToCache(original,id);
  }
  assert.deepEqual(samples.map(s=>s.text),['選擇通告地點','解鎖通告欄位','批次完成']);
  assert.equal(new Set(samples.map(s=>s.font)).size,1);
  for (const sample of samples) {
    assert.match(sample.font,/^[\d.]+px "SCZH Huninn"/);
    assert.ok(parseFloat(sample.font)*sample.text.length <= frame.width*.82);
    assert.equal(sample.x,frame.width/2);
    assert.equal(sample.y,frame.height/2);
  }
});

test('通告評級翻譯只覆蓋原字，留下左側圖示和右側音符', () => {
  const draws=[], labels=[];
  const ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(...args){draws.push(args)},measureText(){return {width:64}},
    fillText(label){labels.push(label)}};
  const canvas={getContext:()=>ctx};
  const Texture={fromCanvas:c=>c,addToCache(){}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    +'\ninstallButtonFrames(pixi)',{document:{createElement:()=>canvas},TW_FONT_FAMILY:'sans-serif',
    pixi:{Texture,utils:{TextureCache:{}}}});
  const frame={x:645,y:981,width:374,height:190};
  Texture.addToCache({orig:frame,frame,baseTexture:{source:{}}},'level_base.png');
  assert.deepEqual(labels,['經驗值','道具','粉絲數','EX 技能']);
  const strokes=draws.filter(([source])=>source===canvas);
  assert.equal(strokes.length,4);
  for(const [,sx,,,,x,,width] of strokes){
    assert.equal(sx,178);
    assert.ok(x>=48 && x+width<=180);
  }
});

test('培育接續面板保留數值欄，等級商店提示先擦除半透明的原字', () => {
  const labels=[], operations=[];
  const ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(...args){operations.push(['draw',...args.slice(1)])},
    clearRect(...args){operations.push(['clear',...args])},
    measureText(){return {width:64}},fillText(text){labels.push(text)}};
  const Texture={fromCanvas:canvas=>canvas,addToCache(){}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    +'\ninstallButtonFrames(pixi)', {document:{createElement:()=>({getContext:()=>ctx})},
    TW_FONT_FAMILY:'sans-serif',pixi:{Texture,utils:{TextureCache:{}}}});
  const load = (id,width,height) => {
    const frame={x:1,y:1,width,height};
    Texture.addToCache({frame,orig:frame,baseTexture:{source:{}}},id);
  };
  load('produce_resume_pop_content_base.png',462,359);
  assert.deepEqual(labels.splice(0),['目前培育劇本','使用中的培育道具']);
  const patches=operations.splice(0).slice(1);
  assert.deepEqual(patches.map(patch=>[patch[6],patch[8]]),[[158,23],[247,23]]);
  load('p_desk_shop_description.png',710,50);
  assert.deepEqual(labels,['提升製作人等級即可解鎖更多商品']);
  assert.deepEqual(operations[1],['clear',72,5,566,34]);
  assert.equal(operations[2][1],71);
});

test('舞台活動任務與商店按鈕保留左側圖示，使用白色標籤', () => {
  const labels=[], patches=[];
  const ctx={
    save(){}, restore(){}, beginPath(){}, rect(){}, clip(){}, translate(){},
    drawImage(){}, measureText(){return {width:76}}, strokeText(){},
    fillText(label,x){labels.push([label,x,this.fillStyle])},
    getImageData(x,y,width,height){return {data:new Uint8ClampedArray(width*height*4)}},
    putImageData(patch,x,y){patches.push([x,y,patch.data.length])}
  };
  const Texture={fromCanvas:c=>c,addToCache(){}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    +'\ninstallButtonFrames(pixi)',{document:{createElement:()=>({getContext:()=>ctx})},
    TW_FONT_FAMILY:'sans-serif',pixi:{Texture,utils:{TextureCache:{}}}});
  const frame={x:0,y:0,width:168,height:70};
  for (const key of ['mission','shop']) {
    Texture.addToCache({orig:frame,frame,baseTexture:{source:{}}},'poker_top_'+key+'_button.png');
  }
  assert.deepEqual(labels.map(([label,,color])=>[label,color]),[['活動任務','#fff'],['舞台商店','#fff']]);
  assert.ok(labels.every(([,x])=>x>=100));
  assert.deepEqual(patches.map(([x])=>x),[53,60]);
  const errorFrame={x:0,y:0,width:148,height:70};
  for (const key of ['inquiry_button_l','to_title_button']) {
    Texture.addToCache({orig:errorFrame,frame:errorFrame,baseTexture:{source:{}}},key+'.png');
  }
  assert.deepEqual(labels.slice(2),[['聯絡客服',74,'#514b5a'],['回到標題',74,'#fff']]);
});

test('培育詳情只重畫技能標題與精神圖示內的文字', () => {
  const labels=[], patches=[];
  const ctx={
    save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},
    drawImage(...args){if(args.length===9) patches.push(args.slice(5));},
    fillRect(...args){patches.push(args);},
    fillText(label,x,y){labels.push([label,x,y]);},measureText(){return {width:14};},
    getImageData(x,y,width,height){return {data:new Uint8ClampedArray(width*height*4)};},
    createLinearGradient(){return {addColorStop(){}};}
  };
  const Texture={fromCanvas:canvas=>canvas,addToCache(){}};
  vm.runInNewContext(section('const localizedButtonCaches','const translatedAtlases')
    +'\ninstallButtonFrames(pixi)',{document:{createElement:()=>({getContext:()=>ctx})},
    TW_FONT_FAMILY:'sans-serif',pixi:{Texture,utils:{TextureCache:{}}}});
  for (const [id,width,height] of [['poker_idol_detail_pop_skill_base.png',423,31],['icon_status_mental.png',28,28]]) {
    const frame={x:0,y:0,width,height};
    Texture.addToCache({orig:frame,frame,baseTexture:{source:{}}},id);
  }
  assert.deepEqual(labels,[['技能',42,15.5],['精神',14,14]]);
  assert.ok(patches.some(rect=>rect.join() === '9,4,66,23'));
  assert.ok(patches.some(rect=>rect.join() === '4,5,20,18'));
});
