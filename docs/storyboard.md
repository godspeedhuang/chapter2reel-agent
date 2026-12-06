# Storyboard and music: from web-novel storytelling to short-drama storytelling

Owner: Erich. Code: `lib/presets/`, `lib/adapt/checks.ts`, `lib/tools/prompts.ts` (`beatSheetPrompt`, `storyboardPrompt`), `writeStoryboard` in `lib/tools/index.ts`, `lib/media/bgm.ts`, `bgm/`.

## Who uses it

Same stakeholder as Project 1: the platform (Royal Road's content and IP team) buys and runs the tool. The novel's author licenses the work and checks canon.

| Gate | Reviewer | Looks at |
|---|---|---|
| characters | the author | looks and personality faithful to the novel |
| storyboard | the platform editor | genre preset, episode plan, beat curve, failed checks, adaptation log (the author can veto changes that break a character) |
| cost | the platform | the spend |

## Why a separate adaptation step

A web novel builds slowly through prose and inner thoughts; a vertical short drama (about 60 s per episode on platforms like Hongguo) opens on the conflict and ends on a cliffhanger. One chapter is not one episode. The old prompt squeezed a whole chapter into 8 shots in one call. Now `write_storyboard` runs:

1. **Beat sheet (narrative layer):** emotional-moment candidates with quotes, an episode plan (1 to 3 episodes per chapter), and for episode 1 a beat sheet (hook, setup, escalation, payoff, cliffhanger) where every beat cites a verbatim quote or is marked invented, plus an adaptation log for the author.
2. **Shots (visual layer):** shots in beat order, each with `beatId`, controlled `tags` and an optional `overlay` (on-screen text such as a system window).
3. **Code checks**, then one rewrite with the failures as notes if a hard check fails.

Shot durations now follow the word count (2.6 words per second), not the model's guess.

## Adaptation operators

| Operator | What it does |
|---|---|
| find-hook | pick the episode's single core emotional moment |
| front-load | move it (or a flash-forward of it) to the first 3 seconds |
| externalize | inner monologue becomes faces, actions, short lines, overlays |
| compress | cut side plots, merge scenes and minor characters |
| amplify | sharpen the conflict and the payoff |
| cut-at-peak | end on the peak, the rest goes to the next episode |

Every applied operator is logged with what changed, why, and the source text.

## Three layers of control

- **L1 short-drama rules** (all genres, `SHORT_DRAMA_RULES`): 50 to 70 s, hook first at intensity 7+, cliffhanger last near the peak, at most 4 characters, beats sourced, narration at most 40% of spoken words.
- **L2 web-novel translation rules** (`TRANSLATE_RULES`): no read-out monologues, one sentence of world-building at most, one flashback shot at most, drop author notes.
- **L3 genre presets** (`PRESETS`), picked by the editor like a visual style and guessed from Royal Road tags or chapter keywords:

| Preset | Payoff | Genre check |
|---|---|---|
| system (LitRPG, Progression) | numbers jump | a system window as overlay |
| cultivation (Xianxia, Wuxia) | face-slap | a reaction shot at or after the payoff |
| apocalypse (Survival, Kingdom Building) | resources gained | a number on screen |
| mystery (Horror, Mystery) | reveal | a held silence |
| romance | heart-flutter | shot / reverse shot |

## Checks

`runtime`, `hook_first`, `cliffhanger_last`, `cast_size`, `beats_sourced`, `narration_share`, `shots_in_beats` and the genre check are hard (one rewrite). `arc_moves` and `dialogue_from_source` are reported only. Results are stored in `project.adaptation.checks` and shown above the storyboard.

## Music

Music follows beats, not shots: each beat names a music role, consecutive shots with the same role share a segment, the cliffhanger stinger comes after a short silence, and music ducks under speech. Tracks come from `bgm/library.json`, built once offline (see `bgm/README.md`).

## Evaluation plan

- `pnpm tsx --env-file-if-exists=.env.local scripts/compare-storyboard.ts [chapter.json ...]` runs the old one-call prompt (kept verbatim in the script) and the two-step adaptation on the same chapter, scores both with the same blind LLM judge, and writes `data/eval/storyboard-compare.md`. Text calls only, a few cents per chapter.
- Baseline: the old one-call prompt vs the two-step adaptation, same model, one chapter per preset.
- Automatic: pass rate of every check, per preset.
- Blind human rating: which version makes you want the next episode; does the music fit.
- Failure modes to show: a chapter with no conflict (forced hook), mixed genres (wrong preset), dialogue-heavy chapters that overrun 70 s.
