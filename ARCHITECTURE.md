# ARCHITECTURE.md — 系統架構與技術決策

## 1. 技術選型

| 層級 | 選用技術 | 選型理由 |
|---|---|---|
| 前端與全端框架 | **Next.js 15 (App Router)** + **React 19** + **TypeScript** | 單一專案涵蓋 SSR/CSR UI 與 Server-side API Routes，確保 API Key 絕不暴露於瀏覽器；易於部署至本地、Docker 或 VPS。 |
| 樣式系統 | **Tailwind CSS** + CSS 設計 Token | Mobile-first 響應式、支援淺色/深色主題切換，輕鬆維護日系低飽和視覺系統。 |
| PWA 支援 | Web App Manifest (`public/manifest.webmanifest`) + Service Worker (`public/sw.js`) | 可安裝於 Windows 桌面瀏覽器與手機主畫面，兼顧桌機與行動端使用。 |
| 持久化資料庫 | **SQLite**（Node.js 22 內建 `node:sqlite` `DatabaseSync`） | 零原生 C++ 編譯相依（Windows 開箱即用）、完整 ACID 本地持久化、重整與重啟資料不遺失、測試可用 `:memory:` 毫秒執行。 |
| 客戶端語音快取 | **IndexedDB** (`src/lib/storage/recordings-idb.ts`) | 儲存使用者跟讀與口說錄音 Blob，支援即時對照回放、單筆刪除與關閉長期保留。 |
| 資料驗證 | **Zod** | 對所有 API 輸入、AI 結構化輸出、JSON 備份匯入進行嚴格 Schema Validation。 |
| 測試框架 | **Vitest**（單元與整合測試）+ **Playwright**（選配/自動化端對端檢驗） | 快速驗證核心自適應演算法、SRS、API 路由與資料備份還原。 |

---

## 2. 系統分層與模組架構

```text
src/
├── app/
│   ├── layout.tsx              # PWA Metadata、日文字體、主題與導覽外殼
│   ├── page.tsx                # Home：今日課程、續學、Zone 與待複習總覽
│   ├── diagnostic/page.tsx     # 初始能力診斷（分段/略過/基準建立）
│   ├── lesson/[id]/page.tsx    # 每日主題整合課程工作台（支援暫停與續學）
│   ├── listening/page.tsx      # 自然聽力 10 步驟盲聽模組
│   ├── speaking/page.tsx       # AI 情境口說 + 跟讀/即時反應/重述/自由說
│   ├── immersion/page.tsx      # 真實媒體沉浸庫（TXT/SRT/VTT/合法音訊/逐字稿）
│   ├── review/page.tsx         # 多維度 SRS 詞彙複習 + 個人文法弱點圖譜
│   ├── progress/page.tsx       # 進度圖表（分 Zone）+ 每週測驗 + 每月報告
│   ├── settings/page.tsx       # 學習設定、預算上限、API 狀態、隱私、備份匯入匯出
│   └── api/                    # 全 Server-side API Routes（絕不洩漏金鑰至前端）
│       ├── profile/route.ts
│       ├── diagnostic/route.ts
│       ├── lessons/route.ts & [id]/route.ts
│       ├── listening/attempt/route.ts
│       ├── speaking/turn/route.ts & evaluate/route.ts
│       ├── speech/tts/route.ts & stt/route.ts
│       ├── vocabulary/route.ts & [id]/review/route.ts
│       ├── grammar/route.ts
│       ├── immersion/route.ts & [id]/route.ts & [id]/generate/route.ts
│       ├── progress/route.ts
│       ├── assessment/weekly/route.ts & monthly/route.ts
│       ├── usage/route.ts
│       ├── backup/export/route.ts & import/route.ts & csv/route.ts
│       └── health/route.ts
├── lib/
│   ├── db/                     # SQLite schema、連線單例、資料存取層 (repositories)
│   ├── engine/                 # 核心教學演算法（純函式可單元測試）
│   │   ├── adaptive.ts         # AdaptiveLearningEngine（Zone 難度、時間分配、穩定規則）
│   │   ├── srs.ts              # ReviewScheduler（四維度 SRS、節流、題型選取）
│   │   └── grammar-graph.ts    # 文法弱點跨日跨情境驗證
│   ├── ai/
│   │   ├── config.ts           # Server-only 環境變數讀取、Provider 偵測與隱私揭露
│   │   ├── budget.ts           # 每日/每月費用估算、80% 警告與 100% 斷路保護
│   │   └── providers/          # 可替換 Provider 介面與實作
│   │       ├── types.ts
│   │       ├── llm.ts          # OpenAI-compatible / Gemini / Anthropic / Unconfigured
│   │       ├── stt.ts          # Whisper / OpenAI-compatible STT
│   │       └── tts.ts          # OpenAI TTS / Voicevox / 磁碟快取
│   ├── services/               # 七大獨立領域服務
│   │   ├── lesson-generator.ts
│   │   ├── conversation-engine.ts
│   │   ├── feedback-evaluator.ts
│   │   ├── immersion-parser.ts # TXT / SRT / VTT 字幕解析與句段提取
│   │   └── learner-context.ts  # 精簡結構化 Learner Context Summary 生成器
│   ├── curriculum/             # 內建旅遊/日常/進階主題庫與 Zone 1–4 精選教材
│   └── storage/                # IndexedDB 錄音儲存工具
└── components/                 # 日系極簡 UI 元件、語音播放器、麥克風控制器、圖表
```

---

## 3. AI 與語音 Provider 降級與誠實揭露設計

1. **所有金鑰僅存在於伺服器環境變數**（`process.env.*`），前端永遠只透過 `/api/health` 得知 `{ llmConfigured, sttConfigured, ttsConfigured, providerNames }`，不接觸任何憑證。
2. **無 API Key 時的安全行為**：
   - App 正常啟動並可完整操作：初始診斷、每日課程（使用內建精選 Zone 1–4 教材）、10 步驟自然聽力、跟讀錄音對照、多維度 SRS 複習、文法弱點追蹤、Immersion Library 字幕解析、進度圖表與備份還原。
   - **語音輸出（TTS）**：優先使用 Server TTS（含 SHA-256 音訊快取）；若未設定 API Key，自動切換至瀏覽器原生 Web Speech API (`ja-JP`)，UI 明確標示「瀏覽器日文合成語音（AI/系統語音，非真人母語錄音）」。
   - **語音輸入（STT）**：優先使用 Server STT（Whisper 等）；若未設定 API Key，提供瀏覽器 Web Speech API (`ja-JP`) 語音辨識，並在權限遭拒、離線或不支援瀏覽器時提供明確指引與手動日文補輸機制。
   - **動態 AI 口說對話與回饋**：若未設定 LLM API Key 或超過自訂費用上限，系統**明確顯示限制橫幅與設定指引**，**絕不**以預錄假對話冒充即時 AI 回覆。

---

## 4. 費用控制與快取架構

- **教材快取**：依 `(dateKey, themeId, zone, durationMinutes)` 快取每日課程於 SQLite，避免重整或重登重複呼叫 LLM。
- **TTS 音訊快取**：以 `SHA-256(provider + voice + speed + japaneseText)` 儲存 `.mp3`/`.wav` 於 `data/tts-cache/`，重複播放單句循環零額外費用。
- **Context 長度控制**：`buildLearnerContextSummary()` 嚴格輸出精簡 JSON 摘要（約 300–600 tokens），不將全量歷史紀錄送入模型。
- **預算守衛（Budget Guard）**：每次付費請求前檢查當日與當月已累計估算費用，達 80% 提示警告，達 100% 拒絕新付費請求並切換為已快取/離線教材。
- **誠實計價標記**：所有費用欄位明確標記 `costStatus: 'estimated' | 'unknown'`，絕不偽造帳單精準數字。

---

## 5. 資料隱私與跨裝置同步規劃

- **目前階段（Local-first）**：所有學習紀錄儲存於本地 SQLite（`data/nihongo-lab.sqlite`），錄音預設僅存於瀏覽器 IndexedDB（可一鍵停用保留或單筆刪除）。UI 明確標示目前為本地儲存，**不宣稱**已具備雲端即時跨裝置同步。
- **完整遷移能力**：透過 JSON 完整備份匯出/匯入，即可在 Windows 電腦與手機間手動轉移資料，或於個人區域網路/Tailscale 存取同一台自架伺服器達成跨裝置共用。
- **未來跨裝置同步擴充路線**：因資料庫存取已抽象於 `src/lib/db/repositories.ts`，後續只需替換為 PostgreSQL / Turso（LibSQL）並加上單一使用者 Passkey/Auth Session 保護，即可安全升級雲端多裝置同步。
