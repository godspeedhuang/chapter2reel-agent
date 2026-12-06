# Storyboard and music: a short-drama editor inside the pipeline

Owner: Erich. Code: `lib/adapt/brief.ts` (guidance and direction), `storyboardPrompt` and `editorReviewPrompt` in `lib/tools/prompts.ts`, `writeStoryboard` and `setDirection` in `lib/tools/index.ts`, `lib/adapt/checks.ts` (measurements), `lib/presets/` (genre references), `lib/media/bgm.ts` and `bgm/` (music), `scripts/compare-storyboard.ts` and `scripts/two-cuts.ts` (evaluation).

## What changed, and what did not

The pipeline is the same: load chapter, characters (gate), sheets, storyboard (gate), cost (gate), render, voice, compose. The storyboard step still takes the chapter and the approved cast and returns shots. Only how it writes them changed:

1. **The writer drafts with a short-drama editor's knowledge** (`SHORT_DRAMA_GUIDE`) and the editor's **direction** (three dials). It returns the episode plan for the chapter, the beats of episode 1, an adaptation log for the author, and the shots (now with an explicit shot size).
2. **A short-drama editor agent reviews the draft**, with the code measurements as facts, and writes at most 5 notes from the viewer's side ("I would swipe here because...").
3. **The writer revises once** if the editor asks for it. No loop, no forced rewrite.

The human editor sees the notes, the hints and the adaptation log at the existing storyboard gate. No new human step. Cost: two or three text calls instead of one, a few cents.

Guidance, not rules: the model decides how to apply it. The only firm limits are about 60 seconds, only approved characters, and invented material marked.

## Business framing

The novel platform incubates IP cheaply and shows which stories readers follow (Project 1 picks them). The short drama is a second revenue stream on the same IP, sold on attention: free, ad-supported vertical platforms (Hongguo is the reference) judge an episode by how many viewers stay past 3 seconds, finish it, and tap the next episode (often through an ad). Each format grows the other; a drama that sends viewers back to the novel is a bonus, not the purpose. The author licenses the work and checks canon at the characters gate.

## The guidance (what the editor knows)

- Attention: open in motion, the lead's want by about 10 s, something new keeps arriving, payoff before the end, cut on the peak.
- The screen: upright phone, often muted. Faces and close-ups, subtitles and picture carry the story, novel-only material (system windows, stats, technique names) as on-screen overlay.
- Translation: inner monologue becomes a face or a line, side plots go, a line or two of narration keeps the author's voice, the core moment is findable in the chapter.
- Taste: the story's own appeal matters more than any formula; formula with nothing of the book in it is what viewers swipe past.
- One chapter is not one episode: the writer plans episodes by how much happens.

## Direction (three dials, set with `set_direction`)

| Dial | Options | Effect |
|---|---|---|
| audience | thrill (short-drama viewers who come for payoff), emotion, fans (readers of the novel) | what the payoff is and how much of the author's narration stays (hint: at most 30%, 40%, 50%) |
| pace | fast, medium | how often something new arrives |
| latitude | faithful, balanced, bold | how far the writer may restructure or invent |

Each dial becomes a few sentences of direction in the prompt. For "thrill", a chapter whose appeal is cleverness or warmth keeps that appeal and stages it as the payoff instead of gaining a fight it does not have.

## Measurements (hints)

Runtime, hook first, cliffhanger last, intensity range, shot-size variety, cast size, beats sourced, dialogue from the chapter, narration share against the audience's target, shots in beats, and the genre reference check. They go to the editor agent as facts and to the human editor as hints. None of them forces a rewrite.

## Genre references

`lib/presets` holds five genre references (system, cultivation, apocalypse, mystery, romance): hook types, a typical beat shape, shot grammar, a music pack. The writer gets the matching one as reference material; it also picks the music pack.

## Music

Music follows beats: each beat names a music role, consecutive shots with the same role share a segment, the cliffhanger stinger comes after a short silence, music ducks under speech. Tracks come from `bgm/library.json` (built offline, see `bgm/README.md`; `scripts/bgm-generate.ts` fills it with Lyria). An empty library means voice only.

## Evaluation

- `scripts/compare-storyboard.ts`: the original prompt (kept verbatim) vs the guided writer plus editor agent on the same chapter, scored by the same blind LLM judge, plus measurements. Writes `data/eval/storyboard-compare.md`.
- `scripts/two-cuts.ts`: the same chapter written for readers of the novel and for short-drama viewers, side by side. Writes `data/eval/two-cuts.md`.
- Failure modes to show: a chapter with no conflict (the hook has to be found, not forced), dialogue-heavy chapters that overrun 70 s, the editor agent asking for changes that drift from the book.
