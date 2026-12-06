import type { GenrePreset } from "../presets";
import type { Beat, CheckResult, Shot } from "../types";

// Code checks for the short-drama rules (lib/presets SHORT_DRAMA_RULES) and the genre rules.
// They run after every storyboard draft. Hard failures trigger one rewrite with the failures as notes;
// all results are stored in the project and shown to the editor next to the storyboard.

/** Speaking rate used for runtime estimates; matches the mock TTS (2.6 words per second). */
export const WORDS_PER_SEC = 2.6;
const PAD_SEC = 0.6;

export function norm(s: string) {
  return s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
}

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** True when the quote (or its first 8 words) appears in the chapter, ignoring case and punctuation. */
export function inSource(quote: string, sourceNorm: string) {
  const q = norm(quote);
  if (!q) return false;
  if (sourceNorm.includes(q)) return true;
  const head = q.split(" ").slice(0, 8).join(" ");
  return head.split(" ").length >= 4 && sourceNorm.includes(head);
}

/** Seconds of speech in a shot, plus a small pad; at least the image hold time. */
export function shotSeconds(s: Pick<Shot, "narration" | "dialogue">) {
  const w = words(s.narration) + s.dialogue.reduce((n, d) => n + words(d.line), 0);
  return Math.max(2.5, w / WORDS_PER_SEC + PAD_SEC);
}

export function runChecks(beats: Beat[], shots: Shot[], preset: GenrePreset, chapterText: string) {
  const src = norm(chapterText);
  const out: CheckResult[] = [];
  const add = (id: string, passed: boolean, hard: boolean, detail: string) => out.push({ id, passed, hard, detail });

  const estSec = shots.reduce((t, s) => t + shotSeconds(s), 0);
  add("runtime", estSec >= 45 && estSec <= 75, true, `Estimated ${estSec.toFixed(0)} s of speech (target 50 to 70 s).`);

  const first = beats[0];
  add("hook_first", !!first && first.fn === "hook" && first.intensity >= 7 && shots[0]?.beatId === first.id, true,
    first ? `Beat 1 is "${first.fn}" at intensity ${first.intensity}; shot 1 belongs to ${shots[0]?.beatId ?? "no beat"}.` : "No beats.");

  const last = beats.at(-1);
  const peak = Math.max(...beats.map((b) => b.intensity));
  add("cliffhanger_last", !!last && last.fn === "cliffhanger" && last.intensity >= peak - 1 && shots.at(-1)?.beatId === last.id, true,
    last ? `Last beat is "${last.fn}" at intensity ${last.intensity} (peak ${peak}).` : "No beats.");

  const range = peak - Math.min(...beats.map((b) => b.intensity));
  add("arc_moves", range >= 3, false, `Intensity range ${range} (want 3 or more, not a flat line).`);

  const cast = new Set(shots.flatMap((s) => s.characters.map((c) => c.split(":")[0])));
  add("cast_size", cast.size <= 4, true, `${cast.size} characters on screen (max 4).`);

  const unsourced = beats.filter((b) => !b.invented && !inSource(b.sourceQuote, src)).map((b) => b.id);
  add("beats_sourced", unsourced.length === 0, true,
    unsourced.length ? `Quotes not found in the chapter for ${unsourced.join(", ")} (quote verbatim or mark invented).` : `All ${beats.length} beats cite the chapter or are marked invented (${beats.filter((b) => b.invented).length} invented).`);

  const lines = shots.flatMap((s) => s.dialogue);
  const faithful = lines.filter((d) => inSource(d.line, src)).length;
  const rate = lines.length ? faithful / lines.length : 1;
  add("dialogue_from_source", rate >= 0.6, false, `${faithful} of ${lines.length} dialogue lines match the chapter (${Math.round(rate * 100)}%).`);

  const narr = shots.reduce((n, s) => n + words(s.narration), 0);
  const spoken = narr + lines.reduce((n, d) => n + words(d.line), 0);
  const share = spoken ? narr / spoken : 0;
  add("narration_share", share <= 0.4, true, `Narration is ${Math.round(share * 100)}% of spoken words (max 40%).`);

  const orphan = shots.filter((s) => !beats.some((b) => b.id === s.beatId)).map((s) => s.id);
  add("shots_in_beats", orphan.length === 0, true, orphan.length ? `Shots without a valid beatId: ${orphan.join(", ")}.` : "Every shot belongs to a beat.");

  for (const c of preset.checks) add(c.id, c.test(shots, beats), true, c.rule);

  return { checks: out, estSec };
}

/** Failed hard checks as notes for a rewrite. */
export function rewriteNotes(checks: CheckResult[]) {
  return checks.filter((c) => !c.passed && c.hard).map((c) => `${c.id}: ${c.detail}`);
}
