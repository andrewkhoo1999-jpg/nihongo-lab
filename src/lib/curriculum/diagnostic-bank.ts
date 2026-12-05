import type { Zone } from '@/lib/types';

export interface DiagnosticTask {
  id: string;
  stepNumber: number;
  skillKey:
    | 'naturalListening'
    | 'fastSpokenListening'
    | 'longSentenceConditionals'
    | 'colloquialIdioms'
    | 'grammarGaps'
    | 'vocabReadingVsAudio'
    | 'instantSpokenResponse'
    | 'freeNarration'
    | 'roleplayCommunication';
  titleZh: string;
  titleJa: string;
  zone: Zone;
  kind: 'blind_listening' | 'audio_vs_reading' | 'spoken_prompt' | 'roleplay_mini';
  instructionsZh: string;
  audioJa?: string;
  speakerHint?: 'female_calm' | 'male_calm' | 'female_bright' | 'male_casual';
  speechRate?: number;
  promptJa?: string;
  questionZh: string;
  options?: string[];
  correctIndex?: number;
  expectedKeywordsJa?: string[];
  revealTranscriptJa?: string;
  revealTranslationZh?: string;
}

export const DIAGNOSTIC_TASKS: DiagnosticTask[] = [
  {
    id: 'diag-1-natural',
    stepNumber: 1,
    skillKey: 'naturalListening',
    titleZh: '自然日文聽力（Zone 2 基準）',
    titleJa: '自然な日常リスニング',
    zone: 'zone2',
    kind: 'blind_listening',
    instructionsZh: '請勿先看文字，直接播放音訊，接著自評理解率並回答問題。',
    audioJa: 'あ、すみません、この切符だと特急には乗れないんで、向こうの精算機で特急券だけ買い足してもらえますか？発車まであと6分くらいあるんで、たぶん間に合いますよ。',
    speakerHint: 'male_calm',
    speechRate: 1.0,
    questionZh: '站務員請你接下來怎麼做？為什麼說應該還來得及？',
    options: [
      '去補票機加買特急券；離發車還有約 6 分鐘',
      '退掉原本的車票重買；下一班 6 分鐘後才來',
      '直接上車找車長補票；只需要 6 分鐘車程',
      '改搭普通車比較快；月台就在對面 6 號線',
    ],
    correctIndex: 0,
    revealTranscriptJa: 'あ、すみません、この切符だと特急には乗れないんで、向こうの精算機で特急券だけ買い足してもらえますか？発車まであと6分くらいあるんで、たぶん間に合いますよ。',
    revealTranslationZh: '不好意思，這張票不能搭特急喔，請您去那邊的補票機加買特急券好嗎？離發車還有 6 分鐘左右，應該還來得及。',
  },
  {
    id: 'diag-2-fast',
    stepNumber: 2,
    skillKey: 'fastSpokenListening',
    titleZh: '快速口語與省略聽力（Zone 3 探測）',
    titleJa: '速めの口語・省略表現',
    zone: 'zone3',
    kind: 'blind_listening',
    instructionsZh: '模擬較快的母語者日常對話，含自然縮約與省略。請盲聽後作答。',
    audioJa: 'え、マジで？さっきまで雨降るって言ってたのに、気づいたらめっちゃ晴れてんじゃん。これなら傘持ってこなくてよかったわー、荷物かさばるだけだし。',
    speakerHint: 'female_bright',
    speechRate: 1.12,
    questionZh: '說話者現在對帶傘這件事有什麼感受？',
    options: [
      '慶幸自己有帶傘，因為等等會下大雨',
      '覺得早知道就不用帶傘了，現在放晴反而佔空間',
      '把傘忘在剛剛的咖啡廳裡了',
      '打算去超商買一把輕便的折疊傘',
    ],
    correctIndex: 1,
    revealTranscriptJa: 'え、マジで？さっきまで雨降るって言ってたのに、気づいたらめっちゃ晴れてんじゃん。これなら傘持ってこなくてよかったわー、荷物かさばるだけだし。',
    revealTranslationZh: '欸真的假的？剛剛還說會下雨，回過神來已經大放晴了不是嗎。這樣早知道就不帶傘了，只會讓行李變佔空間而已。',
  },
  {
    id: 'diag-3-conditionals',
    stepNumber: 3,
    skillKey: 'longSentenceConditionals',
    titleZh: '長句與條件關係即時解析',
    titleJa: '長文・条件関係のリアルタイム理解',
    zone: 'zone2',
    kind: 'blind_listening',
    instructionsZh: '專注聽清楚「在哪個條件下會發生哪件事」，勿靠單一關鍵字猜測。',
    audioJa: 'もし夕方の便に振り替えるのであれば手数料はかからないんですが、翌日の便に変更される場合は一度キャンセル扱いになってしまって、差額が発生する可能性があります。',
    speakerHint: 'female_calm',
    speechRate: 1.02,
    questionZh: '哪一種改票方式「可能會產生額外差額」？',
    options: [
      '改搭今天傍晚的班機',
      '改成隔天的班機',
      '兩種方式都要收手續費與差額',
      '只要有會員卡就都免費',
    ],
    correctIndex: 1,
    revealTranscriptJa: 'もし夕方の便に振り替えるのであれば手数料はかからないんですが、翌日の便に変更される場合は一度キャンセル扱いになってしまって、差額が発生する可能性があります。',
    revealTranslationZh: '如果改搭傍晚的班機不收手續費，但若改到隔天班機，會先視為取消一次，可能會產生票價差額。',
  },
  {
    id: 'diag-4-idioms',
    stepNumber: 4,
    skillKey: 'colloquialIdioms',
    titleZh: '口語慣用表達與語氣判斷',
    titleJa: '自然な慣用表現・ニュアンス',
    zone: 'zone2',
    kind: 'blind_listening',
    instructionsZh: '聽一段日本人的自然回應，判斷說話者真正的意思（特別留意委婉語氣）。',
    audioJa: 'せっかく誘ってくれたのにごめんね、今週ちょっと立て込んでて……。来週の後半とかなら調整できそうなんだけど、どうかな。',
    speakerHint: 'male_casual',
    speechRate: 1.0,
    questionZh: '對方對這週邀約的真正態度是什麼？',
    options: [
      '這週非常忙碌因此婉拒，但願意約下週後半',
      '完全不想見面，找藉口拒絕',
      '這週可以見面，但想改成下週再去吃飯',
      '還沒決定，要你這週五再問一次',
    ],
    correctIndex: 0,
    revealTranscriptJa: 'せっかく誘ってくれたのにごめんね、今週ちょっと立て込んでて……。来週の後半とかなら調整できそうなんだけど、どうかな。',
    revealTranslationZh: '難得你約我真抱歉，這週有點忙翻了……。如果是下週後半的話應該排得出時間，你覺得呢？',
  },
  {
    id: 'diag-5-grammar-gap',
    stepNumber: 5,
    skillKey: 'grammarGaps',
    titleZh: '口語文法與授受／縮約斷層檢測',
    titleJa: '文法ギャップ確認',
    zone: 'zone2',
    kind: 'blind_listening',
    instructionsZh: '測試口語中容易混淆的授受與縮約句型（～てもらう／～てくれる／～とく）。',
    audioJa: 'あ、明日の資料、佐藤さんがもうまとめてくれといたらしいよ。だから俺たちは最終チェックだけしとけば大丈夫だって。',
    speakerHint: 'male_casual',
    speechRate: 1.02,
    questionZh: '這句話裡，是誰事先整理好了明天的資料？你們現在還要做什麼？',
    options: [
      '佐藤先生已幫忙事先整理好；你們只需做最後確認',
      '你們要幫佐藤先生整理資料並交給他確認',
      '佐藤先生忘了整理，所以你們要重做',
      '資料明天早上才會交給佐藤先生',
    ],
    correctIndex: 0,
    revealTranscriptJa: 'あ、明日の資料、佐藤さんがもうまとめてくれといたらしいよ。だから俺たちは最終チェックだけしとけば大丈夫だって。',
    revealTranslationZh: '啊，明天的資料佐藤先生好像已經先幫我們整理好了喔。所以聽說我們只要先做最後確認就好。',
  },
  {
    id: 'diag-6-vocab-audio',
    stepNumber: 6,
    skillKey: 'vocabReadingVsAudio',
    titleZh: '詞彙「聽覺辨識 vs 閱讀辨識」落差檢測',
    titleJa: '語彙の聴覚認識チェック',
    zone: 'zone2',
    kind: 'audio_vs_reading',
    instructionsZh: '許多已過 N2 的學習者「看漢字秒懂、純聽聲音卻卡住」。先只聽語音選意思，再回報你聽覺即時反應的流暢度。',
    audioJa: 'せっかく早めに予約したのに、当日に急な予定が入っちゃってキャンセルせざるを得なかったんです。',
    speakerHint: 'female_calm',
    speechRate: 1.04,
    questionZh: '這句話中「キャンセルせざるを得なかった」的意思是？',
    options: [
      '好險沒有取消',
      '不得已只好取消',
      '忘記取消了',
      '打算再觀察看看要不要取消',
    ],
    correctIndex: 1,
    revealTranscriptJa: 'せっかく早めに予約したのに、当日に急な予定が入っちゃってキャンセルせざるを得なかったんです。',
    revealTranslationZh: '明明難得提早預約了，當天卻臨時冒出行程，不得已只好取消了。',
  },
  {
    id: 'diag-7-instant-response',
    stepNumber: 7,
    skillKey: 'instantSpokenResponse',
    titleZh: '即時口頭回答（建立口說基準）',
    titleJa: '即興の口頭応答',
    zone: 'zone2',
    kind: 'spoken_prompt',
    instructionsZh: '請聽店員提問後，直接用麥克風（或輸入您當下脫口而出的日文）回答。不要先寫中文草稿，真實呈現目前反應。',
    audioJa: 'いらっしゃいませ！本日のおすすめは季節の天ぷら定食なんですが、苦手な食材とかアレルギーってありますか？',
    speakerHint: 'female_bright',
    speechRate: 1.0,
    promptJa: '店員の質問に、自分の言葉で自然に答えてみてください。',
    questionZh: '請用日文直接回覆店員的詢問（可說沒有忌口，或舉例某種不吃的食材）。',
    expectedKeywordsJa: ['アレルギー', '大丈夫', '苦手', 'お願い', 'ない'],
    revealTranscriptJa: 'いらっしゃいませ！本日のおすすめは季節の天ぷら定食なんですが、苦手な食材とかアレルギーってありますか？',
    revealTranslationZh: '歡迎光臨！今日推薦是季節天婦羅定食，請問有不吃的食材或過敏原嗎？',
  },
  {
    id: 'diag-8-free-narration',
    stepNumber: 8,
    skillKey: 'freeNarration',
    titleZh: '自由口頭敘述（30–60 秒）',
    titleJa: '自由スピーキング',
    zone: 'zone2',
    kind: 'spoken_prompt',
    instructionsZh: '請不看稿，用日文自由口說 30–60 秒，讓我們如實建立你的口說基準（系統不會假設你口說已達 N2）。',
    promptJa: '最近見たドラマ・YouTube・ポッドキャスト、または今週あった印象的な出来事について、自由に話してみてください。',
    questionZh: '請聊聊最近看過的一部日劇／影片，或這週發生的日常小事（約 3–6 句日文即可）。',
    expectedKeywordsJa: ['最近', '見て', '思いました', '面白', '好き'],
  },
  {
    id: 'diag-9-roleplay',
    stepNumber: 9,
    skillKey: 'roleplayCommunication',
    titleZh: '真實情境迷你角色扮演（臨時變化）',
    titleJa: 'ミニ・ロールプレイ',
    zone: 'zone2',
    kind: 'roleplay_mini',
    instructionsZh: '情境：你在日本餐廳預約了 19:00，但因電車誤點會晚 20 分鐘。電話接通後對方先說話，請直接用日文溝通處理。',
    audioJa: 'お電話ありがとうございます、下北沢ダイニングでございます。',
    speakerHint: 'female_calm',
    speechRate: 1.0,
    promptJa: '19時に予約しているが電車遅延で20分ほど遅れることを伝え、そのまま席をキープしてもらえるか確認してください。',
    questionZh: '請直接用日文打電話說明你預約 19 點、電車延誤會晚約 20 分鐘，並確認座位能否保留。',
    expectedKeywordsJa: ['予約', '遅れ', '電車', '大丈夫', 'すみません'],
    revealTranscriptJa: 'お電話ありがとうございます、下北沢ダイニングでございます。',
    revealTranslationZh: '感謝來電，這裡是下北澤 Dining。',
  },
];
