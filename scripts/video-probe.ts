// Round-1 video model comparison for replacing the Ken Burns render: ONE shot through each video model,
// storyboard image as the first frame, prompt from the shot's visual/camera/dialogue, 720p 9:16 8 s with audio.
// Each request is sent once (no retries); a pre-flight guard refuses if the planned total exceeds MAX_USD.
// Then each clip is scored by a cheap Gemini text model and a 3-frame contact sheet is written.
// SHOT=S05 MODELS=all MAX_USD=8 pnpm tsx --env-file-if-exists=.env.local scripts/video-probe.ts
import { GoogleGenAI, Modality } from "@google/genai";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "the-ai-edge-final-project";
const DATA = path.resolve(process.env.DATA_DIR || "data", "projects", "current");
const SHOT = process.env.SHOT || "S05";
const MAX_USD = Number(process.env.MAX_USD || 8);
const SECONDS = 8;
const OUT = path.resolve("data/video-probe", new Date().toISOString().replace(/[:.]/g, "-"));
const JUDGE = process.env.JUDGE_MODEL || "gemini-3.5-flash-lite";
const OMNI_IMAGE_URI = process.env.OMNI_IMAGE_URI;

// $/second at 720p with audio. Lite/Fast/Omni Flash from public reports (2026); Veo 3.1 and Omni 1.2 unconfirmed,
// priced high on purpose so the guard errs safe. Check the real bill afterwards.
const MODELS = [
  { id: "veo-3.1-lite-generate-001", kind: "veo", usdPerSec: 0.05 },
  { id: "veo-3.1-fast-generate-001", kind: "veo", usdPerSec: 0.1 },
  { id: "veo-3.1-generate-001", kind: "veo", usdPerSec: 0.4 },
  { id: "gemini-omni-flash-preview", kind: "omni", usdPerSec: 0.1 },
  { id: "gemini-omni-1.2-flash", kind: "omni", usdPerSec: 0.15 },
] as const;
type M = (typeof MODELS)[number];

const veoAi = new GoogleGenAI({ vertexai: true, project: PROJECT, location: "us-central1" });
const globalAi = new GoogleGenAI({ vertexai: true, project: PROJECT, location: "global" });

type Shot = { id: string; visual: string; camera: string; narration: string; image?: string;
  characters: string[]; dialogue: { speaker: string; line: string }[] };
type Character = { id: string; name: string; description?: string; states: { id: string; sheet?: string }[] };

function mime(p: string) { return p.endsWith(".png") ? "image/png" : "image/jpeg"; }

function buildPrompt(shot: Shot, chars: Character[]) {
  const name = (id: string) => chars.find((c) => c.id === id)?.name ?? id;
  const lines = shot.dialogue.map((d) => `${name(d.speaker)} says: "${d.line}"`).join("\n");
  return [
    "Anime-style animated shot, vertical 9:16. Start exactly from the provided first frame and keep every character's face, hair and outfit as drawn.",
    `Scene: ${shot.visual}`,
    `Camera: ${shot.camera}.`,
    lines && `Dialogue, spoken aloud with matching lip movement, in this order:\n${lines}`,
    shot.narration && `Narrator voice-over: "${shot.narration}"`,
    "Natural ambient sound for the scene. No on-screen text, no subtitles, no music.",
  ].filter(Boolean).join("\n");
}

async function veoQuotaOpen(): Promise<boolean> {
  const token = (await run("gcloud", ["auth", "application-default", "print-access-token"])).stdout.trim();
  const r = await fetch(`https://cloudquotas.googleapis.com/v1/projects/${PROJECT}/locations/global/quotaPreferences`, {
    headers: { Authorization: `Bearer ${token}`, "x-goog-user-project": PROJECT },
  });
  const prefs = ((await r.json()) as { quotaPreferences?: { name: string; quotaConfig: { grantedValue?: string } }[] }).quotaPreferences ?? [];
  const veo = prefs.filter((p) => p.name.includes("veo-3-1"));
  return veo.length === 0 || veo.every((p) => Number(p.quotaConfig.grantedValue ?? 0) > 0);
}

type Row = { model: string; ok: boolean; ms?: number; usdEst?: number; file?: string; status?: string | number; msg?: string; params: Record<string, unknown> };

async function runVeo(m: M, prompt: string, first: { data: string; mime: string }): Promise<Row> {
  const params = { durationSeconds: SECONDS, aspectRatio: "9:16", resolution: "720p", generateAudio: true, numberOfVideos: 1, firstFrame: true };
  const t0 = Date.now();
  try {
    let op = await veoAi.models.generateVideos({
      model: m.id,
      prompt,
      image: { imageBytes: first.data, mimeType: first.mime },
      config: { durationSeconds: SECONDS, aspectRatio: "9:16", resolution: "720p", generateAudio: true, numberOfVideos: 1 },
    });
    // Poll the same operation; never resubmit.
    while (!op.done) {
      if (Date.now() - t0 > 15 * 60_000) throw new Error("timed out after 15 min (operation left running)");
      await new Promise((r) => setTimeout(r, 10_000));
      op = await veoAi.operations.getVideosOperation({ operation: op });
    }
    if (op.error) return { model: m.id, ok: false, ms: Date.now() - t0, msg: JSON.stringify(op.error).slice(0, 500), params };
    const v = op.response?.generatedVideos?.[0]?.video;
    if (!v?.videoBytes) return { model: m.id, ok: false, ms: Date.now() - t0, msg: `no video bytes (filtered: ${JSON.stringify(op.response?.raiMediaFilteredReasons ?? [])})`, params };
    const file = path.join(OUT, `${m.id}.mp4`);
    writeFileSync(file, Buffer.from(v.videoBytes, "base64"));
    return { model: m.id, ok: true, ms: Date.now() - t0, usdEst: SECONDS * m.usdPerSec, file, params };
  } catch (e) {
    const err = e as { status?: number; message?: string };
    return { model: m.id, ok: false, ms: Date.now() - t0, status: err.status, msg: String(err.message ?? e).slice(0, 600), params };
  }
}

async function runOmni(m: M, prompt: string, first: { data: string; mime: string }): Promise<Row> {
  // Vertex Omni: v1beta1 interactions on global, async (background) then poll. The docs only show gs:// image
  // input, so OMNI_IMAGE_URI points at a copy of the storyboard frame in GCS.
  const params = { api: "v1beta1 interactions", task: "image_to_video", duration: `${SECONDS}s`, aspect_ratio: "9:16", resolution: "720p", delivery: "inline", image: OMNI_IMAGE_URI };
  const base = `https://aiplatform.googleapis.com/v1beta1/projects/${PROJECT}/locations/global/interactions`;
  const t0 = Date.now();
  try {
    if (!OMNI_IMAGE_URI) throw new Error("set OMNI_IMAGE_URI=gs://... for the storyboard frame");
    const token = (await run("gcloud", ["auth", "application-default", "print-access-token"])).stdout.trim();
    const headers = { Authorization: `Bearer ${token}`, "x-goog-user-project": PROJECT, "Content-Type": "application/json" };
    const r = await fetch(base, { method: "POST", headers, body: JSON.stringify({
      model: m.id,
      background: true,
      input: [
        { type: "text", text: prompt },
        { type: "image", uri: OMNI_IMAGE_URI, mime_type: first.mime },
      ],
      response_format: [{ type: "video", aspect_ratio: "9:16", duration: `${SECONDS}s`, resolution: "720p", delivery: "inline" }],
      generation_config: { video_config: { task: "image_to_video" } },
    }) });
    let j = (await r.json()) as Interaction;
    if (!r.ok) return { model: m.id, ok: false, ms: Date.now() - t0, status: r.status, msg: JSON.stringify(j).slice(0, 800), params };
    // Poll the same interaction; never resubmit.
    while (j.status !== "completed") {
      if (j.status === "failed" || j.status === "cancelled") return { model: m.id, ok: false, ms: Date.now() - t0, status: j.status, msg: JSON.stringify(j).slice(0, 800), params };
      if (Date.now() - t0 > 15 * 60_000) throw new Error(`timed out after 15 min (interaction ${j.id} left running)`);
      await new Promise((res) => setTimeout(res, 10_000));
      j = (await (await fetch(`${base}/${j.id}`, { headers })).json()) as Interaction;
    }
    const v = j.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video" && c.data);
    if (!v?.data) return { model: m.id, ok: false, ms: Date.now() - t0, msg: `no inline video: ${JSON.stringify(j).slice(0, 600)}`, params };
    const file = path.join(OUT, `${m.id}.mp4`);
    writeFileSync(file, Buffer.from(v.data, "base64"));
    return { model: m.id, ok: true, ms: Date.now() - t0, usdEst: SECONDS * m.usdPerSec, file, params, usage: j.usage } as Row;
  } catch (e) {
    const err = e as { status?: number; message?: string };
    return { model: m.id, ok: false, ms: Date.now() - t0, status: err.status, msg: String(err.message ?? e).slice(0, 600), params };
  }
}
type Interaction = { id?: string; status?: string; usage?: unknown; steps?: { type: string; content?: { type: string; data?: string; uri?: string }[] }[] };

const RUBRIC = `You are reviewing an 8-second anime shot generated from a storyboard frame. The first image is the storyboard frame, later images are character reference sheets, the video is the generated shot.
Score 1-10 each: character (faces/outfits match the references and stay stable), motion (natural, no warping or melting), lipsync (the right character speaks, mouth matches the lines), dialogue (lines spoken correctly and in order), audio (clear voices, fitting ambience, no garbage), camera (follows the requested camera move).
Return JSON: {"character":n,"motion":n,"lipsync":n,"dialogue":n,"audio":n,"camera":n,"notes":"one or two sentences"}`;

async function judge(file: string, refs: { data: string; mime: string }[], prompt: string) {
  const res = await globalAi.models.generateContent({
    model: JUDGE,
    contents: [{ role: "user", parts: [
      ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.data } })),
      { inlineData: { mimeType: "video/mp4", data: readFileSync(file).toString("base64") } },
      { text: `${RUBRIC}\n\nThe prompt the model was given:\n${prompt}` },
    ] }],
    config: { responseMimeType: "application/json", responseModalities: [Modality.TEXT], temperature: 0 },
  });
  try { return JSON.parse(res.text ?? "{}"); } catch { return { notes: res.text }; }
}

async function probe(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file]);
  const j = JSON.parse(stdout) as { streams: { codec_type: string; width?: number; height?: number }[]; format: { duration: string } };
  const v = j.streams.find((s) => s.codec_type === "video");
  return { durationSec: Number(j.format.duration), width: v?.width, height: v?.height, hasAudio: j.streams.some((s) => s.codec_type === "audio") };
}

async function contactSheet(file: string, dur: number) {
  const png = file.replace(/\.mp4$/, "-sheet.png");
  const ts = [0.1, 0.5, 0.9].map((f) => (dur * f).toFixed(2));
  const frames = await Promise.all(ts.map(async (t, i) => {
    const f = file.replace(/\.mp4$/, `-f${i}.png`);
    await run("ffmpeg", ["-y", "-ss", t, "-i", file, "-frames:v", "1", "-vf", "scale=360:-2", f]);
    return f;
  }));
  await run("ffmpeg", ["-y", ...frames.flatMap((f) => ["-i", f]), "-filter_complex", "hstack=inputs=3", png]);
  return png;
}

async function main() {
  const p = JSON.parse(readFileSync(path.join(DATA, "project.json"), "utf8")) as { shots: Shot[]; characters: Character[] };
  const shot = p.shots.find((s) => s.id === SHOT);
  if (!shot?.image) throw new Error(`Shot ${SHOT} not found or has no storyboard image`);
  const wanted = process.env.MODELS && process.env.MODELS !== "all" ? process.env.MODELS.split(",") : MODELS.map((m) => m.id);
  let models: M[] = MODELS.filter((m) => wanted.includes(m.id));

  const veoOpen = await veoQuotaOpen();
  if (!veoOpen) { console.log("Veo quota still 0 (apply infra commit 1f851dd first); skipping Veo."); models = models.filter((m) => m.kind !== "veo"); }

  const planned = models.reduce((a, m) => a + SECONDS * m.usdPerSec, 0);
  console.log(`Shot ${SHOT}; models: ${models.map((m) => m.id).join(", ")}; planned ~$${planned.toFixed(2)} (cap $${MAX_USD})`);
  if (planned > MAX_USD) throw new Error(`Planned $${planned.toFixed(2)} exceeds MAX_USD=${MAX_USD}; refusing`);

  mkdirSync(OUT, { recursive: true });
  const first = { data: readFileSync(path.join(DATA, shot.image)).toString("base64"), mime: mime(shot.image) };
  const refs = [first];
  for (const ref of shot.characters) {
    const [cid, sid = "default"] = ref.split(":");
    const c = p.characters.find((c) => c.id === cid);
    const st = c?.states.find((s) => s.id === sid) ?? c?.states.find((s) => s.id === "default");
    if (st?.sheet) refs.push({ data: readFileSync(path.join(DATA, st.sheet)).toString("base64"), mime: mime(st.sheet) });
  }
  const prompt = buildPrompt(shot, p.characters);
  writeFileSync(path.join(OUT, "prompt.txt"), prompt);

  // All models in parallel: they are different quotas, and each request is sent exactly once.
  const rows = await Promise.all(models.map((m) => (m.kind === "veo" ? runVeo(m, prompt, first) : runOmni(m, prompt, first))));

  const results = [];
  for (const r of rows) {
    if (!r.ok || !r.file) { results.push(r); continue; }
    const meta = await probe(r.file);
    const sheet = await contactSheet(r.file, meta.durationSec).catch((e) => `contact sheet failed: ${e}`);
    const scores = await judge(r.file, refs, prompt).catch((e) => ({ error: String(e).slice(0, 300) }));
    results.push({ ...r, ...meta, sheet, scores });
  }
  writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ shot: SHOT, prompt, planned, results }, null, 2));
  const spent = results.reduce((a, r) => a + (r.ok ? r.usdEst ?? 0 : 0), 0);
  for (const r of results) console.log(JSON.stringify({ model: r.model, ok: r.ok, s: r.ms && Math.round(r.ms / 1000), usd: r.usdEst, status: r.status, msg: r.msg?.slice(0, 200), scores: (r as { scores?: unknown }).scores }));
  console.log(`estimated spend $${spent.toFixed(2)}; out: ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
