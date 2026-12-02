# Plan and status

Deadline: Dec 8 (Demo Day Dec 9). Scope: 1 chapter → 6–10 shots → 60–90 s vertical motion comic.

## Done (Dec 2)
- [x] Next.js 16 + CopilotKit 1.90 BuiltInAgent skeleton, catch-all runtime route
- [x] State machine `get_workflow_plan` and 12 server tools
- [x] Approval cards (characters, storyboard, cost) via `useHumanInTheLoop`
- [x] Critic loop (score < 70 → redraw with issues, ≤ 2 retries)
- [x] Mock provider; full pipeline verified with `pnpm smoke` (1080x1920 MP4, burned-in subtitles)
- [x] Gemini provider for AI Studio and Vertex (not yet run against the real API)
- [x] Workspace UI: stage rail, character cards, storyboard grid, preview player

## Next
- [ ] Dec 3: add GOOGLE_API_KEY, run the agent end to end; tune prompts on the demo chapter
- [ ] Dec 4: real images + critic + TTS; check character consistency across shots
- [ ] Dec 5: UI polish (edit buttons on cards, regenerate per shot), error states
- [ ] Dec 6: Dockerfile with ffmpeg → Cloud Run; outputs to GCS; switch to Vertex for credits; budget alert
- [ ] Dec 7: 2-minute video, slides (architecture + agentic workflow), README final
- [ ] Optional: Veo for 1–2 hero shots; Project 1 breakout score as a "pick the book" tool

## Known gaps
- Single active project; no auth.
- Model names are env-configurable because Google preview names change (TEXT_MODEL, IMAGE_MODEL, TTS_MODEL, AGENT_MODEL).
- Long tool calls (render_shots) run inside one request; fine locally, Cloud Run timeout must be raised.
