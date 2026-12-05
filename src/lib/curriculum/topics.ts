import type { Zone } from '@/lib/types';

export interface TopicDefinition {
  id: string;
  category: 'travel' | 'daily' | 'advanced';
  titleZh: string;
  titleJa: string;
  descriptionZh: string;
  defaultRegister: 'casual' | 'polite' | 'keigo';
  supportedZones: Zone[];
}

export const CURRICULUM_TOPICS: TopicDefinition[] = [
  // Travel (12)
  { id: 'travel_airport', category: 'travel', titleZh: '機場及入境', titleJa: '空港・入国手続き', descriptionZh: '過海關、轉機、托運行李說明與班機異動確認。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_hotel', category: 'travel', titleZh: '飯店入住與退房', titleJa: 'ホテルのチェックイン・アウト', descriptionZh: '提早寄放行李、延後退房、房型協調與備品需求。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_restaurant', category: 'travel', titleZh: '餐廳點餐', titleJa: 'レストランでの注文', descriptionZh: '詢問推薦、飲食忌口、加點與突發售罄改點。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_izakaya', category: 'travel', titleZh: '居酒屋及咖啡廳', titleJa: '居酒屋・カフェ', descriptionZh: '先點飲料、看黑板今日限定、跟店員或鄰座自然寒暄。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_shopping', category: 'travel', titleZh: '購物與付款', titleJa: '買い物・お会計', descriptionZh: '免稅手續、尺寸調貨、支付方式與集點確認。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_transit', category: 'travel', titleZh: '電車、巴士及交通', titleJa: '電車・バス・移動', descriptionZh: '特急券、換乘月台、延誤轉乘與交通卡問題。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_directions', category: 'travel', titleZh: '問路', titleJa: '道案内・場所を聞く', descriptionZh: '聽懂日本人指路時的自然省略、地標與步行估算。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_luggage', category: 'travel', titleZh: '行李寄放', titleJa: '荷物預かり・コインロッカー', descriptionZh: '置物櫃客滿、人工寄放時間條件與黑貓宅配寄機場。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_lost_item', category: 'travel', titleZh: '物品遺失', titleJa: '忘れ物・落とし物', descriptionZh: '向車站或店家描述遺失物特徵、時間地點與領回方式。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_change_plan', category: 'travel', titleZh: '臨時更改行程', titleJa: '予定変更・予約変更', descriptionZh: '因天氣或延誤臨時改訂位、換班次與確認手續費。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_return', category: 'travel', titleZh: '退換貨', titleJa: '返品・交換', descriptionZh: '商品瑕疵或買錯型號時的自然溝通與免稅規則確認。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'travel_health', category: 'travel', titleZh: '身體不舒服及尋求協助', titleJa: '体調不良・助けを求める', descriptionZh: '在藥妝店描述症狀、過敏史或請飯店協助就醫。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },

  // Daily Life (14)
  { id: 'daily_intro', category: 'daily', titleZh: '自我介紹', titleJa: '自然な自己紹介', descriptionZh: '非制式教科書介紹：自然聊馬來西亞背景、工作與興趣。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_today', category: 'daily', titleZh: '分享今天的生活', titleJa: '今日の出来事を話す', descriptionZh: '用自然口語敘述今天發生的大小事與感受。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_work', category: 'daily', titleZh: '工作與職場', titleJa: '仕事・職場の話', descriptionZh: '聊工作近況、專案壓力與跨團隊溝通。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_hobby', category: 'daily', titleZh: '興趣與運動', titleJa: '趣味・スポーツ', descriptionZh: '分享最近著迷的活動、週末習慣與運動經驗。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_invite', category: 'daily', titleZh: '朋友邀約', titleJa: '友達との誘い・予定調整', descriptionZh: '自然約時間、提議備案與回覆不確定行程。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_family', category: 'daily', titleZh: '家庭及感情', titleJa: '家族・人間関係', descriptionZh: '聊家人近況、相處距離感與日常趣事。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_emotions', category: 'daily', titleZh: '表達情緒', titleJa: '気持ち・感情を伝える', descriptionZh: '不只用「嬉しい／悲しい」，用母語者細膩情緒表達。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_food_travel', category: 'daily', titleZh: '聊食物及旅遊', titleJa: 'グルメ・旅の思い出', descriptionZh: '形容口感、推薦私房景點與分享踩雷經驗。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_drama', category: 'daily', titleZh: '分享電影與日劇心得', titleJa: '映画・ドラマの感想', descriptionZh: '自然分享近期看的真人日劇、角色演技與台詞共鳴。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_plans', category: 'daily', titleZh: '討論計畫', titleJa: '計画を相談する', descriptionZh: '與旅伴或朋友協調路線、預算與優先順序。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_misunderstanding', category: 'daily', titleZh: '解釋誤會', titleJa: '誤解を解く・説明する', descriptionZh: '禮貌澄清時間、內容或語氣上的誤解。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_disagree', category: 'daily', titleZh: '表達不同意見', titleJa: '違う意見を柔らかく伝える', descriptionZh: '先肯定對方再委婉提出另一角度的日文談話技巧。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_decline', category: 'daily', titleZh: '自然拒絕', titleJa: '角を立てずに断る', descriptionZh: '使用「せっかくなんですが」「ちょっと厳しくて」等自然婉拒。', defaultRegister: 'polite', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },
  { id: 'daily_past', category: 'daily', titleZh: '說明過去的經歷', titleJa: '過去の経験・エピソード', descriptionZh: '有起承轉合地敘述一段過去經歷與當時的心境轉折。', defaultRegister: 'casual', supportedZones: ['zone1', 'zone2', 'zone3', 'zone4'] },

  // Advanced (9)
  { id: 'advanced_podcast', category: 'advanced', titleZh: 'Podcast 主題討論', titleJa: 'ポッドキャスト風の雑談・議論', descriptionZh: '快節奏生活 Podcast 常見的接話、吐槽與觀點延伸。', defaultRegister: 'casual', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_values', category: 'advanced', titleZh: '生活價值觀', titleJa: '暮らしの価値観・働き方', descriptionZh: '探討理想生活節奏、消費觀與個人選擇。', defaultRegister: 'polite', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_complex_event', category: 'advanced', titleZh: '複雜事件敘述', titleJa: '複雑な経緯を整理して話す', descriptionZh: '含多層因果、條件與時間軸的事件完整敘述。', defaultRegister: 'polite', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_culture', category: 'advanced', titleZh: '社會文化差異', titleJa: '文化の違い・日本とマレーシア', descriptionZh: '比較日本與馬來西亞生活習慣、服務文化與溝通風格。', defaultRegister: 'polite', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_career', category: 'advanced', titleZh: '工作與職涯', titleJa: 'キャリア・今後の選択', descriptionZh: '深入討論職涯轉換、遠距工作與長期能力累積。', defaultRegister: 'polite', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_abstract', category: 'advanced', titleZh: '抽象話題', titleJa: '抽象的なテーマを語る', descriptionZh: '討論 AI、資訊過載、人際距離等高資訊密度議題。', defaultRegister: 'polite', supportedZones: ['zone3', 'zone4'] },
  { id: 'advanced_interview', category: 'advanced', titleZh: '深度訪談', titleJa: 'ロングインタビュー', descriptionZh: '像日本紀實訪談節目般的深度追問與長篇回應。', defaultRegister: 'polite', supportedZones: ['zone3', 'zone4'] },
  { id: 'advanced_topic_shift', category: 'advanced', titleZh: '即興話題切換', titleJa: '即興の話題転換', descriptionZh: '應對母語者聊天中突然跳題、插話與自然拉回主線。', defaultRegister: 'casual', supportedZones: ['zone2', 'zone3', 'zone4'] },
  { id: 'advanced_nuance', category: 'advanced', titleZh: '幽默、委婉表達及潛台詞理解', titleJa: 'ユーモア・遠回し・行間を読む', descriptionZh: '辨識日文委婉否定、京都式客套與對話背後的弦外之音。', defaultRegister: 'polite', supportedZones: ['zone2', 'zone3', 'zone4'] },
];

export function findTopicById(topicId: string): TopicDefinition {
  return CURRICULUM_TOPICS.find((t) => t.id === topicId) || CURRICULUM_TOPICS[2];
}
