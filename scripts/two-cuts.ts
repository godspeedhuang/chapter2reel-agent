// Same chapter, two audiences: writes episode 1 for readers of the novel and for short-drama viewers,
// and puts the two storyboards side by side (the deck's "taste" slide). Text calls only, a few cents.
//   pnpm tsx --env-file-if-exists=.env.local scripts/two-cuts.ts
// Writes data/eval/two-cuts.md. The project is left on the short-drama cut (audience "thrill").
import fs from "node:fs/promises";
import path from "node:path";
import { DIRECTION_LABELS, type Audience } from "../lib/adapt/brief";
import { DATA_DIR, loadProject } from "../lib/store";
import * as t from "../lib/tools";

async function cut(audience: Audience) {
  await t.setDirection({ audience });
  await t.writeStoryboard({});
  const p = await loadProject();
  return { audience, p };
}

async function main() {
  let p0 = await loadProject();
  if (!p0.chapter) await t.loadChapter({});
  p0 = await loadProject();
  if (!p0.characters.length) {
    await t.extractCharacters();
    await t.recordGate("characters", true);
  }

  const cuts = [await cut("fans"), await cut("thrill")];
  const md: string[] = [`# Same chapter, two cuts`, "", `${p0.chapter?.title}: ${p0.chapter?.chapterTitle}. Generated ${new Date().toISOString().slice(0, 16)} by scripts/two-cuts.ts.`, ""];
  for (const { audience, p } of cuts) {
    const a = p.adaptation!;
    md.push(`## ${DIRECTION_LABELS.audience[audience]}`, "");
    md.push(`About ${Math.round(a.estSec)} s. Episode plan: ${a.episodes.map((e) => `Ep ${e.n} "${e.title}" (hook: ${e.hook}; ends on: ${e.cliffhanger})`).join(" / ")}`, "");
    const names = new Map(p.characters.map((c) => [c.id, c.name]));
    if (a.chosenHook) md.push(`Opening chosen: ${a.chosenHook}`, "");
    md.push("| Shot | Beat | Sec | Size | What we see | Words |", "|---|---|---|---|---|---|");
    for (const s of p.shots) {
      const beat = a.beats.find((b) => b.id === s.beatId);
      const words = [s.overlay ? `[${s.overlay}]` : "", s.narration ? `VO: ${s.narration}` : "", ...s.dialogue.map((d) => `${names.get(d.speaker) ?? d.speaker}: ${d.line}${d.source ? " (dramatized)" : ""}`)].filter(Boolean).join(" / ");
      md.push(`| ${s.id} | ${beat?.fn ?? ""} | ${s.durationSec}${s.durationReason ? ` (${s.durationReason.replace(/\|/g, "/")})` : ""} | ${s.shotSize ?? ""} | ${s.visual.replace(/\|/g, "/")} | ${words.replace(/\|/g, "/")} |`);
    }
    const c = a.card;
    if (c) md.push("", `Decision card: ${c.logline}`, `- Opens: ${c.opening}`, `- Pays off: ${c.payoff}`, `- Ends: ${c.ending}`, ...c.viewerRisks.map((r) => `- Risk: ${r}`), ...c.canonChanges.map((r) => `- Change to the book: ${r}`), "");
    md.push("");
  }
  const dir = path.join(DATA_DIR, "eval");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "two-cuts.md"), md.join("\n"));
  console.log(md.join("\n"));
  console.log(`\nSaved ${path.join(dir, "two-cuts.md")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
