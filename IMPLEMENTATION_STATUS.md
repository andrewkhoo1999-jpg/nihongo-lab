# IMPLEMENTATION_STATUS.md — 實作與驗證狀態報告

最後更新：2026-12-19

> 本文件嚴格區分「自動化測試已驗證」、「已實作但尚待真人／真實 API Key／實體麥克風或手機操作驗證」以及「尚未實作（刻意延後或明確界線）」。

---

## 1. 自動化驗證結果摘要

| 檢驗項目 | 執行指令 | 結果 |
|---|---|---|
| TypeScript 嚴格型別檢查 | `npm.cmd run typecheck` | **通過**（0 errors） |
| Vitest 單元與整合測試 | `npm.cmd run test` | **通過**（4 測試檔、35/35 tests passed，含 IPADIC 精準平假名轉換與 TTS 數字／外來語校正、口說截斷 JSON 自動復原與 Gemini→Groq 容錯切換、Gemini TTS 併發去重與 429 重試、全歷史去重與重複課程攔截、YouTube/RSS 解析、同日多組疊加、Firebase 憑證與 PIN 鎖） |
| Next.js Production Build | `npm.cmd run build` | **通過**（33/33 routes 編譯成功） |
| Production Server Live HTTP 冒煙測試 | `next start -p 3199` 實測所有頁面與 API | **通過**（22 個 GET 路由全 200 OK、POST `/api/lessons` 與 `/lesson/[id]` 正常、無 Key 時 `/api/speaking/turn` 正確回傳 503 誠實拒絕） |

---

## 2. 已實作且通過自動化驗證之功能

1. **個人化 Learner Profile 與持久化 SQLite (`node:sqlite`)**：預設載入繁體中文介面、JLPT N2 100/180 參考背景、Zone 2 Normal Native 起始設定；重整與重啟後資料完整保存。
2. **初始能力診斷（`/diagnostic` 與 `/api/diagnostic`）**：9 項聽說測驗、分段儲存、略過與計分邏輯（不以 JLPT N2 分數假設口說程度）。
3. **每日主題式課程（`/`、`/lesson/[id]`、`/api/lessons`）**：支援 20/30/40 分鐘動態時間分配（永保留聽力與口說）、SQLite 當日快取、暫停與續學、35 個旅遊／日常／進階主題庫及 Zone 1–4 精選教材。
4. **自然聽力 10 步驟盲聽（`/listening`、`/api/listening/attempt`）**：嚴格於前 5 步隱藏逐字稿與翻譯、分開儲存首次盲聽／重聽／看字幕後成績、純日文 TTS 防混入中文守衛（單元測試已驗證）。
5. **自適應難度引擎（`src/lib/engine/adaptive.ts`）**：多日獨立樣本穩定規則（單次滿分不升級、單次失常不降級；連續 ≥3 次獨立樣本才建議升降級）。
6. **四維度詞彙 SRS 與文法弱點圖譜（`/review`、`/api/vocabulary`、`/api/grammar`）**：閱讀／聽覺／即時理解／主動口說四維度嚴格隔離；主動詞彙與文法掌握均需跨日且跨情境驗證；複習積壓自動節流新增量。
7. **真實媒體沉浸庫（`/immersion`、`/api/immersion`）**：支援 TXT/SRT/VTT 字幕匯入解析、標記聽不懂句子、記錄無字幕理解度、自備合法音訊播放、明確區分真實媒體與 AI 教材。
8. **進度分析、每週檢測與每月能力報告（`/progress`、`/api/progress`、`/api/assessment/weekly`）**：全真實紀錄、依 Zone 分層統計不混比、資料不足時誠實顯示「尚無足夠資料」與「缺乏足夠證據」。
9. **安全與費用治理（`/settings`、`/api/health`、`/api/usage`）**：前端零 API Key 暴露（測試已驗證）、無 API Key 時安全降級且不冒充假 AI 回覆、每日/每月估算預算上限 80% 警告與 100% 阻斷新付費請求。
10. **完整資料備份還原與匯出（`/api/backup/export`、`/import`、`/csv`）**：JSON 全庫匯出 → 清除 → 還原驗證通過、詞彙與聽力 CSV 匯出通過。

---

## 3. 已實作但尚待真人操作／外部憑證驗證之項目

以下功能程式碼已完成並通過型別與單元測試，但因目前環境未提供外部 API Key、實體麥克風與實體手機，仍需您啟動後親自驗證：

1. **真實 LLM 多回合 AI 口說對話與深度個人化回饋**：需在 `.env.local` 填入 `LLM_API_KEY`（OpenAI / Gemini / Anthropic 皆可）後實際測試 `/speaking` 多輪追問與結束回饋品質。
2. **伺服器端 Whisper STT 與 OpenAI TTS / VOICEVOX 語音合成**：需填入 `STT_API_KEY` / `TTS_API_KEY`（或啟動本機 VOICEVOX）後驗證音質、多聲線與磁碟快取檔寫入。
3. **真實麥克風錄音、跟讀錄音對照與瀏覽器 Web Speech API (`ja-JP`)**：需在 Chrome/Edge 實際授權麥克風、測試權限遭拒提示與 IndexedDB 回放刪除。
4. **手機實體瀏覽器 PWA / Sideloadly `.ipa` 真機驗證**：已新增 Capacitor iOS 設定（`capacitor.config.ts`）、App Icon / Splash 1024px & 2732px PNG 資源、iOS `Info.plist` 麥克風／語音辨識權限腳本（`scripts/configure-ios.mjs`）、Safe Area 適配、後端 `Dockerfile` 與 GitHub Actions 未簽署 `.ipa` 工作流（`.github/workflows/build-ios-ipa.yml`）；尚待您推送至 GitHub 觸發 `macos-latest` 打包 `NihongoLab-iOS.ipa` 並以 Sideloadly 裝進 iPhone 實機驗證。

---

## 4. 尚未實作與已知限制

1. **Firebase Firestore 雲端持久化與跨裝置同步（已實作，待填入真實專案憑證驗證）**：已實作零相依官方 Firestore REST API 同步層（`src/lib/db/firestore-sync.ts`）與選配個人存取密碼鎖（`APP_ACCESS_PIN`）；啟動時自動從 Firestore 還原、每次寫入即時同步，未設定時維持本機 SQLite。待您在 Render / `.env.local` 填入真實 `FIREBASE_SERVICE_ACCOUNT_JSON` 後進行實機端對端驗證。
2. **內建離線精選教材集數**：目前內建 4 套完整跨 Zone（Zone 1 / Zone 2 × 2 / Zone 3 / Zone 4）深度精選主題課包；其餘 31 個主題在設定 `LLM_API_KEY` 後可動態即時生成對應各 Zone 的完整課程。
3. **發音與音高重音（Pitch Accent）客觀評分**：因一般 STT 無法可靠量測日語高低音調，系統依規定**不虛構發音分數**，於口說回饋明確告知語音辨識成功不等於發音正確。
4. **公開 RSS 自動抓取解析**：Immersion Library 已支援記錄 RSS 來源與手動貼上/匯入逐字稿與本機音訊；自動定時背景抓取外部 Podcast RSS feed 留待後續擴充（確保完全合規與不觸發無授權連線）。
