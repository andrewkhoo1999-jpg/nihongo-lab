# DEVELOPMENT_PLAN.md — 分階段開發計畫（已完成初版全三階段核心功能）

本專案採垂直切片（Vertical Slice）完成 Phase 1–3 核心功能並通過型別檢查、單元/整合測試與 Production Build。

## Phase 1：基礎可用版本
- [x] 建立專案架構（Next.js 15 + React 19 + TypeScript + Tailwind CSS + SQLite `node:sqlite` + PWA Manifest / Service Worker）
- [x] 建立完整核心文件（README / PRODUCT_SPEC / ARCHITECTURE / LEARNING_ENGINE / DEVELOPMENT_PLAN / IMPLEMENTATION_STATUS / AGENTS / .env.example）
- [x] 建立 SQLite Schema、Learner Profile（對齊使用者 N2 100/180 初始參考背景）與持久化存取層
- [x] 初始能力診斷流程（9 項實測、20–30 分鐘、可分段保存與略過、不以 JLPT 分數取代口說評估、預設從 Zone 2 起測）
- [x] 每日主題式課程生成器（20 / 30 / 40 分鐘、支援暫停與續學、單一主題串聯五個模組與快取）
- [x] 自然聽力 10 步驟盲聽模組（純日文音訊、不預先顯示逐字稿、首次/重聽/看字幕三組紀錄分離、TTS 合成語音明確標示）
- [x] 真正語音輸入（Server Whisper STT + 瀏覽器 Web Speech API `ja-JP`）與語音輸出（Server TTS 含快取 + 瀏覽器 `ja-JP` TTS）
- [x] AI 口說情境對話（Guided / Natural / Challenge 三模式、4–10 回合、結束集中回饋或即時糾正、無 Key 時誠實顯示限制）
- [x] 詞彙儲存與複習、學習紀錄與基礎 Dashboard（全真實紀錄、無假數據）

## Phase 2：個人化學習引擎
- [x] 自適應難度引擎（4 Zones + 8 維難度向量 + 多日穩定規則防單次雜訊）
- [x] 四維度詞彙掌握（閱讀 / 聽覺 / 即時理解 / 主動口說）+ 節流新增（預設 3–5 個/日）+ 六種複習模態
- [x] 個人化文法弱點圖譜（自動從聽不懂/口說錯誤收集、跨日跨情境驗證）
- [x] 跨課程錯誤追蹤與精簡 Learner Context Summary 注入下一堂課
- [x] 跟讀（Shadowing IndexedDB 錄音對照）、即時反應（Instant Response）、口頭重述（Retelling）、自由口說（Free Speaking 30–120 秒）
- [x] 每週能力檢測（每 7 天，新素材盲測）
- [x] 詳細進度分析（依 Zone 分組趨勢、絕不混比不同難度）
- [x] API 費用與用量管理（快取、估算標記、80% 警告、100% 停止新付費請求）

## Phase 3：真實媒體與進階功能
- [x] Immersion Library（新增日劇、YouTube、Podcast、逐字稿、TXT/SRT/VTT 字幕、使用者合法音訊）
- [x] 字幕逐句解析、標記聽不懂、生詞提取、無字幕理解度紀錄、明確區分真實母語媒體與 AI 教材
- [x] 依據真實媒體生成理解題與口說練習（有 Key 時用 AI、無 Key 時誠實提供本機規則候選詞）
- [x] 每月能力報告（每 4 週，含「缺乏足夠證據」誠實標示）
- [x] 完整 JSON 備份/還原、CSV 匯出、刪除學習紀錄、刪除個別錄音與錄音保留設定
- [x] 隱私透明說明與未來跨裝置同步擴充方案文件
- [x] 單元測試、整合測試、Live HTTP 冒煙驗證、TypeScript 型別檢查與 Production Build
