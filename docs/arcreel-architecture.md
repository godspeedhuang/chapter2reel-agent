# ArcReel architecture breakdown

> Researched 2026-12-02. Sources: the ArcReel source code (GitHub `ArcReel/ArcReel` main, commit `61960f9`, 2026-12-02) and the docs-site sources in the repo under `website/docs/` (the content of docs.arc-reel.com).
> Context7 was not used: the cloud environment could not reach context7.com, so we read the source code and ADRs directly, which is more accurate than the docs anyway.
> License: AGPL-3.0. We can read it and learn from the architecture, but must not copy its code into our repo.
> Note added later: section 9 was written when we planned to use deepagents. The MVP uses a CopilotKit `BuiltInAgent` in Next.js instead (see `README.md`); the design ideas carried over unchanged.

## TL;DR

1. **ArcReel has dropped the "orchestrator plus 5 subagents" architecture.** The blog and the old README describe 5 orchestration subagents (character analysis, narration splitting, script normalization, episode script writing, asset generation). [ADR 0134](https://github.com/ArcReel/ArcReel/blob/main/docs/adr/0134-agent-capability-boundary-and-four-layer-harness.md) removed all of them, because these subagents were "only thin shells around server-side tools, adding latency and context loss".
2. **The current architecture is one main agent, plus 67 MCP tools, plus a workflow state machine written in code (`get_workflow_plan`), plus Skills, plus 2 read-only subagents that review images and footage.**
3. **Flow control is not left to the LLM.** Python code computes "what to do next" (`next_action`) from the project files. The agent's main loop is: ask for the plan → call the tool `next_action` names → show the user a summary → the user confirms → ask for the plan again.
4. **Subagents are used in only two cases:** isolating large numbers of images (image and footage review) and reading long source text. They do not wrap workflow steps.
5. **What this means for us:** the earlier report's suggestion of "an orchestrator plus 4 subagents (characters, script, art, voice)" should change. Use a main agent with tools, plus a `get_workflow_plan` state-machine tool, and keep only the `novel-reader` and `review-images` subagents. This architecture is easier to demo and easier to explain in the report.

---

## 1. System layers

```
Creator ──► React workspace ──► FastAPI (REST + SSE) ──► embedded agent runtime (Claude Agent SDK)
External agent ──► remote MCP (/mcp) ───────────────┐        │
                                                    ▼        ▼
                                  Agent tool declarations (server/agent_toolset, single source)
                                                    │
                                                    ▼
                               Application services ──► core library lib/ (projects, artifacts, billing)
                                        │                 │
                                        ▼                 ▼
                              Generation queue ──► provider call channels (text / image / video / audio)
                                        │
                                        ▼
                         SQLite / PostgreSQL + project folder (project.json, scripts/, media files)
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| `frontend/` | React 19 SPA | Workspace, side Agent Copilot, workflow panel, canvas |
| `server/` | FastAPI, Claude Agent SDK | HTTP / SSE, embedded agent, remote MCP, use-case orchestration |
| `lib/` | Python, SQLAlchemy async, Alembic | Domain rules: projects, artifact versions, generation queue, billing, provider abstraction, FFmpeg final cut, Jianying (CapCut) drafts |
| `agent_runtime_profile/` | `CLAUDE.*.md`, `.claude/skills/`, `.claude/agents/` | The agent's "persona" and methods, maintained separately from the code |

Dependencies point one way: `server/` depends on `lib/`, never the reverse, enforced with import-linter.

## 2. The agent's four-layer harness (the core design)

This is the part of ArcReel most worth learning from; it comes from ADR 0134.

| Layer | Where | Responsible for |
| --- | --- | --- |
| **L1 Toolset (MCP)** | `server/agent_toolset/` | Capability boundaries, strongly typed parameters, transaction locks and version checks, **structured errors that explain themselves** (`problem.code` plus `problem.action`). No workflow teaching here. |
| **L2 Production plan (state machine)** | `lib/workflow/` → tool `get_workflow_plan` | Authoritative project state, whether each operation is allowed (`status.operations`), a structured `next_action` and `next_alternatives`. |
| **L3 Skills** | `agent_runtime_profile/.claude/skills/` | Creative methods, cross-tool recipes, image-review rubrics. Progressive disclosure: references are read only when needed. |
| **L4 Host shell** | `CLAUDE.drama.md` and similar | A very thin system prompt: mode identity, path rules, sandbox rules, when to dispatch a subagent. |

### 2.1 Tools (67)

Tools are grouped by domain. The embedded agent and external MCP clients share one declaration ([ADR 0087](https://github.com/ArcReel/ArcReel/blob/main/docs/adr/0087-agent-toolset-single-declaration.md)). The main groups:

- **Plan:** `get_workflow_plan`, `get_project_cost`, `get_model_capabilities`
- **Source and episodes:** `upload_source`, `plan_episodes`, `reset_episode_planning`, `manage_episode`
- **Script:** `generate_script_plan` → `patch_script_plan` → `confirm_script_review` → `generate_episode_script` → `patch_episode_script`
- **Assets:** `generate_assets`, `get_asset_sheet_status`, `edit_images`, `list_character_derivatives`, `apply_global_assets`
- **Storyboard:** `generate_storyboards`, `generate_grid`, `split_grids`, `manage_end_frame`, `get_prompt_preview`
- **Video and audio:** `generate_videos`, `generate_narration_audio`, `generate_character_voice_sample`, `confirm_character_voice_sample`
- **Review (read-only):** `inspect_images`, `inspect_video_units`
- **Editing and output:** `manage_timeline`, `edit_timeline`, `render_final_cut`, `export_jianying_draft`
- **Versions:** `list_resource_versions`, `restore_resource_version` (all 9 resource types can be rolled back)

Four hard rules for merging tools: never merge long and short tasks; never merge cross-project and in-project tools; never merge read-only review tools with write tools; never merge tools with different migration strategies.

### 2.2 The workflow state machine (`get_workflow_plan`)

The `next_action` types defined in `lib/workflow/workflow_state.py` are the whole pipeline:

```
collect_project_input      confirm the mode, upload the source text
 → plan_episodes            the server splits episodes in batches (the agent never reads the whole novel into its main context)
 → prepare_script_plan      produce a structured script draft and new_assets (new characters / scenes / props)
 → confirm_script_plan      ★ the user confirms the script and the new assets
 → generate_script / author_prompts   fill in each shot's visual prompt
 → generate_asset_sheets    character three-view sheets, scene and prop images → ★ image review → ★ user confirms
 → generate_storyboards     storyboard images (or generate_grid multi-panel) → ★ image review → ★ user confirms
 → generate_videos          ★ submitted only after a batch admission check and a cost confirmation
 → create_edit_timeline     add TTS narration, build the timeline, render or export a Jianying draft
(exception branches: repair_video_units, wait_for_task, reset_episode_planning)
```

The agent's main loop is written in `video-workflow/SKILL.md`:

> Check the plan → call the tool for `next_action` (or an operation the user names that `status.operations` allows) → show the summary and review findings → after the user confirms, check the plan again.

The point: **the workflow order, the admission conditions and what counts as done are all in Python.** The LLM only executes and communicates, so it cannot skip steps or spend money at the wrong time.

### 2.3 Subagents: only two read-only ones remain

- `review-images`: may only use `inspect_images`, `Read`, `Glob`, `Grep`, enforced in code by a runtime `AgentAccessPolicy` hook. It reads the image-review rubric (`generate-assets/references/image-review.md`) and returns a plain-text report.
- `review-footage`: reviews video, also read-only.
- Two purposes: (1) keep dozens of base64 images in a child context so they don't flood the main agent; (2) make it physically impossible for a review to trigger paid generation by mistake.
- Review batches: same type, at most 20 images per batch, **dispatched in parallel**.
- Separately, when the main agent needs to read long source text closely or consolidate across episodes, it dispatches a general-purpose subagent with only file paths and the deliverable, and gets back only a compact summary.

## 3. Data model

### 3.1 Project folder

```
projects/{name}/
  project.json                      project settings, character / scene / prop registry, episode list
  source/                           source text
  drafts/episode_{N}/script_plan_*.json   script drafts (before confirmation)
  scripts/episode_{N}.json          final scripts (after confirmation)
  characters/ scenes/ props/ products/    asset images (including derivatives)
  storyboards/ grids/               storyboard images, multi-panel composite images
  videos/ reference_videos/ audio/ output/
  versions/history.sqlite3          version history of every artifact
```

### 3.2 Two locked modes

Chosen when the project is created and fixed afterwards:

- `content_mode`: `narration` (narrated commentary), `drama` (dramatized), `ad` (advertising)
- `generation_mode`: `storyboard` (storyboard image to video: generate the image first, then use it as the first frame of the video), `reference_video` (reference to video: generate video directly with the asset images as references)

The script's main structure follows the mode: narration uses `segments[]`, drama uses `scenes[]`, reference video uses `video_units[]`.

### 3.3 Asset reference syntax

Scripts and prompts reference registered assets with `@[character name]`, and derived forms with `@[character name/derivative name]` (for example `@[Zhang San/battle-damaged]`). Appearance details are not written into each shot; they all come from the asset images.

### 3.4 Artifact versions and staleness

Each artifact records which inputs it was generated from. When an input changes, the artifact is marked `stale`, but by default it is kept and not regenerated automatically; it is redone only when the user asks. This keeps the impact of "I changed one character" clear.

## 4. How character consistency works

1. **Three-view asset sheets:** characters always get a landscape 16:9 three-view sheet on a pure white background (front, 90-degree side, back), consistent across the three panels. Scenes are a single panorama; props a single image on a light gray background.
2. **Narrative descriptions:** asset descriptions are coherent paragraphs, not keyword piles. The server assembles the final prompt (layout, anti-distortion, negative prompts) in one place, and `get_prompt_preview` shows the exact prompt before generation.
3. **Character derivatives (base / derivative):** for example "Zhang San" and "Zhang San/battle-damaged". A derivative's description only states what changes relative to the base; derivatives are generated only after the base image succeeds, starting from the base. This is the same idea as FilmWorld's "state IDs".
4. **Automatic reference-image order:** product references → character, scene and prop asset images → **the previous storyboard image**. `@[name]` in the prompt is replaced with "image N". Setting `segment_break=true` drops the previous storyboard as a reference (for example at a scene change).
5. **Check the reference-image limit first:** before generating, `get_model_capabilities` returns the image model's `max_reference_images`; if exceeded, use fewer assets on screen, drop the previous storyboard, or switch models.
6. **Multi-panel mode** (`grid_storyboard`): generate one composite image with several panels and then split it, so characters within one image are naturally consistent. Done in two stages: the user reviews the composite first, and `split_grids` runs only after approval.
7. **Editing and regenerating are separate:** small fixes (hair color, malformed hands, clutter) use `edit_images`; changing the composition means editing the description or `image_prompt` first and then regenerating.
8. **Cross-project asset library:** characters can be saved to a local global asset library and reused in the next project.

## 5. Voice

- Narration: the project sets the TTS provider, `narration_voice` and `narration_speed`; `generate_narration_audio` synthesizes line by line and writes the result back to the script's `generated_assets.narration_audio`. Voice does not block video generation; the two run in parallel.
- Character voices: **strictly two steps.** Step one, `generate_character_voice_sample`, produces candidates (paid, not written to the project). After the user listens in the web UI, step two, `confirm_character_voice_sample`, saves the chosen one as the character's reference audio. With `character_voice_binding="reference_audio"`, video generation uses the character's voice.
- Listening is deliberately left to the web UI, not the agent (the agent cannot hear).

## 6. Human-in-the-loop and spending control

The product principles (`PRODUCT.md`) state: "review before automation" and "cost before execution".

| Checkpoint | How |
| --- | --- |
| Episode split | Each batch shows every episode's title, hook, and first and last lines of source text |
| Script draft + new assets | Must be explicitly confirmed before `confirm_script_review` |
| Asset images, storyboard images | `review-images` reviews first, the findings go to the user, who ticks everything to redo at once with `AskUserQuestion` (multiSelect) |
| Video generation | Batch admission check, with results split into allowed, needs confirmation and blocked; for "needs confirmation", each unit's duration tier and cost is shown |
| Character voices | Two-step confirmation |
| Destructive operations | `dry_run` previews the impact first; deletions only go to a recycle bin |

The user can grant "fully autonomous" mode and skip per-batch review.

## 7. Generation queue, providers, billing

- **Generation queue** (`lib/generation/`): tasks persist to the database; image, video and audio concurrency is limited per provider, with at most 16 text tasks at once. One failed shot does not affect the rest of the batch; each ID reports `succeeded` / `failed` / `blocked` / `skipped` separately.
- **Resume after disconnects:** video tasks record the provider's task ID, and after a restart the server resumes polling, avoiding double charges.
- **Provider abstraction:** capabilities, configuration and call channels are separate layers. Built in: Gemini (Nano Banana), Seedream, GPT Image, Veo, Seedance, Kling, Sora, Vidu, Grok and others, plus custom endpoints.
- **ComfyUI:** connected through a `comfyui` protocol. After importing a workflow JSON in "Export (API)" format, ArcReel infers which node takes the prompt, which takes reference images and which outputs the result, and asks the user to confirm the bindings. This matches the earlier report's advice: ComfyUI is a fixed-template backend; the agent does not assemble nodes on the fly.
- **Billing:** every call is charged against the model catalog's price list, and the frontend shows estimated and actual spend.

## 8. Frontend (maps directly onto CopilotKit)

The parts of `frontend/src/components/` most relevant to us:

| Folder | Contents | Our equivalent |
| --- | --- | --- |
| `copilot/` | `AgentCopilot`, `AgentComposer`, `AgentQuestionnaire` (the agent asks multiple-choice questions), `TodoProgress` (the agent's to-do list), `ContextUsageIndicator`, `SlashCommandMenu` | CopilotKit sidebar, HITL rendering with `useCopilotAction` |
| `workflow/` | `WorkflowPanel`, `StepListRow`, `StepActButton`, `BatchAdmissionSummary` (batch cost confirmation), `ProblemList`, `StaleArtifacts` | The step list of the staged workspace |
| `canvas/` | Episode pages, storyboard (`grid`), timeline (`timeline`), `lorebook` (setting bible), source review | Character cards, storyboard timeline, preview |

Frontend and backend use two SSE streams: one streams the agent conversation, the other pushes "the project changed, reload it". All state is decided on the server; the frontend never infers it from whether a file exists.

---

## 9. Suggested architecture for us (deepagents + Next.js + CopilotKit)

### 9.1 Correcting the earlier report

The earlier report proposed "orchestrator + 4 subagents (characters, script, art, voice)". After reading ArcReel's ADRs, we suggest this instead:

```
Main agent (deepagents create_deep_agent)
 ├─ tool: get_workflow_plan()            ← state machine in Python, returns next_action
 ├─ tools: extract_characters / write_storyboard / generate_character_sheet /
 │         render_shot / synthesize_voice / compose_video ... (each returns structured results and errors)
 ├─ subagent: novel-reader      reads only the long source text, returns character and scene summaries (context isolation)
 └─ subagent: review-images     read-only, compares storyboard images with character references using a vision model, returns a scored report
```

Reasons:

- **Easy to demo and easy to write up:** "the state machine decides the next step, the LLM executes and talks to people" is easy to explain and easy to draw.
- **No skipped steps, no stray spending:** admission conditions live in code.
- **Subagents have a real reason to exist:** one for context isolation, one for permission isolation, not to make the division of labor look neat.
- deepagents already has `write_todos`, a virtual file system and `interrupt_on`, which map directly onto ArcReel's TodoWrite, project files and checkpoints.

### 9.2 Designs we can borrow directly

| ArcReel approach | Our simplified version |
| --- | --- |
| `get_workflow_plan` returns `next_action` | One function that looks at which files exist under `state/` and which are confirmed, and returns the next step |
| `script_plan` draft → confirm → final script | `storyboard_draft.json` → interrupt → `storyboard.json` |
| Three-view character sheets + derivatives (base / derivative) | `characters.json`: each character has a `base` and `states[]`, one reference image per state |
| `@[character name]` references | The storyboard stores only character IDs; rendering attaches their reference images automatically |
| Reference order: asset images → previous storyboard image | `render_shot` attaches the character images and the previous shot automatically, and drops it at scene changes |
| Read-only `review-images` subagent | A subagent of the same name with inspect tools only |
| Structured errors `problem.code` / `problem.action` | Failed tools return "reason + suggested next step" so the agent can fix things itself |
| Batch cost confirmation | Before generating, CopilotKit renders an "about N images, about $X" confirmation card |
| Two-step character voice confirmation | Can be skipped; a fixed voice map is enough within 6 days |
| `AgentQuestionnaire`, `TodoProgress` | CopilotKit HITL actions and todo rendering |

### 9.3 What not to copy (won't fit in 6 days)

Multi-panel grids, end frames, reference-to-video mode, the global asset library, SQLite version history, Jianying export, the multi-provider catalog, a persistent generation queue, remote MCP, sandboxing.

## 10. Files worth reading closely

| File | Why |
| --- | --- |
| `docs/adr/0134-agent-capability-boundary-and-four-layer-harness.md` | Why the subagents were removed, and the four-layer split |
| `agent_runtime_profile/.claude/skills/video-workflow/SKILL.md` | The full recipe for the agent's main loop |
| `agent_runtime_profile/CLAUDE.drama.md` | A template for a very thin system prompt |
| `agent_runtime_profile/.claude/skills/generate-assets/SKILL.md` | Three-view character sheets, derivatives, review checkpoints |
| `agent_runtime_profile/.claude/skills/generate-storyboard/SKILL.md` | Reference-image order and consistency |
| `agent_runtime_profile/.claude/skills/generate-assets/references/image-review.md` | The image-review rubric; can be adapted into our critic prompt |
| `agent_runtime_profile/.claude/agents/review-images.md` | Definition of the read-only subagent |
| `lib/workflow/workflow_state.py`, `workflow_plan.py` | State machine implementation |
| `server/agent_runtime/options_assembler.py` | How the Claude Agent SDK options are assembled (hooks, allowed_tools, in-process MCP) |
| `frontend/src/components/copilot/`, `workflow/` | Side copilot and step panel |
| `website/docs/guide/comfyui.md` | How ComfyUI workflow nodes are bound |
