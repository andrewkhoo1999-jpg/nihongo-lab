# 日本語 Lab — Japanese Immersion Lab

一套專為自然日語沉浸、即時聽力理解、主動口說與真實情境溝通打造的個人化 AI 日文學習 PWA。

---

## 專案文件索引

- [PRODUCT_SPEC.md](./PRODUCT_SPEC.md)：完整產品規格、學習者背景、SLA 教學原則與驗收基準
- [LEARNING_ENGINE.md](./LEARNING_ENGINE.md)：四級自然日語 Zone、防單次雜訊適應規則、四維度 SRS 與文法弱點跨日驗證
- [ARCHITECTURE.md](./ARCHITECTURE.md)：Next.js + SQLite (`node:sqlite`) + 可替換 AI/語音 Provider 架構與隱私設計
- [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md)：Phase 1–3 分階段執行紀錄
- [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)：已驗證功能、自動化測試結果、待真人驗證項目與已知限制
- [AGENTS.md](./AGENTS.md)：長期維護與教學原則守則
- [.env.example](./.env.example)：完整環境變數設定範例

---

## 1. 開發與執行環境需求

- **Node.js 22.13+**（已安裝 `v22.23.5` 至 `%LOCALAPPDATA%\Programs\nodejs`，採用內建 `node:sqlite`，Windows 免安裝 C++ 編譯工具）
- 現代瀏覽器（建議 Chrome / Edge，支援 Web Speech API `ja-JP` 與 MediaRecorder）

---

## 2. 安裝與啟動方式

```powershell
# 進入專案目錄
cd "C:\Users\Andrew Khoo\.gemini\antigravity\scratch\nihongo-lab"

# 1. 安裝相依套件（Windows PowerShell 若因執行原則無法直接執行 npm.ps1，請用 npm.cmd）
npm.cmd install

# 2. 建立本機環境變數檔（選填；即使不填 API Key 也能完整啟動並使用內建教材）
Copy-Item .env.example .env.local

# 3. 啟動開發模式
npm.cmd run dev

# 或建置並啟動 Production 模式
npm.cmd run build
npm.cmd run start
```

啟動後開啟瀏覽器前往 `http://localhost:3000`。  
於手機與 Windows 瀏覽器皆可透過瀏覽器選單「安裝應用程式 / 加入主畫面」以 PWA 模式使用。

---

## 3. AI 與語音服務設定方法

所有金鑰僅讀取於伺服器端 `.env.local`，**絕不暴露於前端**。

### 方案 A：OpenAI 一站式（最省事）
在 `.env.local` 填入：
```env
LLM_PROVIDER=openai
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o-mini

STT_PROVIDER=openai
STT_API_KEY=sk-...
STT_MODEL=whisper-1

TTS_PROVIDER=openai
TTS_API_KEY=sk-...
TTS_MODEL=gpt-4o-mini-tts
TTS_DEFAULT_VOICE=alloy
```

### 方案 B：Gemini / Anthropic + 本機免費高自然度日文語音 VOICEVOX
- LLM 可切換 `LLM_PROVIDER=gemini`（`gemini-2.5-flash`）或 `anthropic`（`claude-3-5-haiku-latest`）。
- TTS 可搭配本機免費的 [VOICEVOX](https://voicevox.hiroshiba.jp/)：`TTS_PROVIDER=voicevox`、`VOICEVOX_BASE_URL=http://127.0.0.1:50021`。

### 方案 C：零費用無 API Key 模式
- 不填任何 API Key 即可啟動使用：初始診斷、Zone 1–4 精選教材、10 步驟盲聽流程、跟讀錄音對照、四維度 SRS、文法弱點圖譜、Immersion Library 字幕匯入與進度分析皆可運作。
- 系統會在介面上**誠實標示**動態 AI 口說回覆與 AI 回饋尚未啟用，絕不以假回覆冒充。

---

## 4. 預估長期使用成本（單人每日 30 分鐘假設）

> 以下為依公開定價之**估算值**，實際金額依各廠商即時費率與快取命中率為準；App 內建每日／每月預算上限守衛與快取機制。

假設條件：每日學習 30 分鐘、每月 25 天、啟用課程快取與 TTS SHA-256 磁碟快取：
- **LLM（`gpt-4o-mini` 或 `gemini-2.5-flash`）**：每日 1 堂課生成 + 6–8 回合口說 + 1 次深度回饋（約 8,000 input + 3,000 output tokens）≈ **\$0.003 / 天（約 \$0.08 / 月）**。
- **STT（`whisper-1`）**：每日約 4 分鐘實際講話音訊 × \$0.006/分 ≈ **\$0.024 / 天（約 \$0.60 / 月）**（若改用瀏覽器 Web Speech API `ja-JP` 則為 **\$0**）。
- **TTS（`gpt-4o-mini-tts` 含本機磁碟快取）**：每日新增約 1,500 日文字元（重複循環播放 0 費用）≈ **\$0.018 / 天（約 \$0.45 / 月）**（若改用本機 VOICEVOX 或瀏覽器語音則為 **\$0**）。
- **估算總計**：全雲端開滿約 **\$1.1–\$2.0 USD / 月**；若 STT/TTS 用本機/瀏覽器方案則約 **\$0.1–\$0.3 USD / 月**。

---

## 5. 打包 iOS `.ipa` 並使用 Sideloadly 安裝到 iPhone

本專案已內建與您既有 iOS 打包習慣一致的 **Capacitor + GitHub Actions (`macos-latest`) 未簽署 `.ipa` 工作流**（[build-ios-ipa.yml](./.github/workflows/build-ios-ipa.yml)）。

### 步驟 1：先讓後端上線（保護 API Key 並保存 SQLite）
因本系統有伺服器端 SQLite 與 AI API Key（不可放進前端 `.ipa`），請擇一啟動後端：
- **雲端單機部署（推薦，出門 4G/5G 也能用）**：使用專案內建 [Dockerfile](./Dockerfile) 部署至 Zeabur / Railway / Fly.io / Render（掛載磁碟至 `/app/data`），並於該平台環境變數設定 `LLM_PROVIDER=gemini`、`LLM_API_KEY=<Google AI Studio 免費 Key>`、`LLM_MODEL=gemini-2.5-flash`。取得專屬 HTTPS 網址（例：`https://nihongo-lab.zeabur.app`）。
- **家中 Windows 自架**：在 Windows 執行 `npm.cmd run start`（若搭配免費 Tailscale 或 Cloudflare Tunnel 可取得 HTTPS 網址，iPhone 開啟麥克風建議使用 HTTPS）。

### 步驟 2：透過 GitHub Actions 自動產出 `NihongoLab-iOS.ipa`
1. 將 `nihongo-lab` 推送至您的 GitHub Repository。
2. 到 GitHub Repository 的 **Actions** → 選擇 **Build iOS IPA (日本語 Lab)** → 點 **Run workflow**。
3. 在 `server_url` 欄位貼上步驟 1 的後端網址（或先於 Repo Settings → Variables 設定 `CAPACITOR_SERVER_URL`）。
4. 等待約 3–5 分鐘建置完成後，下載 Artifact 中的 **`NihongoLab-iOS.ipa`**（已自動配置日文口說所需的 `NSMicrophoneUsageDescription`、`NSSpeechRecognitionUsageDescription`、App Icon、啟動畫面與瀏海安全區）。

### 步驟 3：使用 Sideloadly 安裝至 iPhone
1. 開啟 Windows 版 **Sideloadly**，連上 iPhone。
2. 將 `NihongoLab-iOS.ipa` 拖進 Sideloadly，填入您的 Apple ID 並點擊 **Start**。
3. iPhone 上前往「設定 → 一般 → VPN 與裝置管理」信任開發者憑證即可開啟「日本語 Lab」（建議在 Sideloadly 開啟 Wi-Fi 自動續簽，省去每 7 天手動插線）。

---

## 6. 常用開發與測試指令

```powershell
npm.cmd run typecheck   # TypeScript 嚴格型別檢查
npm.cmd run test        # Vitest 單元與整合測試
npm.cmd run build       # Next.js Production Build
```
