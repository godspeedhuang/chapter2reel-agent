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
import { rewriteNotes, runChecks, shotSeconds } from "../adapt/checks";
import { type GenrePreset, PRESETS, getPreset, guessPreset } from "../presets";
import { SHEET_RUBRIC, SHOT_RUBRIC, beatSheetPrompt, charactersPrompt, sheetPrompt, shotPrompt, storyboardPrompt } from "./prompts";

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

const BeatSheetOut = z.object({
  candidates: z.array(z.object({ moment: z.string(), quote: z.string(), intensity: z.number() })).min(1).max(10),
  episodes: z
    .array(z.object({ n: z.number(), title: z.string(), hook: z.string(), cliffhanger: z.string(), covers: z.string() }))
    .min(1)
    .max(4),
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
    .min(3)
    .max(8),
  adaptationLog: z
    .array(
      z.object({
        op: z.enum(["find-hook", "front-load", "externalize", "compress", "amplify", "cut-at-peak"]),
        what: z.string(),
        why: z.string(),
        source: z.string(),
      }),
    )
    .max(12),
});

const ShotsOut = z.object({
  shots: z
    .array(
      z.object({
        id: z.string(),
        beatId: z.string(),
        scene: z.string(),
        visual: z.string(),
        camera: z.string(),
        narration: z.string(),
        dialogue: z.array(z.object({ speaker: z.string(), line: z.string() })),
        characters: z.array(z.string()),
        tags: z.array(z.enum(["reaction", "ui-overlay", "before-after", "reverse-shot", "silence", "flashback"])),
        overlay: z.string(),
        sceneBreak: z.boolean(),
        durationSec: z.number(),
      }),
    )
    .min(3)
    .max(14),
});

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => s.length > 40);

function mockBeats(p: Project, preset: GenrePreset) {
  const sentences = sentencesOf(p.chapter!.text);
  const pick = (i: number) => sentences[Math.min(sentences.length - 1, Math.floor((i * sentences.length) / preset.beatTemplate.length))] ?? "";
  const quote = (s: string) => s.split(/\s+/).slice(0, 12).join(" ");
  const curve = [8, 4, 6, 9, 9, 7, 8];
  return {
    candidates: [{ moment: "(mock) strongest moment", quote: quote(pick(3)), intensity: 9 }],
    episodes: [{ n: 1, title: "(mock) Episode 1", hook: "(mock) hook", cliffhanger: "(mock) cliffhanger", covers: "first half" }],
    beats: preset.beatTemplate.map((b, i) => ({
      fn: b.fn,
      purpose: `(mock) ${b.purpose}`,
      intensity: curve[i] ?? 6,
      sourceQuote: quote(pick(i === 0 ? 3 : i)),
      invented: false,
      musicRole: b.music,
      targetSec: 12,
    })),
    adaptationLog: [{ op: "front-load" as const, what: "(mock) moved the strongest moment to the start", why: "hook in 3 seconds", source: "" }],
  };
}

function mockShots(p: Project, beats: Beat[], n: number) {
  const sentences = sentencesOf(p.chapter!.text);
  const step = Math.max(1, Math.floor(sentences.length / n));
  const lead = p.characters[0]?.id;
  const tagFor = (b?: Beat): ShotTag[] => (b?.fn === "payoff" ? ["reaction", "ui-overlay", "before-after", "silence", "reverse-shot"] : []);
  return {
    shots: Array.from({ length: n }, (_, i) => {
      const b = beats[Math.min(beats.length - 1, Math.floor((i * beats.length) / n))];
      const line = sentences[i * step] ?? "";
      return {
        id: `S${String(i + 1).padStart(2, "0")}`,
        beatId: b.id,
        scene: i < n / 2 ? "Carriage interior" : "Mountain sect gate",
        visual: `(mock) ${line.slice(0, 140) || "A quiet moment."}`,
        camera: i % 2 ? "medium shot, slow push in" : "wide shot, slow pan right",
        narration: i % 3 === 0 ? line.split(/\s+/).slice(0, 8).join(" ") : "",
        dialogue: lead ? [{ speaker: lead, line: line.split(/\s+/).slice(0, 18).join(" ") }] : [],
        characters: lead ? [lead] : [],
        tags: tagFor(b),
        overlay: b.fn === "payoff" ? "[Breakthrough: 1 / 9]" : "",
        sceneBreak: i === Math.ceil(n / 2),
        durationSec: 6,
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

/** One adaptation pass: beat sheet, then shots, then code checks. */
async function draftStoryboard(p0: Project, preset: GenrePreset, n: number, notes: string[]) {
  const provider = getProvider();
  const sheet = await provider.json({ task: "write_beat_sheet", prompt: beatSheetPrompt(p0, preset, notes), schema: BeatSheetOut, mock: () => mockBeats(p0, preset) });
  const beats: Beat[] = sheet.beats.map((b, i) => ({ ...b, id: `B${i + 1}`, intensity: Math.min(10, Math.max(0, Math.round(b.intensity))) }));
  const out = await provider.json({ task: "write_storyboard", prompt: storyboardPrompt(p0, preset, beats, n, notes), schema: ShotsOut, mock: () => mockShots(p0, beats, n) });
  const known = new Map(p0.characters.map((c) => [c.id, new Set(c.states.map((s) => s.id))]));
  const valid = (ref: string) => {
    const [id, st] = ref.split(":");
    return known.has(id) && (!st || known.get(id)!.has(st));
  };
  const shots = out.shots.map((s, i): Shot => {
    const shot: Shot = {
      ...s,
      id: `S${String(i + 1).padStart(2, "0")}`,
      characters: s.characters.filter(valid),
      dialogue: s.dialogue.filter((d) => known.has(d.speaker)),
      overlay: s.overlay.trim() || undefined,
      sceneBreak: i === 0 ? true : s.sceneBreak,
      durationSec: 0,
    };
    // Duration follows the words, not the model's guess.
    shot.durationSec = Math.round(Math.min(10, Math.max(3, shotSeconds(shot))) * 10) / 10;
    return shot;
  });
  const { checks, estSec } = runChecks(beats, shots, preset, p0.chapter!.text);
  return { sheet, beats, shots, checks, estSec };
}

export async function writeStoryboard(input: { targetShots?: number; note?: string }) {
  const p0 = await loadProject();
  if (!p0.chapter || p0.characters.length === 0) throw new Error("Need a chapter and characters first.");
  const preset = getPreset(p0.presetId) ?? guessPreset(p0.chapter.text);
  const n = Math.min(12, Math.max(4, input.targetShots ?? 8));
  const base = input.note ? [`Editor's note: ${input.note}`] : [];
  let draft = await draftStoryboard(p0, preset, n, base);
  let rewrites = 0;
  const failed = rewriteNotes(draft.checks);
  if (failed.length) {
    // One rewrite at most, with the failed checks as notes. Keep whichever draft passes more hard checks.
    const second = await draftStoryboard(p0, preset, n, [...base, ...failed]);
    rewrites = 1;
    if (rewriteNotes(second.checks).length <= failed.length) draft = second;
  }
  const p = await updateProject((p) => {
    p.presetId = preset.id;
    p.adaptation = { episodes: draft.sheet.episodes, beats: draft.beats, log: draft.sheet.adaptationLog.map((l) => ({ ...l, source: l.source || undefined })), checks: draft.checks, estSec: draft.estSec };
    p.shots = draft.shots;
    p.gates.storyboard = { approved: false };
    p.gates.cost = { approved: false };
    p.cost = undefined;
    p.video = undefined;
    const passed = draft.checks.filter((c) => c.passed).length;
    log(p, `Adapted the chapter (${preset.name}): ${draft.sheet.episodes.length} episode(s) planned, ${draft.beats.length} beats and ${p.shots.length} shots for episode 1, ${passed}/${draft.checks.length} checks passed${rewrites ? " after 1 rewrite" : ""}.`);
  });
  return {
    preset: preset.id,
    episodes: p.adaptation!.episodes.map((e) => ({ n: e.n, title: e.title, hook: e.hook, cliffhanger: e.cliffhanger })),
    beats: p.adaptation!.beats.map((b) => ({ id: b.id, fn: b.fn, intensity: b.intensity, invented: b.invented, purpose: b.purpose })),
    adaptationLog: p.adaptation!.log,
    failedChecks: p.adaptation!.checks.filter((c) => !c.passed).map((c) => `${c.id}: ${c.detail}`),
    estSec: Math.round(p.adaptation!.estSec),
    shots: p.shots.map((s) => ({ id: s.id, beat: s.beatId, scene: s.scene, narration: s.narration, dialogue: s.dialogue.length, overlay: s.overlay })),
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
    const music = result.music.length ? `, music: ${result.music.map((m) => m.role).join(" > ")}` : ", no music (bgm library empty)";
    log(p, `Composed the video (${result.durationSec.toFixed(1)} s${result.subtitles ? ", subtitles burned in" : ", subtitles as .srt"}${music}).`);
  });
  return { video: p.video, durationSec: result.durationSec, subtitles: result.subtitles, music: result.music, next: computePlan(p).next_action };
}
