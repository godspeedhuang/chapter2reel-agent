import type { GenrePreset } from "../presets";
import type { Beat, CheckResult, Shot } from "../types";

// Measurements of a storyboard draft. They are hints, not gates: the editor agent reads them as facts
// when it writes its notes, and the human editor sees them next to the storyboard. Nothing is forced.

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
/** Seconds needed just to say the shot's lines (0 for a shot without words). */
export function speechSeconds(s: Pick<Shot, "narration" | "dialogue">) {
  const w = words(s.narration) + s.dialogue.reduce((n, d) => n + words(d.line), 0);
  return w ? w / WORDS_PER_SEC + 0.3 : 0;
}

/** Episode length range: the writer decides where in it the episode lands. */
export const EPISODE_MIN = 50;
export const EPISODE_MAX = 70;

export function shotSeconds(s: Pick<Shot, "narration" | "dialogue">) {
  const w = words(s.narration) + s.dialogue.reduce((n, d) => n + words(d.line), 0);
  // A shot without words still holds long enough to read the picture.
  return Math.max(3, w / WORDS_PER_SEC + PAD_SEC);
}

export function runChecks(beats: Beat[], shots: Shot[], preset: GenrePreset, chapterText: string, narrationMax = 0.4) {
  const src = norm(chapterText);
  const out: CheckResult[] = [];
  const add = (id: string, passed: boolean, hard: boolean, detail: string) => out.push({ id, passed, hard, detail });

  // Planned length: each shot's duration as the writer set it (extended only where its lines needed more).
  const estSec = shots.reduce((t, s) => t + (s.durationSec || shotSeconds(s)), 0);
  add("runtime", estSec >= EPISODE_MIN && estSec <= EPISODE_MAX, false, `Episode runs ${estSec.toFixed(0)} s (range ${EPISODE_MIN} to ${EPISODE_MAX} s).`);
  add("shot_count", shots.length >= 6 && shots.length <= 10, false, `${shots.length} shots (6 to 10, as the content needs).`);

  const first = beats[0];
  add("hook_first", !!first && first.fn === "hook" && first.intensity >= 7 && shots[0]?.beatId === first.id, false,
    first ? `Beat 1 is "${first.fn}" at intensity ${first.intensity}; shot 1 belongs to ${shots[0]?.beatId ?? "no beat"}.` : "No beats.");

  const last = beats.at(-1);
  const peak = Math.max(...beats.map((b) => b.intensity));
  add("cliffhanger_last", !!last && last.fn === "cliffhanger" && last.intensity >= peak - 1 && shots.at(-1)?.beatId === last.id, false,
    last ? `Last beat is "${last.fn}" at intensity ${last.intensity} (peak ${peak}).` : "No beats.");

  const range = peak - Math.min(...beats.map((b) => b.intensity));
  add("arc_moves", range >= 3, false, `Intensity range ${range} (want 3 or more, not a flat line).`);

  const sizes = new Set(shots.map((s) => s.shotSize).filter(Boolean));
  add("shot_variety", sizes.size >= 3, false, `${sizes.size} different shot sizes (${[...sizes].join(", ") || "none given"}); vertical screens favor close-ups with a few wider shots for place.`);

  const cast = new Set(shots.flatMap((s) => s.characters.map((c) => c.split(":")[0])));
  add("cast_size", cast.size <= 4, false, `${cast.size} characters on screen (max 4).`);

  const unsourced = beats.filter((b) => !b.invented && !inSource(b.sourceQuote, src)).map((b) => b.id);
  add("beats_sourced", unsourced.length === 0, false,
    unsourced.length ? `Quotes not found in the chapter for ${unsourced.join(", ")} (quote verbatim or mark invented).` : `All ${beats.length} beats cite the chapter or are marked invented (${beats.filter((b) => b.invented).length} invented).`);

  const lines = shots.flatMap((s) => s.dialogue);
  const faithful = lines.filter((d) => inSource(d.line, src) || (!!d.source && inSource(d.source, src))).length;
  const rate = lines.length ? faithful / lines.length : 1;
  add("dialogue_from_source", rate >= 0.8, false, `${faithful} of ${lines.length} dialogue lines are grounded in the chapter, verbatim or dramatized from a cited passage (${Math.round(rate * 100)}%).`);

  const narr = shots.reduce((n, s) => n + words(s.narration), 0);
  const spoken = narr + lines.reduce((n, d) => n + words(d.line), 0);
  const share = spoken ? narr / spoken : 0;
  add("narration_share", share <= narrationMax, false, `Narration is ${Math.round(share * 100)}% of spoken words (target for this audience: at most ${Math.round(narrationMax * 100)}%).`);

  const orphan = shots.filter((s) => !beats.some((b) => b.id === s.beatId)).map((s) => s.id);
  add("shots_in_beats", orphan.length === 0, false, orphan.length ? `Shots without a valid beatId: ${orphan.join(", ")}.` : "Every shot belongs to a beat.");

  for (const c of preset.checks) add(c.id, c.test(shots, beats), false, `Genre reference: ${c.rule}`);

  return { checks: out, estSec };
}

/** All measurements as one-line facts for the editor agent. */
export function measuredFacts(checks: CheckResult[]) {
  return checks.map((c) => `${c.passed ? "ok" : "note"} ${c.id}: ${c.detail}`);
}
