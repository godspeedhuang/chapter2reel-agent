# ArcReel 架構拆解

> 2026-12-02 調研。來源是 ArcReel 原始碼（GitHub `ArcReel/ArcReel` main，commit `61960f9`，2026-12-02）和 repo 內的文件站原始檔 `website/docs/`（就是 docs.arc-reel.com 的內容）。
> Context7 這次沒用上：雲端環境連不到 context7.com，所以改成直接讀原始碼和 ADR，這比文件更準。
> 授權是 AGPL-3.0。可以讀、可以學架構，不要直接複製程式碼進我們的 repo。

## TL;DR

1. **ArcReel 已經拿掉「orchestrator 加 5 個 subagent」的架構。** 部落格和舊版 README 寫的是 5 個編排型 subagent（分析角色、切旁白、正規化劇本、寫分集腳本、生成資產）。[ADR 0134](https://github.com/ArcReel/ArcReel/blob/main/docs/adr/0134-agent-capability-boundary-and-four-layer-harness.md) 把它們全撤了，理由是這些 subagent 「只是服務端工具的薄殼，增加延遲與上下文損耗」。
2. **現在的架構是：一個主 agent，加上 67 個 MCP 工具，加上一個寫在程式碼裡的工作流狀態機（`get_workflow_plan`），加上 Skills，加上 2 個唯讀審圖／審片 subagent。**
3. **流程控制不交給 LLM 判斷。** 「下一步做什麼」由 Python 程式根據專案檔案狀態算出 `next_action`，agent 的主迴圈是：問計畫 → 照 `next_action` 呼叫工具 → 給使用者看摘要 → 使用者確認 → 再問計畫。
4. **subagent 只在兩種情況用：** 隔離大量圖片（審圖、審片），以及讀長篇原文。不拿來包裝流程步驟。
5. **對我們的啟示：** 前一份報告建議的「orchestrator 加 4 個 subagent（角色／劇本／美術／配音）」應該改掉。改成主 agent 加工具，再加一個 `get_workflow_plan` 狀態機工具，subagent 只留 `novel-reader` 和 `review-images`。這個架構更好 demo，也更好在報告裡解釋。

---

## 1. 系統分層

```
創作者 ──► React 工作台 ──► FastAPI（REST + SSE）──► 內嵌 Agent Runtime（Claude Agent SDK）
外部 Agent ──► 遠端 MCP（/mcp）─────────────────────┐        │
                                                    ▼        ▼
                                           Agent 工具宣告（server/agent_toolset，單一來源）
                                                    │
                                                    ▼
                                    應用服務 ──► 核心庫 lib/（專案、產物、計費）
                                        │                 │
                                        ▼                 ▼
                                    生成佇列 ──► 供應商呼叫通道（文字／圖片／影片／音訊）
                                        │
                                        ▼
                         SQLite／PostgreSQL ＋ 專案目錄（project.json、scripts/、媒體檔）
```

| 層 | 技術 | 職責 |
| --- | --- | --- |
| `frontend/` | React 19 SPA | 工作台、側邊 Agent Copilot、工作流面板、畫布 |
| `server/` | FastAPI、Claude Agent SDK | HTTP／SSE、內嵌 agent、遠端 MCP、用例編排 |
| `lib/` | Python、SQLAlchemy async、Alembic | 領域規則：專案、產物版本、生成佇列、計費、供應商抽象、FFmpeg 成片、剪映草稿 |
| `agent_runtime_profile/` | `CLAUDE.*.md`、`.claude/skills/`、`.claude/agents/` | agent 的「人格」和方法論，跟程式碼分開維護 |

依賴方向是單向的：`server/` 依賴 `lib/`，反過來不行，並用 import-linter 檢查。

## 2. Agent 的四層 Harness（核心設計）

這是 ArcReel 最值得學的地方，出自 ADR 0134。

| 層 | 放在哪 | 負責什麼 |
| --- | --- | --- |
| **L1 工具集（MCP）** | `server/agent_toolset/` | 能力邊界、強型別參數、交易鎖和版本檢查、**會自我解釋的結構化錯誤**（`problem.code` 加 `problem.action`）。不放流程教學。 |
| **L2 製作計畫（狀態機）** | `lib/workflow/` → 工具 `get_workflow_plan` | 權威的專案狀態、每個操作能不能做（`status.operations`）、結構化的 `next_action` 和 `next_alternatives`。 |
| **L3 Skills** | `agent_runtime_profile/.claude/skills/` | 創作方法、跨工具的編排食譜、審圖 rubric。漸進揭露，需要時才讀 reference。 |
| **L4 宿主外殼** | `CLAUDE.drama.md` 等 | 很薄的 system prompt：模式身分、路徑規則、沙箱規則、什麼時候派 subagent。 |

### 2.1 工具（67 個）

工具按領域分組，內嵌 agent 和外部 MCP 共用同一份宣告（[ADR 0087](https://github.com/ArcReel/ArcReel/blob/main/docs/adr/0087-agent-toolset-single-declaration.md)）。主要幾組：

- **計畫**：`get_workflow_plan`、`get_project_cost`、`get_model_capabilities`
- **原文和分集**：`upload_source`、`plan_episodes`、`reset_episode_planning`、`manage_episode`
- **劇本**：`generate_script_plan` → `patch_script_plan` → `confirm_script_review` → `generate_episode_script` → `patch_episode_script`
- **資產**：`generate_assets`、`get_asset_sheet_status`、`edit_images`、`list_character_derivatives`、`apply_global_assets`
- **分鏡**：`generate_storyboards`、`generate_grid`、`split_grids`、`manage_end_frame`、`get_prompt_preview`
- **影片和音訊**：`generate_videos`、`generate_narration_audio`、`generate_character_voice_sample`、`confirm_character_voice_sample`
- **審閱（唯讀）**：`inspect_images`、`inspect_video_units`
- **剪輯和輸出**：`manage_timeline`、`edit_timeline`、`render_final_cut`、`export_jianying_draft`
- **版本**：`list_resource_versions`、`restore_resource_version`（9 種資源都能回滾）

工具合併有 4 條硬規則：長任務和短任務不合併；跨專案和專案內的工具不合併；唯讀審閱工具和寫入工具不合併；遷移策略不同的工具不合併。

### 2.2 工作流狀態機（`get_workflow_plan`）

`lib/workflow/workflow_state.py` 定義的 `next_action` 類型，就是整條流程：

```
collect_project_input      確認模式、上傳原文
 → plan_episodes            服務端分批切集（agent 不把整本小說讀進主 context）
 → prepare_script_plan      產生結構化劇本草稿和 new_assets（新角色／場景／道具）
 → confirm_script_plan      ★ 使用者確認劇本和新資產
 → generate_script / author_prompts   補每個鏡頭的視覺 prompt
 → generate_asset_sheets    生成角色三視圖、場景、道具圖 → ★ 審圖 → ★ 使用者確認
 → generate_storyboards     生成分鏡圖（或 generate_grid 多宮格）→ ★ 審圖 → ★ 使用者確認
 → generate_videos          ★ 整批准入評估和費用確認後才送出
 → create_edit_timeline     補 TTS 旁白、建時間軸、成片或匯出剪映草稿
（例外分支：repair_video_units、wait_for_task、reset_episode_planning）
```

agent 主迴圈寫在 `video-workflow/SKILL.md`：

> 查計畫 → 照 `next_action`（或使用者點名、且 `status.operations` 准入的操作）呼叫工具 → 展示摘要和審核結論 → 使用者確認後重新查計畫。

重點是：**流程順序、准入條件、什麼算完成，全都寫在 Python 裡**，LLM 只負責執行和溝通。所以不會跳步，也不會在錯的時機花錢。

### 2.3 Subagent：只剩兩個唯讀的

- `review-images`：只能用 `inspect_images`、`Read`、`Glob`、`Grep`，由執行期的 `AgentAccessPolicy` hook 在程式碼層強制白名單。它會讀審圖 rubric（`generate-assets/references/image-review.md`），回傳純文字報告。
- `review-footage`：審影片，同樣唯讀。
- 用途有兩個：(1) 把幾十張 base64 圖片隔離在子 context，不塞爆主 agent；(2) 物理上杜絕審圖時誤觸發付費生成。
- 審圖的分組：同類型、每組最多 20 張，**平行派發**。
- 另外，主 agent 遇到「長原文細讀、跨集整理」時，會派一般用途 subagent，只傳檔案路徑和交付要求，只收回精簡摘要。

## 3. 資料模型

### 3.1 專案目錄

```
projects/{name}/
  project.json                      專案設定、角色／場景／道具登記、分集清單
  source/                           原文
  drafts/episode_{N}/script_plan_*.json   劇本草稿（確認前）
  scripts/episode_{N}.json          正式劇本（確認後）
  characters/ scenes/ props/ products/    資產圖（含衍生）
  storyboards/ grids/               分鏡圖、多宮格聯合圖
  videos/ reference_videos/ audio/ output/
  versions/history.sqlite3          所有產物的版本歷史
```

### 3.2 兩個鎖死的模式

建立專案時就選定，之後不能改：

- `content_mode`：`narration`（旁白解說）、`drama`（劇情演繹）、`ad`（廣告）
- `generation_mode`：`storyboard`（分鏡圖生影片：先出圖，再當首幀生影片）、`reference_video`（參考生影片：直接把資產圖當 reference 生影片）

劇本主結構跟著模式走：旁白是 `segments[]`，劇情是 `scenes[]`，參考生影片是 `video_units[]`。

### 3.3 資產引用語法

劇本和 prompt 裡用 `@[角色名]` 引用登記過的資產，衍生形態寫成 `@[角色名/衍生名]`（例如 `@[張三/戰損]`）。外貌細節不寫在每個鏡頭裡，全部沿用資產圖。

### 3.4 產物版本與「時效」

每個產物都會登記它是根據哪些輸入生成的。輸入一改，產物就標成 `stale`，但預設會沿用、不自動重生，要使用者點名才重做。這讓「改了一個角色」的影響範圍很清楚。

## 4. 角色一致性怎麼做

1. **三視圖資產圖**：角色固定生成橫版 16:9、純白背景的三視圖（正面、90 度側面、背面），三格要一致。場景是單張全景，道具是淺灰背景單張。
2. **敘事式 description**：資產描述寫成連貫段落，不堆關鍵字。最終 prompt（版面、防崩壞、反向提示詞）由服務端統一拼裝，生成前可以用 `get_prompt_preview` 看逐字 prompt。
3. **角色衍生（本體／衍生）**：例如「張三」和「張三/戰損」。衍生的 description 只寫相對本體的變化，本體圖成功後才生成衍生，並以本體為基礎。這跟 FilmWorld 的「狀態 ID」是同一個概念。
4. **參考圖自動裝配順序**：商品參考 → 角色、場景、道具資產圖 → **上一張分鏡圖**。prompt 裡的 `@[名稱]` 會被替換成「圖 N」。設 `segment_break=true` 可以斷開上一張分鏡的參考（例如換場時）。
5. **先查參考圖上限**：生成前用 `get_model_capabilities` 查圖片模型的 `max_reference_images`，超過就減少出場資產、斷開上一張分鏡，或換模型。
6. **多宮格模式**（`grid_storyboard`）：一次生成一張多格聯合圖再切開，同一張圖內的角色自然一致。分兩段做：聯合圖先給使用者審，同意後才 `split_grids`。
7. **編輯和重生分開**：小修（髮色、手部畸形、雜物）用 `edit_images`；推翻構圖則先改 description 或 `image_prompt`，再重生。
8. **跨專案資產庫**：角色可以存進本地全域資產庫，給下一個專案重用。

## 5. 配音

- 旁白：專案層設定 TTS 供應商、`narration_voice`、`narration_speed`，用 `generate_narration_audio` 逐條合成，寫回劇本的 `generated_assets.narration_audio`。配音不擋影片生成，兩條線平行。
- 角色聲音：**嚴格兩步**。第一步 `generate_character_voice_sample` 產生候選（付費，不寫入專案）；使用者在網頁試聽後，第二步 `confirm_character_voice_sample` 才正式存成角色的參考音訊。開啟 `character_voice_binding="reference_audio"` 後，影片生成會帶入角色聲音。
- 音訊試聽被刻意留在 Web UI，不給 agent（agent 聽不到）。

## 6. Human-in-the-loop 與花費控制

產品原則（`PRODUCT.md`）寫明了：「審核優先於自動」、「代價先於執行」。

| 確認點 | 怎麼做 |
| --- | --- |
| 分集結果 | 每批展示每集標題、鉤子、首尾原文 |
| 劇本草稿 + 新資產 | `confirm_script_review` 前必須明確確認 |
| 資產圖、分鏡圖 | `review-images` 先審，結論交給使用者，用 `AskUserQuestion`（multiSelect）一次勾選要重做的項目 |
| 影片生成 | 整批准入評估，結果分成放行、待確認、受阻三種；待確認時展示每個單元的時長檔位和費用 |
| 角色聲音 | 兩步確認 |
| 破壞性操作 | 先 `dry_run` 預覽影響，刪除只進回收站 |

使用者可以授權「全自主」，跳過逐批審閱。

## 7. 生成佇列、供應商、計費

- **生成佇列**（`lib/generation/`）：任務持久化到資料庫，按供應商分別限制圖片、影片、音訊的併發，文字任務最多同時 16 條。單一鏡頭失敗不影響同批其他鏡頭，每個 ID 都分開回報 `succeeded`／`failed`／`blocked`／`skipped`。
- **斷線續跑**：影片任務記下供應商任務號，服務重啟後自動續查，避免重複扣費。
- **供應商抽象**：能力（capabilities）、設定、呼叫通道分層。內建了 Gemini（Nano Banana）、Seedream、GPT Image、Veo、Seedance、Kling、Sora、Vidu、Grok 等，也能自訂端點。
- **ComfyUI**：用 `comfyui` 協定接入。匯入「Export (API)」格式的 workflow JSON 後，ArcReel 會自動推斷哪個節點收 prompt、哪個收參考圖、哪個輸出成品，讓使用者確認綁定。這跟前一份報告的建議一樣：ComfyUI 是固定模板的後端，不讓 agent 即時拼節點。
- **計費**：每次呼叫依模型目錄的價目表記帳，前端可看預估和實際花費。

## 8. 前端（可以直接對照 CopilotKit）

`frontend/src/components/` 裡跟我們最相關的：

| 資料夾 | 內容 | 對應到我們 |
| --- | --- | --- |
| `copilot/` | `AgentCopilot`、`AgentComposer`、`AgentQuestionnaire`（agent 問選擇題）、`TodoProgress`（agent 的待辦清單）、`ContextUsageIndicator`、`SlashCommandMenu` | CopilotKit 側邊欄、`useCopilotAction` 的 HITL 渲染 |
| `workflow/` | `WorkflowPanel`、`StepListRow`、`StepActButton`、`BatchAdmissionSummary`（批次費用確認）、`ProblemList`、`StaleArtifacts` | 階段式工作區的步驟清單 |
| `canvas/` | 分集頁、分鏡（`grid`）、時間軸（`timeline`）、`lorebook`（設定集）、原文審閱 | 角色卡、分鏡時間軸、預覽 |

前端和後端用兩條 SSE：一條串流 agent 對話，一條推送「專案變更了，請重新讀取」。所有狀態以服務端判定為準，前端不自己用「檔案存不存在」推論。

---

## 9. 對我們（deepagents + Next.js + CopilotKit）的建議架構

### 9.1 修正前一份報告的建議

前一份報告寫「Orchestrator + 4 個 subagent（角色、劇本、美術、配音）」。看完 ArcReel 的 ADR 後，建議改成下面這樣：

```
主 agent（deepagents create_deep_agent）
 ├─ 工具：get_workflow_plan()            ← 用 Python 寫的狀態機，回傳 next_action
 ├─ 工具：extract_characters / write_storyboard / generate_character_sheet /
 │        render_shot / synthesize_voice / compose_video  …（每個都回結構化結果和錯誤）
 ├─ subagent：novel-reader      只讀長篇原文，回傳角色和場景摘要（context 隔離）
 └─ subagent：review-images     唯讀，用 vision 模型比對分鏡和角色參考圖，回傳評分報告
```

理由：

- **好 demo，也好寫報告**：「狀態機決定下一步，LLM 負責執行和跟人溝通」很容易解釋，也很容易畫成圖。
- **不會亂跳步、亂花錢**：准入條件寫在程式碼裡。
- **subagent 有真正的理由存在**：一個是 context 隔離，一個是權限隔離。不是為了分工好看。
- deepagents 本來就有 `write_todos`、虛擬檔案系統和 `interrupt_on`，可以直接對應到 ArcReel 的 TodoWrite、專案檔案和確認點。

### 9.2 可以直接借的設計

| ArcReel 做法 | 我們的簡化版 |
| --- | --- |
| `get_workflow_plan` 回傳 `next_action` | 一個 Python 函式，看 `state/` 下有哪些檔案、哪些已確認，回傳下一步 |
| `script_plan` 草稿 → 確認 → 正式劇本 | `storyboard_draft.json` → interrupt → `storyboard.json` |
| 角色三視圖 + 衍生（本體／衍生） | `characters.json` 每個角色有 `base` 和 `states[]`，每個狀態一張參考圖 |
| `@[角色名]` 引用 | 分鏡只寫角色 ID，render 時自動帶參考圖 |
| 參考圖順序：資產圖 → 上一張分鏡 | `render_shot` 自動帶入角色圖和上一鏡，換場時斷開 |
| `review-images` 唯讀 subagent | 同名 subagent，只給 inspect 工具 |
| 結構化錯誤 `problem.code` / `problem.action` | 工具失敗時回傳「原因 + 建議下一步」，讓 agent 自己修 |
| 批次費用確認 | 生成前用 CopilotKit 渲染「預估 N 張圖、約 $X」確認卡 |
| 角色聲音兩步確認 | 可省略，6 天內用固定 voice map 就好 |
| `AgentQuestionnaire`、`TodoProgress` | CopilotKit 的 HITL action 和 todos 渲染 |

### 9.3 不要學的（6 天內做不完）

多宮格、尾幀、參考生影片模式、全域資產庫、版本歷史 SQLite、剪映匯出、多供應商目錄、生成佇列持久化、遠端 MCP、沙箱。

## 10. 值得細讀的檔案

| 檔案 | 為什麼 |
| --- | --- |
| `docs/adr/0134-agent-capability-boundary-and-four-layer-harness.md` | 為什麼撤掉 subagent、四層分工 |
| `agent_runtime_profile/.claude/skills/video-workflow/SKILL.md` | agent 主迴圈的完整食譜 |
| `agent_runtime_profile/CLAUDE.drama.md` | 很薄的 system prompt 範本 |
| `agent_runtime_profile/.claude/skills/generate-assets/SKILL.md` | 角色三視圖、衍生、審圖檢查點 |
| `agent_runtime_profile/.claude/skills/generate-storyboard/SKILL.md` | 參考圖裝配順序、一致性 |
| `agent_runtime_profile/.claude/skills/generate-assets/references/image-review.md` | 審圖 rubric，可改寫成我們 critic 的 prompt |
| `agent_runtime_profile/.claude/agents/review-images.md` | 唯讀 subagent 的定義 |
| `lib/workflow/workflow_state.py`、`workflow_plan.py` | 狀態機實作 |
| `server/agent_runtime/options_assembler.py` | Claude Agent SDK 的設定組裝（hooks、allowed_tools、in-process MCP） |
| `frontend/src/components/copilot/`、`workflow/` | 側邊 copilot 和步驟面板 |
| `website/docs/guide/comfyui.md` | ComfyUI workflow 節點綁定的做法 |
