import fs from "node:fs/promises";
import path from "node:path";
import { GoogleAuth } from "google-auth-library";
import { z } from "zod";
import { composeVideo } from "../media/compose";
import { pcmToWav } from "../media/encode";
import { getProvider } from "../providers";
import { PRICE, type MediaFile } from "../providers/types";
import { loadProject, log, readProjectFile, resetProject, updateProject, writeProjectFile } from "../store";
import type { Beat, Chapter, Character, GateId, ImageReview, Project, Shot, ShotTag } from "../types";
import { computePlan } from "../workflow/plan";
import { DEFAULT_DIRECTION, DIRECTION_LABELS, type Direction, narrationTarget } from "../adapt/brief";
import { EPISODE_MAX, EPISODE_MIN, inSource, measuredFacts, norm, runChecks, speechSeconds } from "../adapt/checks";
import { type GenrePreset, PRESETS, getPreset, guessPreset } from "../presets";
import { SHEET_RUBRIC, SHOT_RUBRIC, charactersPrompt, decisionCardPrompt, sheetPrompt, shotPrompt, storyboardDigest, storyboardPrompt } from "./prompts";

// Plain async functions. lib/agent/tools.ts wraps them as CopilotKit tools,
// and scripts/smoke.ts calls them directly to test the pipeline without an LLM agent.

const MAX_RETRIES = 2;

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "character";
}

function ext(mime: string) {
  return mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : "png";
}

async function asFile(rel: string): Promise<MediaFile> {
  const data = await readProjectFile(rel);
  return { mime: rel.endsWith(".jpg") ? "image/jpeg" : "image/png", data };
}

/** Generate an image, review it, retry with the reviewer's notes. Keeps the best attempt. */
async function generateReviewed(opts: {
  label: string;
  build: (fixNotes: string[]) => string;
  refs: MediaFile[];
  aspect: "9:16" | "16:9";
  rubric: string;
}) {
  const provider = getProvider();
  let best: { file: MediaFile; review: ImageReview } | undefined;
  let notes: string[] = [];
  let attempts = 0;
  for (let i = 0; i <= MAX_RETRIES; i++) {
    attempts++;
    const file = await provider.image({ prompt: opts.build(notes), refs: opts.refs, aspect: opts.aspect, label: `${opts.label}#${i}` });
    const review = await provider.review({ image: file, refs: opts.refs, rubric: opts.rubric });
    if (!best || review.score > best.review.score) best = { file, review };
    if (review.passed) break;
    notes = review.issues.slice(0, 3);
  }
  return { ...best!, attempts };
}

// ---------- tools ----------

export async function getWorkflowPlan() {
  return computePlan(await loadProject());
}

const DEMO_CHAPTER = path.join(/*turbopackIgnore: true*/ process.cwd(), "samples", "forge-of-destiny-prologue.json");

/** The demo chapter is not in git (copyright). Read the local copy, else fetch it once from SAMPLES_GCS_URI via ADC. */
async function readDemoChapter(): Promise<string> {
  try {
    return await fs.readFile(DEMO_CHAPTER, "utf8");
  } catch {
    const uri = process.env.SAMPLES_GCS_URI;
    const m = uri?.match(/^gs:\/\/([^/]+)\/(.+)$/);
    if (!m) throw new Error("Demo chapter missing: add samples/forge-of-destiny-prologue.json or set SAMPLES_GCS_URI (see samples/README.md).");
    const client = await new GoogleAuth({ scopes: "https://www.googleapis.com/auth/devstorage.read_only" }).getClient();
    const url = `https://storage.googleapis.com/storage/v1/b/${m[1]}/o/${encodeURIComponent(m[2])}?alt=media`;
    const res = await client.request<string>({ url, responseType: "text" });
    await fs.writeFile(DEMO_CHAPTER, res.data);
    return res.data;
  }
}

export async function loadChapter(input: { text?: string; title?: string }) {
  let chapter: Chapter;
  if (input.text && input.text.trim().length > 200) {
    chapter = { title: input.title || "Untitled", author: "unknown", chapterTitle: input.title || "Chapter", text: input.text.trim() };
  } else {
    chapter = JSON.parse(await readDemoChapter()) as Chapter;
  }
  await resetProject();
  const p = await updateProject((p) => {
    p.chapter = chapter;
    log(p, `Loaded "${chapter.chapterTitle}" from ${chapter.title} (${chapter.text.split(/\s+/).length} words).`);
  });
  return { loaded: `${p.chapter!.title} / ${p.chapter!.chapterTitle}`, words: chapter.text.split(/\s+/).length, next: computePlan(p).next_action };
}

const CharactersOut = z.object({
  characters: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        role: z.string(),
        appearance: z.string(),
        personality: z.string(),
        states: z.array(z.object({ id: z.string(), change: z.string() })),
      }),
    )
    .min(1)
    .max(5),
});

function mockCharacters(text: string) {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/\b([A-Z][a-z]+(?: [A-Z][a-z]+)?)\b/g)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  const stop = new Set(["The", "She", "He", "It", "They", "Her", "His", "But", "And", "Immortal", "Immortals", "Wall", "Sect", "Instead", "There", "This", "That", "What", "When", "Then", "Even", "Mother", "Father"]);
  const names = [...counts.entries()].filter(([n]) => !stop.has(n)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);
  return {
    characters: names.map((name, i) => ({
      id: slug(name),
      name,
      role: i === 0 ? "protagonist" : "supporting",
      appearance: `(mock) ${name}: slender build, dark hair, simple travelling clothes.`,
      personality: "(mock) determined.",
      states: [{ id: "default", change: "" }],
    })),
  };
}

export async function extractCharacters() {
  const p0 = await loadProject();
  if (!p0.chapter) throw new Error("No chapter loaded. Call load_chapter first.");
  const out = await getProvider().json({
    task: "extract_characters",
    prompt: charactersPrompt(p0),
    schema: CharactersOut,
    mock: () => mockCharacters(p0.chapter!.text),
  });
  const p = await updateProject((p) => {
    p.characters = out.characters.map((c) => ({
      ...c,
      id: slug(c.id || c.name),
      states: c.states.some((s) => s.id === "default") ? c.states : [{ id: "default", change: "" }, ...c.states],
    }));
    p.gates.characters = { approved: false };
    log(p, `Drafted ${p.characters.length} character cards.`);
  });
  return { characters: p.characters.map((c) => ({ id: c.id, name: c.name, role: c.role, states: c.states.map((s) => s.id) })), next: computePlan(p).next_action };
}

export async function updateCharacter(input: { id: string; appearance?: string; name?: string; personality?: string }) {
  const p = await updateProject((p) => {
    const c = p.characters.find((c) => c.id === input.id);
    if (!c) throw new Error(`Unknown character "${input.id}". Known: ${p.characters.map((c) => c.id).join(", ")}`);
    if (input.appearance) c.appearance = input.appearance;
    if (input.name) c.name = input.name;
    if (input.personality) c.personality = input.personality;
    // Changing the look invalidates its sheets and every shot that uses them.
    if (input.appearance) {
      c.states.forEach((s) => Object.assign(s, { sheet: undefined, review: undefined, attempts: undefined }));
      p.shots.filter((s) => s.characters.some((x) => x.split(":")[0] === c.id)).forEach((s) => (s.image = undefined));
      p.video = undefined;
      // Redrawing costs money, so the spend needs a fresh estimate and approval.
      p.cost = undefined;
      p.gates.cost = { approved: false };
    }
    log(p, `Updated character ${c.name}.`);
  });
  return { ok: true, next: computePlan(p).next_action };
}

export async function recordGate(gate: GateId, approved: boolean, note?: string) {
  const p = await updateProject((p) => {
    p.gates[gate] = { approved, at: new Date().toISOString(), note };
    log(p, `${approved ? "Approved" : "Changes requested on"} ${gate}${note ? `: ${note}` : ""}.`);
  });
  return { gate, approved, note, next: computePlan(p).next_action };
}

export async function generateCharacterSheets(input: { ids?: string[]; note?: string }) {
  const p0 = await loadProject();
  if (!p0.gates.cost.approved) throw new Error("The cost is not approved yet. Write the storyboard, estimate the cost and ask the user first.");
  const todo = p0.characters.flatMap((c) =>
    c.states.filter((s) => !s.sheet || input.ids?.includes(c.id) || input.ids?.includes(`${c.id}:${s.id}`)).map((s) => ({ c, s })),
  );
  // Default states first, so variants can use them as a reference.
  todo.sort((a, b) => Number(a.s.id !== "default") - Number(b.s.id !== "default"));
  const results: { key: string; score: number; passed: boolean; attempts: number }[] = [];
  for (const { c, s } of todo) {
    const p = await loadProject();
    const base = p.characters.find((x) => x.id === c.id)!.states.find((x) => x.id === "default");
    const refs = s.id !== "default" && base?.sheet ? [await asFile(base.sheet)] : [];
    const r = await generateReviewed({
      label: `${c.id}:${s.id}`,
      build: (notes) => sheetPrompt(p, c, s, notes) + (input.note ? `\nDirector's note: ${input.note}` : ""),
      refs,
      aspect: "16:9",
      rubric: `${SHEET_RUBRIC}\nDescription: ${c.name}. ${c.appearance} ${s.change}${input.note ? ` Director's note: ${input.note}` : ""}`,
    });
    const rel = await writeProjectFile(`characters/${c.id}--${s.id}.${ext(r.file.mime)}`, r.file.data);
    await updateProject((p) => {
      const st = p.characters.find((x) => x.id === c.id)!.states.find((x) => x.id === s.id)!;
      Object.assign(st, { sheet: rel, review: r.review, attempts: r.attempts });
      log(p, `Drew ${c.name} (${s.id}) sheet: score ${r.review.score} after ${r.attempts} attempt(s).`);
    });
    results.push({ key: `${c.id}:${s.id}`, score: r.review.score, passed: r.review.passed, attempts: r.attempts });
  }
  return { results, next: computePlan(await loadProject()).next_action };
}

const SHOT_SIZES = ["extreme-wide", "wide", "medium", "close-up", "extreme-close-up"] as const;

// One writing call returns the episode plan, the beats, the adaptation log and the shots together.
const StoryboardOut = z.object({
  hookCandidates: z.array(z.object({ moment: z.string(), quote: z.string(), why: z.string() })).min(1).max(6),
  chosenHook: z.string(),
  beats: z
    .array(
      z.object({
        fn: z.enum(["hook", "setup", "escalation", "payoff", "cliffhanger"]),
        purpose: z.string(),
        intensity: z.number(),
        sourceQuote: z.string(),
        invented: z.boolean(),
        musicRole: z.enum(["hook", "build", "tension", "payoff", "cliffhanger"]),
        targetSec: z.number(),
      }),
    )
    .min(2)
    .max(8),
  shots: z
    .array(
      z.object({
        id: z.string(),
        beatId: z.string(),
        scene: z.string(),
        visual: z.string(),
        shotSize: z.enum(SHOT_SIZES),
        camera: z.string(),
        narration: z.string(),
        dialogue: z.array(z.object({ speaker: z.string(), line: z.string(), source: z.string() })),
        characters: z.array(z.string()),
        tags: z.array(z.enum(["reaction", "ui-overlay", "before-after", "reverse-shot", "silence", "flashback"])),
        overlay: z.string(),
        sceneBreak: z.boolean(),
        durationSec: z.number(),
        durationReason: z.string(),
      }),
    )
    .min(3)
    .max(14),
});

const CardOut = z.object({
  episodes: z
    .array(z.object({ n: z.number(), title: z.string(), hook: z.string(), cliffhanger: z.string(), covers: z.string() }))
    .min(1)
    .max(4),
  adaptationLog: z
    .array(z.object({ op: z.enum(["find-hook", "front-load", "externalize", "compress", "amplify", "cut-at-peak"]), what: z.string(), why: z.string(), source: z.string() }))
    .max(10),
  logline: z.string(),
  opening: z.string(),
  payoff: z.string(),
  ending: z.string(),
  viewerRisks: z.array(z.string()).max(3),
  canonChanges: z.array(z.string()).max(4),
  alternatives: z
    .array(
      z.object({
        label: z.string(),
        audience: z.enum(["thrill", "emotion", "fans"]).optional(),
        pace: z.enum(["fast", "medium"]).optional(),
        latitude: z.enum(["faithful", "balanced", "bold"]).optional(),
        whatChanges: z.string(),
      }),
    )
    .min(1)
    .max(3),
  recommendation: z.string(),
});

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => s.length > 40);

function mockStoryboard(p: Project, preset: GenrePreset, n: number) {
  const sentences = sentencesOf(p.chapter!.text);
  const quote = (i: number) => (sentences[Math.min(sentences.length - 1, i)] ?? "").split(/\s+/).slice(0, 12).join(" ");
  const curve = [8, 4, 6, 9, 9, 7, 8];
  const beats = preset.beatTemplate.map((b, i) => ({ fn: b.fn, purpose: `(mock) ${b.purpose}`, intensity: curve[i] ?? 6, sourceQuote: quote(i * 3), invented: false, musicRole: b.music, targetSec: 12 }));
  const lead = p.characters[0]?.id;
  const step = Math.max(1, Math.floor(sentences.length / n));
  return {
    hookCandidates: [{ moment: "(mock) strongest moment", quote: quote(9), why: "(mock) a threat in the first second" }],
    chosenHook: "(mock) front-load the strongest moment",
    beats,
    shots: Array.from({ length: n }, (_, i) => {
      const bi = Math.min(beats.length - 1, Math.floor((i * beats.length) / n));
      const line = sentences[i * step] ?? "";
      const payoff = beats[bi].fn === "payoff";
      return {
        id: `S${String(i + 1).padStart(2, "0")}`,
        beatId: `B${bi + 1}`,
        scene: i < n / 2 ? "Carriage interior" : "Mountain sect gate",
        visual: `(mock) ${line.slice(0, 140) || "A quiet moment."}`,
        shotSize: SHOT_SIZES[(i * 2 + 1) % SHOT_SIZES.length],
        camera: i % 2 ? "slow push in" : "slow pan right",
        narration: i % 3 === 0 ? line.split(/\s+/).slice(0, 8).join(" ") : "",
        dialogue: lead ? [{ speaker: lead, line: line.split(/\s+/).slice(0, 18).join(" "), source: "" }] : [],
        characters: lead ? [lead] : [],
        tags: (payoff ? ["reaction", "ui-overlay", "before-after", "silence", "reverse-shot"] : []) as ShotTag[],
        overlay: payoff ? "[Breakthrough: 1 / 9]" : "",
        sceneBreak: i === Math.ceil(n / 2),
        durationSec: 6,
        durationReason: "(mock) two-line exchange",
      };
    }),
  };
}

export async function setPreset(input: { id: string }) {
  const preset = getPreset(input.id);
  if (!preset) throw new Error(`Unknown preset "${input.id}". Known: ${PRESETS.map((x) => x.id).join(", ")}`);
  const p = await updateProject((p) => {
    p.presetId = preset.id;
    // A different genre template means a different adaptation.
    p.adaptation = undefined;
    p.shots = [];
    p.gates.storyboard = { approved: false };
    p.gates.cost = { approved: false };
    p.cost = undefined;
    p.video = undefined;
    log(p, `Genre preset set to ${preset.name}.`);
  });
  return { preset: preset.id, name: preset.name, next: computePlan(p).next_action };
}

export function listPresets() {
  return PRESETS.map((x) => ({ id: x.id, name: x.name, payoff: x.payoff, tags: x.matchTags }));
}

export async function setDirection(input: Partial<Direction>) {
  const p = await updateProject((p) => {
    const d = { ...DEFAULT_DIRECTION, ...p.direction, ...input };
    p.direction = d;
    log(p, `Direction: ${DIRECTION_LABELS.audience[d.audience]}, ${DIRECTION_LABELS.pace[d.pace].toLowerCase()} pace, ${DIRECTION_LABELS.latitude[d.latitude].toLowerCase()} adaptation.`);
  });
  return { direction: p.direction, note: "Applies to the next write_storyboard.", next: computePlan(p).next_action };
}

/** The reviewer picked one of the decision card's other cuts: apply its dials and rewrite. */
export async function chooseAlternative(input: { n: number; note?: string }) {
  const p0 = await loadProject();
  const alt = p0.adaptation?.card?.alternatives[input.n - 1];
  if (!alt) throw new Error(`No alternative ${input.n} on the current decision card.`);
  await setDirection({ ...(alt.audience && { audience: alt.audience }), ...(alt.pace && { pace: alt.pace }), ...(alt.latitude && { latitude: alt.latitude }) });
  const note = [`Write the "${alt.label}" cut: ${alt.whatChanges}`, input.note].filter(Boolean).join(" ");
  return writeStoryboard({ note });
}

/** One writing call: guidance + direction in, episode plan + beats + log + shots out, then measurements. */
async function draftStoryboard(p0: Project, preset: GenrePreset, direction: Direction, n: number | undefined, notes: string[], previous?: string) {
  const out = await getProvider().json({
    task: previous ? "resize_storyboard" : "write_storyboard",
    prompt: storyboardPrompt(p0, preset, direction, n, notes, previous),
    schema: StoryboardOut,
    mock: () => mockStoryboard(p0, preset, n ?? 9),
    // A stronger model can write the storyboard while the rest of the app stays on TEXT_MODEL.
    model: process.env.STORYBOARD_MODEL || undefined,
  });
  const beats: Beat[] = out.beats.map((b, i) => ({ ...b, id: `B${i + 1}`, intensity: Math.min(10, Math.max(0, Math.round(b.intensity))) }));
  const beatIds = new Set(beats.map((b) => b.id));
  const chapterNorm = norm(p0.chapter!.text);
  const known = new Map(p0.characters.map((c) => [c.id, new Set(c.states.map((s) => s.id))]));
  const valid = (ref: string) => {
    const [id, st] = ref.split(":");
    return known.has(id) && (!st || known.get(id)!.has(st));
  };
  const shots = out.shots.map((s, i): Shot => {
    const shot: Shot = {
      ...s,
      id: `S${String(i + 1).padStart(2, "0")}`,
      beatId: beatIds.has(s.beatId) ? s.beatId : undefined,
      characters: s.characters.filter(valid),
      // A line the chapter already has is verbatim, not dramatized, whatever the model put in source.
      dialogue: s.dialogue
        .filter((d) => known.has(d.speaker))
        .map((d) => ({ speaker: d.speaker, line: d.line, ...(d.source.trim() && !inSource(d.line, chapterNorm) && { source: d.source.trim() }) })),
      overlay: s.overlay.trim() || undefined,
      sceneBreak: i === 0 ? true : s.sceneBreak,
      durationSec: 0,
      durationReason: s.durationReason || undefined,
    };
    // The writer decides each shot's length; the only automatic change is making room for its lines,
    // because a line cannot be cut off.
    shot.durationSec = Math.round(Math.max(Math.min(10, Math.max(2, s.durationSec)), speechSeconds(shot)) * 10) / 10;
    return shot;
  });
  const { checks, estSec } = runChecks(beats, shots, preset, p0.chapter!.text, narrationTarget(direction));
  return { out, beats, shots, checks, estSec };
}

export async function writeStoryboard(input: { targetShots?: number; note?: string }) {
  const p0 = await loadProject();
  if (!p0.chapter || p0.characters.length === 0) throw new Error("Need a chapter and characters first.");
  const preset = getPreset(p0.presetId) ?? guessPreset(p0.chapter.text);
  const direction: Direction = { ...DEFAULT_DIRECTION, ...p0.direction };
  // No fixed shot count: the writer uses 6 to 10 as the content needs, unless the editor asks for a number.
  const n = input.targetShots ? Math.min(12, Math.max(4, input.targetShots)) : undefined;
  const base = input.note ? [`From the human editor: ${input.note}`] : [];

  // 1. The writer drafts with the short-drama guidance and the editor's direction.
  let draft = await draftStoryboard(p0, preset, direction, n, base);
  // The episode should land in 50 to 70 s. If it does not, the writer re-times it once (code never pads or cuts).
  let resized = false;
  if (draft.estSec < EPISODE_MIN || draft.estSec > EPISODE_MAX) {
    const longest = [...draft.shots].sort((a, b) => b.durationSec - a.durationSec).slice(0, 2).map((x) => `${x.id} ${x.durationSec}s`).join(", ");
    const fix = `Your cut runs ${Math.round(draft.estSec)} s; the range is ${EPISODE_MIN} to ${EPISODE_MAX} s. ${draft.estSec < EPISODE_MIN ? "Give the story more room: dramatize more of the chapter into exchanges, add a reaction or a beat the story needs, or let the payoff breathe." : `Tighten: trim lines, merge or drop shots that repeat (longest now: ${longest}).`} Keep the same hook, direction and ending.`;
    const second = await draftStoryboard(p0, preset, direction, n, [...base, fix], storyboardDigest(draft.beats, draft.shots));
    const miss = (x: number) => (x < EPISODE_MIN ? EPISODE_MIN - x : x > EPISODE_MAX ? x - EPISODE_MAX : 0);
    if (miss(second.estSec) < miss(draft.estSec)) draft = second;
    resized = true;
  }
  // 2. The editor agent briefs the human: a decision card with risks, changes to the book and other cuts.
  const card = await getProvider().json({
    task: "decision_card",
    prompt: decisionCardPrompt(p0, direction, storyboardDigest(draft.beats, draft.shots), measuredFacts(draft.checks)),
    schema: CardOut,
    mock: () => ({
      episodes: [{ n: 1, title: "(mock) Episode 1", hook: "(mock) hook", cliffhanger: "(mock) cliffhanger", covers: "first half" }],
      adaptationLog: [{ op: "front-load" as const, what: "(mock) moved the strongest moment to the start", why: "hook in 3 seconds", source: "" }],
      logline: "(mock) A girl nobody believes in walks into the sect.",
      opening: "(mock) the humiliation line",
      payoff: "(mock) the stone blazes",
      ending: "(mock) someone powerful notices",
      viewerRisks: ["(mock) S03 explains the world"],
      canonChanges: ["(mock) the omen moved to the start"],
      alternatives: [{ label: "(mock) Warmer cut", audience: "emotion" as const, whatChanges: "(mock) opens on her mother" }],
      recommendation: "(mock) approve",
    }),
  });

  const p = await updateProject((p) => {
    p.presetId = preset.id;
    p.direction = direction;
    p.adaptation = {
      episodes: card.episodes,
      beats: draft.beats,
      log: card.adaptationLog.map((l) => ({ ...l, source: l.source || undefined })),
      checks: draft.checks,
      card,
      hookCandidates: draft.out.hookCandidates,
      chosenHook: draft.out.chosenHook,
      resized,
      estSec: draft.estSec,
    };
    p.shots = draft.shots;
    p.gates.storyboard = { approved: false };
    p.gates.cost = { approved: false };
    p.cost = undefined;
    p.video = undefined;
    log(p, `Storyboard written (${DIRECTION_LABELS.audience[direction.audience]}, reference: ${preset.name}): ${card.episodes.length} episode(s) planned, ${p.shots.length} shots for episode 1, about ${Math.round(draft.estSec)} s; ${resized ? "re-timed once to land in range; " : ""}decision card ready (${card.alternatives.length} other cut(s) offered).`);
  });
  return {
    direction,
    reference: preset.id,
    episodes: p.adaptation!.episodes.map((e) => ({ n: e.n, title: e.title, hook: e.hook, cliffhanger: e.cliffhanger })),
    chosenHook: draft.out.chosenHook,
    card,
    hints: p.adaptation!.checks.filter((c) => !c.passed).map((c) => `${c.id}: ${c.detail}`),
    estSec: Math.round(p.adaptation!.estSec),
    shots: p.shots.map((s) => ({ id: s.id, beat: s.beatId, size: s.shotSize, scene: s.scene, dialogue: s.dialogue.length, overlay: s.overlay })),
    next: computePlan(p).next_action,
  };
}

export async function updateShot(input: { id: string; visual?: string; camera?: string; narration?: string; dialogue?: { speaker: string; line: string }[]; overlay?: string }) {
  const p = await updateProject((p) => {
    const s = p.shots.find((s) => s.id === input.id);
    if (!s) throw new Error(`Unknown shot ${input.id}`);
    if (input.visual !== undefined || input.camera !== undefined) s.image = undefined;
    if (input.narration !== undefined || input.dialogue !== undefined) s.audio = undefined;
    Object.assign(s, Object.fromEntries(Object.entries(input).filter(([k, v]) => k !== "id" && v !== undefined)));
    p.video = undefined;
    log(p, `Edited shot ${s.id}.`);
  });
  return { ok: true, next: computePlan(p).next_action };
}

export async function estimateCost() {
  const p0 = await loadProject();
  const provider = getProvider();
  const sheets = p0.characters.flatMap((c) => c.states).filter((s) => !s.sheet).length;
  const shots = p0.shots.filter((s) => !s.image).length;
  const images = sheets + shots;
  const reviews = images; // one vision call per image, priced like text: negligible
  const ttsCharacters = p0.shots
    .filter((s) => !s.audio)
    .reduce((n, s) => n + s.narration.length + s.dialogue.reduce((m, d) => m + d.line.length, 0), 0);
  const expectedImages = Math.ceil(images * 1.5); // allow for critic retries
  const maxImages = images * (MAX_RETRIES + 1);
  const ttsUsd = (ttsCharacters / 1000) * PRICE.ttsUsdPer1kChars;
  const mock = provider.name === "mock";
  const usd = mock ? 0 : expectedImages * PRICE.imageUsd + ttsUsd;
  const maxUsd = mock ? 0 : maxImages * PRICE.imageUsd + ttsUsd;
  const p = await updateProject((p) => {
    p.cost = {
      images: expectedImages,
      ttsCharacters,
      usd,
      maxUsd,
      notes: mock
        ? "Mock media: no image or voice calls, $0."
        : `${sheets} character sheets + ${shots} shots, ~1.5 attempts each (max ${MAX_RETRIES + 1}) at ~$${PRICE.imageUsd}/image, ${reviews} reviews, ${ttsCharacters} TTS characters. List-price estimate.`,
    };
    p.gates.cost = { approved: false };
    log(p, `Estimated cost: $${usd.toFixed(2)}.`);
  });
  return { cost: p.cost, next: computePlan(p).next_action };
}

export async function renderShots(input: { ids?: string[] }) {
  const p0 = await loadProject();
  if (!p0.gates.storyboard.approved || !p0.gates.cost.approved) throw new Error("Storyboard and cost must be approved first.");
  if (p0.characters.some((c) => c.states.some((s) => !s.sheet))) throw new Error("Draw the character sheets first (generate_character_sheets).");
  const ids = p0.shots.filter((s) => !s.image || input.ids?.includes(s.id)).map((s) => s.id);
  const results: { id: string; score: number; passed: boolean; attempts: number }[] = [];
  // Sequential on purpose: each shot can use the previous panel as a continuity reference.
  for (const id of ids) {
    const p = await loadProject();
    const idx = p.shots.findIndex((s) => s.id === id);
    const shot = p.shots[idx];
    const refNames: string[] = [];
    const refs: MediaFile[] = [];
    for (const ref of shot.characters.slice(0, 3)) {
      const [cid, sid = "default"] = ref.split(":");
      const c = p.characters.find((c) => c.id === cid);
      const st = c?.states.find((s) => s.id === sid) ?? c?.states.find((s) => s.id === "default");
      if (c && st?.sheet) {
        refs.push(await asFile(st.sheet));
        refNames.push(c.name + (sid !== "default" ? ` (${sid})` : ""));
      }
    }
    const prev = idx > 0 && !shot.sceneBreak ? p.shots[idx - 1].image : undefined;
    if (prev) refs.push(await asFile(prev));
    const r = await generateReviewed({
      label: shot.id,
      build: (notes) => shotPrompt(p, shot, refNames, !!prev, notes),
      refs,
      aspect: "9:16",
      rubric: `${SHOT_RUBRIC}\nCharacters in order of the reference images: ${refNames.join(", ") || "none"}.\nIntended panel: ${shot.visual} Camera: ${shot.camera}.`,
    });
    const rel = await writeProjectFile(`shots/${shot.id}-${Date.now()}.${ext(r.file.mime)}`, r.file.data);
    await updateProject((p) => {
      const s = p.shots.find((s) => s.id === id)!;
      Object.assign(s, { image: rel, review: r.review, attempts: r.attempts });
      p.video = undefined;
      log(p, `Rendered ${id}: score ${r.review.score} after ${r.attempts} attempt(s).`);
    });
    results.push({ id, score: r.review.score, passed: r.review.passed, attempts: r.attempts });
  }
  return { results, next: computePlan(await loadProject()).next_action };
}

export async function regenerateShot(input: { id: string; note: string }) {
  await updateProject((p) => {
    const s = p.shots.find((s) => s.id === input.id);
    if (!s) throw new Error(`Unknown shot ${input.id}`);
    s.visual = `${s.visual} (Director's note: ${input.note})`;
    s.image = undefined;
    p.video = undefined;
  });
  return renderShots({ ids: [input.id] });
}

export async function synthesizeVoices(input: { ids?: string[] }) {
  const provider = getProvider();
  const p0 = await updateProject((p) => {
    p.narratorVoice ??= provider.voices.narrator;
    p.characters.forEach((c, i) => (c.voice ??= provider.voices.pool[i % provider.voices.pool.length]));
  });
  const voiceOf = new Map(p0.characters.map((c) => [c.id, c.voice!]));
  const nameOf = new Map(p0.characters.map((c) => [c.id, c.name]));
  const ids = p0.shots.filter((s) => !s.audio || input.ids?.includes(s.id)).map((s) => s.id);
  const gap = 0.25;
  for (const id of ids) {
    const shot = (await loadProject()).shots.find((s) => s.id === id)!;
    const lines = [
      ...(shot.narration ? [{ voice: p0.narratorVoice!, text: shot.narration, label: shot.narration }] : []),
      ...shot.dialogue.map((d) => ({ voice: voiceOf.get(d.speaker) ?? p0.narratorVoice!, text: d.line, label: `${nameOf.get(d.speaker) ?? d.speaker}: ${d.line}` })),
    ];
    const pcm: Buffer[] = [];
    const cues: { start: number; end: number; text: string }[] = [];
    let t = 0.3;
    pcm.push(Buffer.alloc(Math.round(0.3 * 24000) * 2));
    for (const l of lines) {
      const { wav, durationSec } = await provider.speech({ text: l.text, voice: l.voice });
      pcm.push(wav.subarray(44), Buffer.alloc(Math.round(gap * 24000) * 2));
      cues.push({ start: t, end: t + durationSec, text: l.label });
      t += durationSec + gap;
    }
    const wav = pcmToWav(Buffer.concat(pcm), 24000);
    const rel = await writeProjectFile(`audio/${id}.wav`, wav);
    await updateProject((p) => {
      const s = p.shots.find((s) => s.id === id)!;
      Object.assign(s, { audio: rel, audioDurationSec: t, cues });
      p.video = undefined;
    });
  }
  const p = await updateProject((p) => log(p, `Voiced ${ids.length} shot(s).`));
  return { voiced: ids, voices: Object.fromEntries([["narrator", p.narratorVoice], ...p.characters.map((c) => [c.name, c.voice])]), next: computePlan(p).next_action };
}

export async function composeFinalVideo() {
  const p0 = await loadProject();
  const missing = p0.shots.filter((s) => !s.image || !s.audio).map((s) => s.id);
  if (missing.length) throw new Error(`Shots missing image or audio: ${missing.join(", ")}`);
  const result = await composeVideo(p0);
  const p = await updateProject((p) => {
    p.video = result.video;
    const credits = [...new Set(result.music.map((m) => m.credit))];
    const music = result.music.length ? `, music: ${result.music.map((m) => m.role).join(" > ")}. Music credits: ${credits.join("; ")}` : ", no music (no track found)";
    log(p, `Composed the video (${result.durationSec.toFixed(1)} s${result.subtitles ? ", subtitles burned in" : ", subtitles as .srt"}${music}).`);
  });
  return { video: p.video, durationSec: result.durationSec, subtitles: result.subtitles, music: result.music, next: computePlan(p).next_action };
}
