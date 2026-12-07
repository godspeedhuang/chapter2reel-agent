# Chapter2Reel Agent (Project 2 MVP)

An LLM agent that turns a web-novel chapter into a vertical (9:16) anime motion comic: character cards, reference sheets, a storyboard, panel images, narration and dialogue voices, and a final MP4 with subtitles. The user stays in the loop at three approval gates.

15.071 The AI Edge, Project 2. Demo chapter: *Forge of Destiny*, "Prologue-Smelting" by Yrsillar (Royal Road), taken from the Project 1 dataset for a classroom demo. The text belongs to its author.

## Quick start

```bash
pnpm start:local   # checks tools and Google login, writes .env.local, installs, runs http://localhost:3000
```

By hand: `pnpm install`, `cp .env.example .env.local`, `gcloud auth application-default login`, `pnpm dev`.

In the assistant, click **Adapt the demo chapter**. The demo chapter file is not in git; set `SAMPLES_GCS_URI` to fetch it from GCS, or see `samples/README.md` to recreate it.

- Everything runs on Vertex AI through ADC (`gcloud auth application-default login`, project `GOOGLE_CLOUD_PROJECT`); no API keys. Text in `GOOGLE_CLOUD_LOCATION=global`, images and voice in `MEDIA_LOCATION=global`. Needs a GCP account with paid billing (the Free Trial gets 403). Read `AGENTS.md` for the cost rules first.
- `MEDIA_BACKEND=vertex`: real images and voice. `MEDIA_BACKEND=mock`: placeholder images, silent voice and a fake critic, so only the text calls cost money.
- One `TEXT_MODEL` (default `gemini-3.5-flash-lite`; images `gemini-3.1-flash-lite-image`) for the agent and the tools; `AGENT_MODEL` optionally overrides the agent's.
- `pnpm smoke` runs the whole pipeline without the agent (gates auto-approved). Good for checking keys and ffmpeg.
- ffmpeg: uses `ffmpeg` on PATH (`brew install ffmpeg`), else the bundled `ffmpeg-static`.

## Collaborating

Quick start for a teammate, once the owner has added your Google email to `developers` in `infra/terraform.tfvars` and applied it. (Only want to try the deployed app? See [Viewer access](infra/README.md#viewer-access-browser-only): the owner adds you to the team Google Group and to the OAuth test users (you need both while the sign-in screen is in Testing), then you open the URL and sign in. All viewers share one project state, so do not run it at the same time as someone else.) You need Node 22+ and pnpm (`npm i -g pnpm`); the script tells you if gcloud or ffmpeg is missing.

```bash
git clone https://github.com/godspeedhuang/chapter2reel-agent.git
cd chapter2reel-agent
pnpm start:local
```

The first run opens a browser for the Google login, then serves http://localhost:3000. The steps below explain each part.

**1. Get access.** Send the owner the Google account email you will sign in with. The owner adds it to the `developers` list in `infra/terraform.tfvars` and runs `terraform -chdir=infra apply`, which grants Vertex AI User and Service Usage Consumer on the project and read access to the samples bucket. Nothing else is shared: no keys, no service-account files.

**2. Install the tools.** Node 22 or newer, pnpm (`corepack enable pnpm`), the gcloud CLI, and optionally ffmpeg (`brew install ffmpeg`; a bundled copy is used otherwise).

**3. Start.** `pnpm start:local`. The first run opens a browser to sign in to Google, writes `.env.local` from `.env.example`, installs dependencies and starts the app. The demo chapter downloads from GCS the first time you click **Adapt the demo chapter**. Run the same command again any time; it skips what is already done.

**4. Work on a branch.** Create a feature branch from `main`, make small commits split by function ("Area: one-line description", in English), run `pnpm typecheck`, push the branch and open a PR. Read `AGENTS.md` (conventions, cost rules) and `DESIGN.md` (UI rules) first. Never commit `.env.local`, keys or `data/`.

**5. Mind the cost.** Every real run bills the owner's GCP project. The budget is shared, and a kill switch detaches billing at $150, which stops the app for everyone. Use `MEDIA_BACKEND=mock` in `.env.local` for UI and flow work (free placeholder images and voice; only the cheap text calls are billed). For real runs, read the cost card before approving and watch the cost meter under the chat input.

**Coding agents.** Claude Code and Codex both read `AGENTS.md` (`CLAUDE.md` points to it), so an agent in your checkout follows the same rules.

## System architecture

```
Browser (Next.js page)
  ├─ Workspace: Novel → Characters → Storyboard → Render → Preview   (polls /api/project)
  └─ CopilotKit sidebar  ── approval cards (useHumanInTheLoop: request_approval)
          │  AG-UI over SSE
          ▼
Next.js server  /api/copilotkit
  └─ CopilotRuntime + BuiltInAgent (Gemini), maxSteps 25
        └─ server tools (lib/agent) → lib/tools
              ├─ get_workflow_plan  ← state machine (lib/workflow/plan.ts)
              ├─ load_chapter, extract_characters, update_character
              ├─ write_storyboard, update_shot
              ├─ estimate_cost              (every paid step below needs the cost gate)
              ├─ generate_character_sheets  ─┐ image → vision critic → retry ≤2
              ├─ render_shots, regenerate_shot ┘ (lib/tools generateReviewed)
              ├─ synthesize_voices  (narrator + one fixed voice per character)
              └─ compose_video      (ffmpeg, fixed arguments)
                    │
                    ▼
        providers (lib/providers): vertex | mock media (text always Vertex)      data/projects/current/*.json + media
```

### The agentic workflow

1. **State machine decides, the LLM executes.** `get_workflow_plan` reads the project files and returns the single `next_action`. The agent's loop is: plan → do next_action → tell the user → plan again. Order, preconditions and "what is done" live in code, so the agent cannot skip a step or spend before approval. (Design borrowed from ArcReel's `get_workflow_plan`, ADR 0134.)
2. **Human-in-the-loop gates.** Characters (cards only), storyboard and cost each need an explicit Approve in the chat. Nothing paid runs before the cost gate: the estimate covers character sheets, shot images (with a worst case for critic retries) and voices. The card writes the decision to the server; the agent only learns it from the tool result and the next plan.
3. **Critic loop for consistency.** Every character sheet and panel is scored by a vision model against the reference sheets. Under 70, it is redrawn with the critic's issues added to the prompt, up to 2 retries; the best attempt is kept and low scores are flagged in the UI.
4. **Asset-first consistency.** Characters get three-view reference sheets first. Each panel is generated with the sheets of the characters on screen, plus the previous panel unless the shot starts a new scene. Outfit changes are separate `states` drawn from the base sheet.
5. **Fixed tools, no shell.** ffmpeg runs with arguments built from the storyboard. The agent never writes commands, so no sandbox is needed.

### Data

`data/projects/current/` holds `project.json` (chapter, characters, shots, gates, cost, log), `characters/`, `shots/`, `audio/`, `output/final-*.mp4` and `output/subtitles.srt`. Editing a character or a shot clears only what depends on it.

## Cloud infrastructure

The deployed app runs on GCP: Cloud Run behind IAP (Google sign-in for the viewer Google Group), Vertex AI through ADC (no API keys), GCS buckets for data and the demo chapter, and a $200 budget with a kill switch that detaches billing at $150. All of it is managed by Terraform in `infra/`.

![Cloud architecture](infra/architecture.svg)

Details, setup and access: [infra/README.md](infra/README.md) ([Architecture](infra/README.md#architecture), [Developer access](infra/README.md#developer-access-run-it-locally), [Viewer access](infra/README.md#viewer-access-browser-only)).

## Code map

| Path | What |
| --- | --- |
| `lib/workflow/plan.ts` | State machine |
| `lib/tools/index.ts` | Tool implementations (also used by `scripts/smoke.ts`) |
| `lib/tools/prompts.ts` | Prompts and critic rubrics |
| `lib/agent/index.ts` | CopilotKit `BuiltInAgent`, tool wrappers, system prompt |
| `lib/providers/` | `gemini.ts` (Vertex), `mock.ts` |
| `lib/media/compose.ts` | ffmpeg: Ken Burns, audio, subtitles |
| `lib/adapt/brief.ts`, `lib/adapt/checks.ts` | Storyboard: short-drama guidance, direction dials, measurements (see `docs/storyboard.md`) |
| `lib/presets/` | Genre references for the storyboard writer and the music pack |
| `lib/media/bgm.ts`, `lib/media/music-sources.ts`, `bgm/` | Background music: beat-driven planning and mixing; sources (local library, Jamendo) |
| `scripts/compare-storyboard.ts`, `scripts/two-cuts.ts` | Storyboard evaluation (text calls only); results in `docs/eval/` |
| `components/` | Workspace UI, approval card |

## Responsible AI notes

- Source text belongs to its author; the demo is for coursework. A real product needs adaptation rights (as Fanqie's licensing flow does).
- Every spend is shown and approved before it happens; the estimate is list-price based.
- Output is AI-generated and should be labeled as such when published.
