# Background music library

`lib/media/bgm.ts` lays music under the voice when it composes the video. Music follows the storyboard's beats: each beat asks for a role (`hook`, `build`, `tension`, `payoff`, `cliffhanger`), consecutive shots with the same role share one segment, and the cliffhanger gets a stinger after a short silence (length set per genre preset). Music ducks under speech (sidechain compression) and fades at segment edges.

The library is built once, offline, and only retrieved at run time. A run therefore costs nothing extra and gives the same music for the same project.

## Layout

```
bgm/
  library.json          list of tracks (in git)
  <preset>/<role>-<n>.mp3   audio files
```

Each entry in `library.json`:

```json
{ "id": "cultivation-tension-1", "file": "cultivation/tension-1.mp3", "preset": "cultivation", "role": "tension", "bpm": 90, "source": "where it came from", "license": "license name and link" }
```

- `preset` is a preset id from `lib/presets` (`system`, `cultivation`, `apocalypse`, `mystery`, `romance`) or `any` (used when the preset has no track for that role).
- Loopable tracks for `build` and `tension` work best (they are looped to the segment length). `cliffhanger` tracks are short stingers played once.
- Entries whose file is missing are skipped. An empty library means voice only; nothing breaks.
- Set `BGM_DIR` to keep the files elsewhere (for example a folder synced from the samples bucket).

## Filling it

Target: 5 presets x 5 roles x 1 to 2 tracks, about 25 to 50 short files. Start with the demo's preset (`cultivation` for *Forge of Destiny*).

`pnpm tsx scripts/bgm-prompts.ts` prints one music prompt per preset and role, taken from each preset's `music.cues`.

1. **Generate (Lyria on Vertex AI), one command:** `pnpm tsx --env-file-if-exists=.env.local scripts/bgm-generate.ts cultivation` prints the 5 prompts and a cost estimate; add `--yes` to generate the clips and update `library.json`. Check Lyria pricing first and ask the owner before any paid batch (AGENTS.md cost rules).
2. **Curate (royalty-free):** search a royalty-free music library with the same prompt words. Only use tracks whose license allows use in a public video without payment, and record the license for every file.

Do not commit audio whose license does not allow redistribution in a public repo; keep it in the samples bucket instead and point `BGM_DIR` at a local copy.
