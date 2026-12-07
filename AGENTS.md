# AGENTS.md: chapter2reel-agent

Project 2 of 15.071 The AI Edge (MIT, Fall 2026): an agent that turns a web-novel chapter into a vertical motion-comic reel, with a human approving characters, storyboard and cost. Team: Yinqi (Erich) Yu, Hongyu Yue, Syuan-Bo Huang. **Due 2026-12-08**, Demo Day 2026-12-09. It continues Project 1 (Royal Road Breakout) for the same stakeholder.

## Read when needed

| File | Read it when |
|---|---|
| `README.md` | Setup, architecture, code map |
| `PLAN.md` | Checking status or picking the next task |
| `docs/course-brief.md` | Deciding scope, evaluation or deliverables (deck, video, README) |
| `docs/project1-context.md` | Writing the story, the deck, or anything that cites Project 1 results |
| `docs/arcreel-architecture.md` | Changing the workflow design (it borrows from ArcReel) |
| `docs/storyboard.md` | Changing the storyboard step, genre presets, checks or background music |
| `DESIGN.md` | Building or restyling any UI (colors, chat components, status display) |
| `samples/README.md` | Recreating the gitignored demo chapter |
| `infra/README.md`, `infra/AGENTS.md` | Deploying or touching GCP resources; architecture diagram and its sync rules |

## Commands

- `pnpm start:local` (first-run setup, then the dev server), `pnpm dev` (http://localhost:3000), `pnpm typecheck`
- `pnpm smoke` (whole pipeline without the agent; paid unless `MEDIA_BACKEND=mock`), `pnpm probe` (cheapest real check: one JSON call and one sheet, about $0.04 to $0.13)
- `terraform -chdir=infra validate` / `plan`; never `apply` without the owner

## Conventions (same as Project 1)

- Everything in the repo (code, comments, docs, commit messages) is in English.
- Documents do not use em dashes; use parentheses, commas, colons or separate sentences. Decks and outward-facing text do not use "·" as a separator.
- Commits are split by function with "Area: one-line description" messages. Public uploads (creating a public repo, pushing) are done by the owner.
- Several agent sessions (Claude Code, Codex) may edit this folder at once: reread a file before editing it.

## Cost rules

- Never change GCP billing. The project `the-ai-edge-final-project` is on a paid billing account (upgraded 2026-12-03, after the kill switch went live); every real call bills it.
- `MEDIA_BACKEND=mock` (placeholder images and voice) for flow and UI work; text still calls Vertex. Env layout: `.env.example`.
- Estimate the cost before any real run. Ask the owner before anything over $5 or any loop without a cap.
- Do not raise `MAX_RETRIES` (2), `maxSteps` (25) or the default shot count.
- Vertex only through ADC (`gcloud auth application-default login`); the org disallows API keys.
- Nothing left idle in the cloud. Infra lives in Terraform (`infra/`). Keep the budget alert.
- No Veo, Pro or preview image models without the owner's approval.
- Stop on any billing or quota error; do not retry around it.

## Known limits

- Everything (agent, JSON tools, critic, images, TTS) runs on Vertex through ADC. A Free Trial billing account gets 403 "requires an eligible paid billing account" on every Gemini call, so the app needs paid billing; the budget kill switch in `infra/` detaches it at $150.
- Everything runs from `global` (`GOOGLE_CLOUD_LOCATION` for text, `MEDIA_LOCATION` for images and TTS): Gemini 3.x text and image models are not served in `us-central1`.
- Models are picked for speed (2026-12-03, owner's call: quality matters less): `gemini-3.5-flash-lite` for text and agent, `gemini-3.1-flash-lite-image` for images (about 4 s per image versus 10 s for `gemini-2.5-flash-image`).

## Git

- Never commit `.env.local`, keys or `data/`.
- Agents may commit on main and on feature branches, and may merge their own feature branches into main: small commits split by function, after `pnpm typecheck` passes. Check the staged diff for secrets first. Push only when the owner asks.
