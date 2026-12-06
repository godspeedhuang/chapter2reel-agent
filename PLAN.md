# Plan and status

Deadline: Dec 8 (Demo Day Dec 9). Scope: 1 chapter → 6–10 shots → 60–90 s vertical motion comic.

## Done (Dec 2–3)
- [x] Next.js 16 + CopilotKit 1.90 BuiltInAgent, state machine `get_workflow_plan` and the server tools
- [x] Approval cards (characters, storyboard, cost) in the chat's own style; the agent quotes the computed estimate
- [x] Character sheets are drawn only after the cost gate
- [x] Critic loop (score < 70 → redraw with issues, ≤ 2 retries)
- [x] Vertex AI only, through ADC (no API keys); Flash-Lite text and image models, all in `global`
- [x] Usage meter: actual and estimated cost ring under the chat input, with a usage panel
- [x] Floating assistant popup; select a sheet or shot to edit or redraw it with a note
- [x] `pnpm smoke`, `pnpm probe`, `pnpm start:local` (one-command teammate setup)
- [x] GCP via Terraform (`infra/`): $200 budget with a live kill switch at $150, samples bucket, developer access
- [x] Cloud Run deployed behind IAP (image `83a043b`); viewers = Google Group + OAuth test users

## Next
- [ ] Storyboard adaptation layer (branch `storyboard-presets`, `docs/storyboard.md`): run it on the demo chapter with real text calls, fill `bgm/` for the cultivation preset, compare against the one-call baseline
- [ ] Vertex quota caps (`infra/README.md` step 6)
- [ ] Tune prompts on the demo chapter; check character consistency across shots
- [ ] Fix the green critic score pill in `Workspace.tsx` (see `DESIGN.md`)
- [ ] Evaluation: sample chapters with good outputs and failure modes
- [ ] Dec 7: 2-minute video, slides (architecture + agentic workflow), README final (usage, evaluation)
- [ ] Optional: Veo for 1–2 hero shots; Project 1 breakout score as a "pick the book" tool

## Known gaps
- Single active project: on the deployed app all viewers share one state, so two runs at once overwrite each other.
- Long tool calls (render_shots) run inside one request; Cloud Run's timeout is 15 minutes.
- Model names are env-configurable because Google preview names change (TEXT_MODEL, IMAGE_MODEL, TTS_MODEL, AGENT_MODEL).
