// Round 2: every shot of the current project through ONE video model (default Omni 1.2 Flash), in order,
// with continuity: the first frame is the storyboard image, or the last frame of the previous clip when the shot
// has none; the prompt names the previous and next shot. Clips are then concatenated into one video.
// Each request is sent once (no retries); a pre-flight guard refuses if the planned total exceeds MAX_USD.
// MODEL=gemini-omni-1.2-flash MAX_USD=10 pnpm tsx --env-file-if-exists=.env.local scripts/video-sequence.ts
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "the-ai-edge-final-project";
const BUCKET = process.env.GCS_BUCKET || "the-ai-edge-final-project-chapter2reel-data";
const DATA = path.resolve(process.env.DATA_DIR || "data", "projects", "current");
const MODEL = process.env.MODEL || "gemini-omni-1.2-flash";
const USD_PER_SEC = Number(process.env.USD_PER_SEC || 0.15); // round-1 estimate for Omni 1.2; check the real bill
const MAX_USD = Number(process.env.MAX_USD || 10);
const SECONDS = 8;
const STAMP = new Date().toISOString().replace(/[:.]/g, "-");
const OUT = path.resolve("data/video-sequence", STAMP);
const BASE = `https://aiplatform.googleapis.com/v1beta1/projects/${PROJECT}/locations/global/interactions`;

type Shot = { id: string; visual: string; camera: string; narration: string; image?: string | null;
  characters: string[]; dialogue: { speaker: string; line: string }[] };
type Character = { id: string; name: string; description?: string };
type Interaction = { id?: string; status?: string; usage?: unknown; steps?: { content?: { type: string; data?: string }[] }[] };

const token = async () => (await run("gcloud", ["auth", "application-default", "print-access-token"])).stdout.trim();

function buildPrompt(shots: Shot[], i: number, chars: Character[], fromStoryboard: boolean) {
  const s = shots[i];
  const name = (id: string) => chars.find((c) => c.id === id.split(":")[0])?.name ?? id;
  const lines = s.dialogue.map((d) => `${name(d.speaker)} says: "${d.line}"`).join("\n");
  const prev = shots[i - 1], next = shots[i + 1];
  return [
    `Anime-style animated shot ${i + 1} of ${shots.length} in one continuous scene, vertical 9:16.`,
    fromStoryboard
      ? "Start exactly from the provided first frame and keep every character's face, hair and outfit as drawn."
      : "The provided image is the last frame of the previous shot: continue directly from it with the same characters, outfits, lighting and location, then move into this shot.",
    "Keep characters, outfits, lighting, time of day and location consistent with the rest of the scene.",
    prev && `Previous shot (already happened): ${prev.visual}`,
    `This shot: ${s.visual}`,
    `Camera: ${s.camera}.`,
    lines && `Dialogue, spoken aloud with matching lip movement, in this order:\n${lines}`,
    s.narration && `Narrator voice-over (Ling Qi's inner voice, calm young woman, same voice in every shot): "${s.narration}"`,
    next && `Next shot (do not show it yet): ${next.visual}`,
    "Natural ambient sound for the scene. No on-screen text, no subtitles, no music.",
  ].filter(Boolean).join("\n");
}

async function upload(file: string, name: string) {
  const r = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`, {
    method: "POST", headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "image/jpeg" }, body: readFileSync(file),
  });
  if (!r.ok) throw new Error(`GCS upload ${r.status}: ${await r.text()}`);
  return `gs://${BUCKET}/${name}`;
}

async function omni(prompt: string, imageUri: string) {
  const headers = { Authorization: `Bearer ${await token()}`, "x-goog-user-project": PROJECT, "Content-Type": "application/json" };
  const r = await fetch(BASE, { method: "POST", headers, body: JSON.stringify({
    model: MODEL, background: true,
    input: [{ type: "text", text: prompt }, { type: "image", uri: imageUri, mime_type: "image/jpeg" }],
    response_format: [{ type: "video", aspect_ratio: "9:16", duration: `${SECONDS}s`, resolution: "720p", delivery: "inline" }],
    generation_config: { video_config: { task: "image_to_video" } },
  }) });
  let j = (await r.json()) as Interaction;
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j).slice(0, 600)}`);
  const t0 = Date.now();
  // Poll the same interaction; never resubmit.
  while (j.status !== "completed") {
    if (j.status === "failed" || j.status === "cancelled") throw new Error(`${j.status} ${JSON.stringify(j).slice(0, 600)}`);
    if (Date.now() - t0 > 15 * 60_000) throw new Error(`timed out (interaction ${j.id} left running)`);
    await new Promise((res) => setTimeout(res, 10_000));
    j = (await (await fetch(`${BASE}/${j.id}`, { headers: { ...headers, Authorization: `Bearer ${await token()}` } })).json()) as Interaction;
  }
  const v = j.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video" && c.data);
  if (!v?.data) throw new Error(`no inline video: ${JSON.stringify(j).slice(0, 600)}`);
  return { bytes: Buffer.from(v.data, "base64"), usage: j.usage };
}

async function main() {
  const p = JSON.parse(readFileSync(path.join(DATA, "project.json"), "utf8")) as { shots: Shot[]; characters: Character[] };
  const shots = process.env.SHOTS ? p.shots.filter((s) => process.env.SHOTS!.split(",").includes(s.id)) : p.shots;
  const planned = shots.length * SECONDS * USD_PER_SEC;
  console.log(`${MODEL}; shots ${shots.map((s) => s.id).join(",")}; planned ~$${planned.toFixed(2)} (cap $${MAX_USD})`);
  if (planned > MAX_USD) throw new Error(`Planned $${planned.toFixed(2)} exceeds MAX_USD=${MAX_USD}; refusing`);
  mkdirSync(OUT, { recursive: true });

  const rows: Record<string, unknown>[] = [];
  let lastFrame: string | undefined;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const fromStoryboard = !!s.image;
    let first = s.image ? path.join(DATA, s.image) : lastFrame;
    if (!first) { rows.push({ shot: s.id, ok: false, msg: "no storyboard image and no previous clip" }); continue; }
    if (first.endsWith(".png")) { const j = path.join(OUT, `${s.id}-first.jpg`); await run("ffmpeg", ["-y", "-i", first, j]); first = j; }
    const prompt = buildPrompt(shots, i, p.characters, fromStoryboard);
    const t0 = Date.now();
    try {
      const uri = await upload(first, `video-sequence/${STAMP}/${s.id}.jpg`);
      const { bytes, usage } = await omni(prompt, uri);
      const file = path.join(OUT, `${s.id}.mp4`);
      writeFileSync(file, bytes);
      lastFrame = path.join(OUT, `${s.id}-last.jpg`);
      await run("ffmpeg", ["-y", "-sseof", "-0.1", "-i", file, "-frames:v", "1", "-q:v", "2", lastFrame]);
      rows.push({ shot: s.id, ok: true, s: Math.round((Date.now() - t0) / 1000), usdEst: SECONDS * USD_PER_SEC, firstFrame: fromStoryboard ? "storyboard" : "previous clip", file, prompt, usage });
    } catch (e) {
      lastFrame = undefined;
      rows.push({ shot: s.id, ok: false, s: Math.round((Date.now() - t0) / 1000), msg: String((e as Error).message ?? e).slice(0, 600), prompt });
    }
    console.log(JSON.stringify({ ...rows.at(-1), prompt: undefined, usage: undefined, file: undefined }));
    writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ model: MODEL, rows }, null, 2));
  }

  const ok = rows.filter((r) => r.ok).map((r) => r.file as string);
  if (ok.length) {
    const n = ok.length;
    await run("ffmpeg", ["-y", ...ok.flatMap((f) => ["-i", f]), "-filter_complex",
      `${ok.map((_, i) => `[${i}:v][${i}:a]`).join("")}concat=n=${n}:v=1:a=1[v][a]`, "-map", "[v]", "-map", "[a]",
      "-c:v", "libx264", "-crf", "18", "-c:a", "aac", path.join(OUT, "sequence.mp4")]);
  }
  console.log(`ok ${ok.length}/${shots.length}; estimated spend $${(ok.length * SECONDS * USD_PER_SEC).toFixed(2)}; out: ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
