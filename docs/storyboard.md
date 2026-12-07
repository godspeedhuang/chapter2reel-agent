# Storyboard and music: a short-drama editor inside the pipeline

Owner: Erich. Code: `lib/adapt/brief.ts` (guidance and direction), `storyboardPrompt` and `editorReviewPrompt` in `lib/tools/prompts.ts`, `writeStoryboard` and `setDirection` in `lib/tools/index.ts`, `lib/adapt/checks.ts` (measurements), `lib/presets/` (genre references), `lib/media/bgm.ts` and `bgm/` (music), `scripts/compare-storyboard.ts` and `scripts/two-cuts.ts` (evaluation).

## What changed, and what did not

The pipeline is the same: load chapter, characters (gate), sheets, storyboard (gate), cost (gate), render, voice, compose. The storyboard step still takes the chapter and the approved cast and returns shots. Two roles now work inside it, kept separate:

1. **The writer** drafts with a short-drama editor's knowledge (`SHORT_DRAMA_GUIDE`) and the editor's **direction** (three dials). It returns the episode plan for the chapter, the beats of episode 1, an adaptation log for the author, and the shots (now with an explicit shot size).
2. **The story editor** does not rewrite. It turns the draft into a **decision card** for the people who decide: a one-line logline; how it opens, pays off and ends; where viewers might swipe; what changed from the book (the author's check); and 2 or 3 other cuts (each a set of dials plus how this episode would change).

At the existing storyboard gate the reviewer reads the card, not the shot list, and answers with one of three things: approve, pick another cut by number (`choose_alternative`), or write a note (`write_storyboard` with the note). No new human step. Cost: two text calls instead of one, a few cents.

Guidance, not rules: the writer decides how to apply it. The only firm limits are about 60 seconds, only approved characters, and invented material marked.

Timing is the writer's call within a range: the episode lands anywhere in 50 to 70 s (a dense chapter nearer 70, a quiet one nearer 50), with 6 to 10 shots as the content needs (no fixed count). Each shot gets the length its content needs and a short reason (a two-line exchange, a reaction beat, establishing a place, holding on the payoff): fast cuts in the hook, room for the payoff, no padding. Code changes only one thing on its own: a shot is lengthened if its lines cannot be said in it, since a line cannot be cut off. If the cut lands outside 50 to 70 s, the writer re-times it once; code never pads or trims. Compose plays each shot for its planned length (or its voice track, if longer).

Why dialogue is the attention move: on an upright phone a face saying a short line holds a thumb better than a voice over scenery; muted viewers read the subtitles (so lines stay at about 12 words); each exchange with friction (a question, a refusal, a warning) is a small hook the viewer wants resolved, so something new lands about every 10 seconds; a reaction close-up after a key line tells the viewer how to feel; and the episode ends on a line or a look, not a narrated summary.

Second lesson (round 3): the guided writer still ran 21 to 35 s and the judge preferred the original prompt. The cause was the same in both versions: narration copied from the book. A novel is told by a narrator; a drama is driven by characters. So the writer's core job is now to dramatize: inner thoughts and background become exchanges with someone in the scene (new lines allowed, each citing the passage it dramatizes in `source`), voice-over in at most 1, 2 or 3 shots by audience, 2 or 3 lines per shot. The episode plan and adaptation log moved to the story editor, so the writer spends its output on the scenes. Grounded dialogue (verbatim or dramatized from a cited passage) replaces verbatim-only fidelity.

Lessons from the first run on the demo chapter (a quiet carriage ride, little conflict): with a long, soft brief, flash-lite fell back to the chapter's order plus voice-over (26 s, 73% narration, two audience cuts nearly identical). So the writer now (1) states who the cut is for first and again at the end, with a concrete example per audience; (2) lists 3 to 5 hook candidates from the whole chapter before choosing the opening, so a later moment can be front-loaded; (3) gets a word budget (140 to 170 spoken words) and a voice-over budget per audience (2, 3 or 4 shots). Length is physical, so a draft outside 45 to 75 s is resized once (length only). `STORYBOARD_MODEL` can put a stronger model on this one call (ask the owner).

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

Runtime, hook first, cliffhanger last, intensity range, shot-size variety, cast size, beats sourced, dialogue from the chapter, narration share against the audience's target, shots in beats, and the genre reference check. They go to the story editor as facts (so its risks are grounded) and to the reviewer as hints. None of them forces a rewrite.

## Genre references

`lib/presets` holds five genre references (system, cultivation, apocalypse, mystery, romance): hook types, a typical beat shape, shot grammar, a music pack. The writer gets the matching one as reference material; it also picks the music pack.

## Music

Music follows beats: each beat names a music role, consecutive shots with the same role share a segment, the cliffhanger stinger comes after a short silence, music ducks under speech. Tracks come from pluggable sources (`lib/media/music-sources.ts`): the local library (`bgm/library.json`, filled offline, for example with `scripts/bgm-generate.ts` and Lyria), then Jamendo's free Creative Commons catalog for roles the library lacks (needs `JAMENDO_CLIENT_ID`), and a paid catalog can be added behind the same interface. Credits go to the project log. No source, no music.

## Evaluation

- `scripts/compare-storyboard.ts`: the original prompt (kept verbatim) vs the guided writer on the same chapter. A blind pairwise judge sees both unlabeled, twice with the order swapped, and picks the better one per question (absolute 0 to 10 scores from a small model clustered at 8 and did not separate the versions). Plus measurements. `JUDGE_MODEL` can use a stronger judge. Writes `data/eval/storyboard-compare.md`.
- `scripts/two-cuts.ts`: the same chapter written for readers of the novel and for short-drama viewers, side by side. Writes `data/eval/two-cuts.md`.
- Failure modes to show: a chapter with no conflict (the hook has to be found, not forced), dialogue-heavy chapters that overrun 70 s, alternatives on the card that drift from the book.

## Later: learning from viewers

Once episodes are live, completion and next-episode rates can tell which directions work for which kinds of story. The intended use is narrow: data tunes the dials (which audience, which pace, how bold) and ranks the alternatives on the card; it does not rewrite the story. The author's canon, the protected voice and the human gate stay. Otherwise optimizing for attention metrics flattens every book into the same formula, which is the homogenization platforms already struggle with.
