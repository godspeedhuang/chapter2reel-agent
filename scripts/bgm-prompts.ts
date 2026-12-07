// Prints one music prompt per genre preset and music role, for building bgm/library.json (see bgm/README.md).
// pnpm tsx scripts/bgm-prompts.ts
import { PRESETS } from "../lib/presets";

for (const p of PRESETS) {
  for (const [role, prompt] of Object.entries(p.music.cues)) {
    console.log(`${p.id}/${role}-1.mp3\t${prompt}, instrumental, no vocals`);
  }
}
