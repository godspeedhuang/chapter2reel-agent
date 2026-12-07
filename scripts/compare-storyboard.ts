// Baseline comparison for the storyboard step: the original prompt vs the writer with short-drama guidance.
// Text calls only (about 5 Gemini flash-lite calls per chapter, a few cents). No images, voice or video.
//   pnpm tsx --env-file-if-exists=.env.local scripts/compare-storyboard.ts            (demo chapter)
//   pnpm tsx --env-file-if-exists=.env.local scripts/compare-storyboard.ts path/to/chapter.json ...
// Writes data/eval/storyboard-compare.md (a table for the deck) and .json (raw output).
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { inSource, norm, shotSeconds } from "../lib/adapt/checks";
import { getPreset, guessPreset } from "../lib/presets";
import { getProvider } from "../lib/providers";
import { DATA_DIR, loadProject } from "../lib/store";
import * as t from "../lib/tools";
import type { Project, Shot } from "../lib/types";

// The storyboard prompt on main before the adaptation layer (commit ea2e889), kept verbatim as the baseline.
function baselinePrompt(p: Project, targetShots: number) {
  const cast = p.characters.map((c) => `- ${c.id} (${c.name}, ${c.role}); states: ${c.states.map((s) => s.id).join(", ")}`).join("\n");
  return `You are the storyboard artist for a vertical (9:16) anime motion comic of about 60 to 90 seconds.
Turn the chapter into exactly ${targetShots} shots that tell its core story beat with a clear hook at the start and a cliffhanger or emotional beat at the end.

Rules for each shot:
- id: "S01", "S02", ...
- scene: a short location label; reuse the exact same label for shots in the same place.
- visual: what we see (composition, action, expression, lighting, background). Do NOT describe faces, hair or clothing; those come from the reference sheets.
- camera: shot size and movement, e.g. "close-up, slow push in", "wide establishing shot, slow pan right".
- narration: 1 or 2 short sentences of voice-over, in English, in the novel's voice. Can be "" if the dialogue carries the shot.
- dialogue: only lines that are in the chapter (lightly trimmed). speaker must be a character id from the cast.
- characters: ids on screen, as "id" or "id:stateId" for a non-default state. Use only ids from the cast. Can be empty.
- sceneBreak: true when the location or time changes from the previous shot.
- durationSec: 4 to 10.
Keep the total spoken text under about 180 words.

Cast:
${cast}

Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
"""
${p.chapter?.text}
"""`;
}

const BaselineOut = z.object({
  shots: z.array(z.object({ id: z.string(), scene: z.string(), visual: z.string(), camera: z.string(), narration: z.string(), dialogue: z.array(z.object({ speaker: z.string(), line: z.string() })), characters: z.array(z.string()), sceneBreak: z.boolean(), durationSec: z.number() })).min(3).max(14),
});

// Pairwise blind judge: both storyboards side by side, asked which is better on each question. Run twice
// with the order swapped to cancel position bias. Absolute 0-10 scores from a small model cluster at 8
// and do not separate versions; a forced comparison does.
const Pick = z.enum(["A", "B", "tie"]);
const PairOut = z.object({ hook: Pick, ending: Pick, clarity: Pick, faithful: Pick, nextEpisode: Pick, reason: z.string() });
type Pair = z.infer<typeof PairOut>;

function shotList(shots: Shot[], names: Map<string, string>) {
  return shots.map((s) => `${s.id} [${s.shotSize ?? ""} ${s.camera}] ${s.visual}${s.overlay ? ` | ON SCREEN: ${s.overlay}` : ""}${s.narration ? ` | VO: ${s.narration}` : ""}${s.dialogue.map((d) => ` | ${names.get(d.speaker) ?? d.speaker}: ${d.line}`).join("")}`).join("\n");
}

function pairPrompt(p: Project, a: string, b: string) {
  return `You are a development editor at a vertical short-drama platform (episodes of about 60 seconds; viewers swipe away within 3 seconds if nothing happens). Two storyboards adapt the same chapter. Compare them and answer A, B or tie for each question. Be decisive: answer tie only if you truly cannot choose.
- hook: whose first 3 seconds would stop more thumbs?
- ending: whose last shot makes you want the next episode more?
- clarity: which can a first-time viewer follow more easily?
- faithful: which keeps the chapter's characters, events and voice better?
- nextEpisode: overall, after which would you watch episode 2?
reason: two sentences on the deciding difference.

Storyboard A:
${a}

Storyboard B:
${b}

Chapter:
"""
${p.chapter?.text}
"""`;
}

/** Wins for the adapted version (out of 2 orderings) per question. */
function tally(first: Pair, swapped: Pair) {
  const keys = ["hook", "ending", "clarity", "faithful", "nextEpisode"] as const;
  return Object.fromEntries(
    keys.map((k) => {
      // first: A = baseline, B = adapted. swapped: A = adapted, B = baseline.
      const adapted = (first[k] === "B" ? 1 : first[k] === "tie" ? 0.5 : 0) + (swapped[k] === "A" ? 1 : swapped[k] === "tie" ? 0.5 : 0);
      return [k, adapted];
    }),
  ) as Record<(typeof keys)[number], number>;
}

function metrics(shots: Shot[], text: string) {
  const src = norm(text);
  const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
  const lines = shots.flatMap((s) => s.dialogue);
  const narr = shots.reduce((n, s) => n + words(s.narration), 0);
  const spoken = narr + lines.reduce((n, d) => n + words(d.line), 0);
  return {
    shots: shots.length,
    estSec: Math.round(shots.reduce((t, s) => t + shotSeconds(s), 0)),
    // What the composed video would run: each shot's planned length, or its speech if longer.
    videoSec: Math.round(shots.reduce((t, s) => t + Math.max(s.durationSec || 0, shotSeconds(s)), 0)),
    shotCount: shots.length,
    narrationShare: spoken ? Math.round((100 * narr) / spoken) : 0,
    dialogueFromSource: lines.length ? Math.round((100 * lines.filter((d) => inSource(d.line, src) || (!!d.source && inSource(d.source, src))).length) / lines.length) : 100,
    dialogueLines: lines.length,
    cast: new Set(shots.flatMap((s) => s.characters.map((c) => c.split(":")[0]))).size,
  };
}

async function runChapter(file?: string) {
  if (file) {
    const c = JSON.parse(await fs.readFile(file, "utf8"));
    await t.loadChapter({ text: c.text, title: c.title });
  } else await t.loadChapter({});
  await t.extractCharacters();
  await t.recordGate("characters", true);
  const p = await loadProject();
  const text = p.chapter!.text;
  const provider = getProvider();
  const n = 8;

  const base = await provider.json({ task: "baseline_storyboard", prompt: baselinePrompt(p, n), schema: BaselineOut, mock: () => ({ shots: [] }) as never });
  const baseShots = base.shots as Shot[];

  const adapted = await t.writeStoryboard({});
  const after = await loadProject();
  const preset = getPreset(after.presetId) ?? guessPreset(text);

  const names = new Map(after.characters.map((c) => [c.id, c.name]));
  const A = shotList(baseShots, names), B = shotList(after.shots, names);
  const judge = (x: string, y: string) =>
    provider.json({ task: "judge_pair", prompt: pairPrompt(after, x, y), schema: PairOut, model: process.env.JUDGE_MODEL || undefined, mock: () => ({ hook: "tie", ending: "tie", clarity: "tie", faithful: "tie", nextEpisode: "tie", reason: "mock" }) as Pair });
  const [first, swapped] = await Promise.all([judge(A, B), judge(B, A)]);
  const wins = tally(first, swapped);

  return {
    chapter: `${p.chapter!.title}: ${p.chapter!.chapterTitle}`,
    preset: preset.name,
    wins,
    reasons: [first.reason, swapped.reason],
    baseline: { metrics: metrics(baseShots, text), shots: baseShots },
    adapted: { metrics: metrics(after.shots, text), chosenHook: after.adaptation?.chosenHook, checks: after.adaptation?.checks, card: after.adaptation?.card, episodes: adapted.episodes, beats: after.adaptation?.beats, log: after.adaptation?.log, shots: after.shots },
  };
}

async function main() {
  const files = process.argv.slice(2);
  const results = [];
  for (const f of files.length ? files : [undefined]) results.push(await runChapter(f));

  const row = (label: string, b: string | number, a: string | number) => `| ${label} | ${b} | ${a} |`;
  const md: string[] = ["# Storyboard: original prompt vs short-drama guidance", "", `Generated ${new Date().toISOString().slice(0, 16)} by scripts/compare-storyboard.ts. The judge sees both storyboards unlabeled, twice with the order swapped; numbers are preferences out of 2 (a tie counts 0.5).`, ""];
  for (const r of results) {
    const b = r.baseline, a = r.adapted;
    const passed = a.checks ? `${a.checks.filter((c) => c.passed).length}/${a.checks.length}` : "n/a";
    md.push(`## ${r.chapter} (preset: ${r.preset})`, "", "| | Baseline (original prompt) | With short-drama guidance |", "|---|---|---|",
      row("Judge prefers for the hook (of 2 orderings)", 2 - r.wins.hook, r.wins.hook),
      row("Judge prefers for the ending", 2 - r.wins.ending, r.wins.ending),
      row("Judge prefers for clarity", 2 - r.wins.clarity, r.wins.clarity),
      row("Judge prefers for faithfulness", 2 - r.wins.faithful, r.wins.faithful),
      row("Judge would watch episode 2 after", 2 - r.wins.nextEpisode, r.wins.nextEpisode),
      row("Episode length in the video (s)", b.metrics.videoSec, a.metrics.videoSec),
      row("Shots", b.metrics.shotCount, a.metrics.shotCount),
      row("Narration share of spoken words (%)", b.metrics.narrationShare, a.metrics.narrationShare),
      row("Dialogue lines", b.metrics.dialogueLines, a.metrics.dialogueLines),
      row("Dialogue grounded in the chapter, verbatim or dramatized from a cited passage (%)", b.metrics.dialogueFromSource, a.metrics.dialogueFromSource),
      row("Characters on screen", b.metrics.cast, a.metrics.cast),
      row("Measured hints satisfied", "not measured", passed),
      row("Decision card for the reviewer", "none", a.card ? `yes, ${a.card.alternatives.length} other cut(s)` : "no"),
      "", `Episode plan: ${a.episodes.map((e) => `Ep ${e.n} "${e.title}"`).join(", ")}`, "",
      `Opening chosen by the writer: ${a.chosenHook ?? "n/a"}`, "",
      `Judge, baseline shown first: ${r.reasons[0]}`, "", `Judge, adaptation shown first: ${r.reasons[1]}`, "",
      "Adaptation log:", ...(a.log ?? []).map((l) => `- ${l.op}: ${l.what} (${l.why})`), "");
  }
  const dir = path.join(DATA_DIR, "eval");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "storyboard-compare.md"), md.join("\n"));
  await fs.writeFile(path.join(dir, "storyboard-compare.json"), JSON.stringify(results, null, 2));
  console.log(md.join("\n"));
  console.log(`\nSaved ${path.join(dir, "storyboard-compare.md")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
