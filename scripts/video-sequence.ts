// Generate shots of the current project through ONE video model (default Omni 1.2 Flash), in order, then concat.
// Continuity comes from references, not chaining: each request gets the storyboard image as the first frame plus the
// character sheets of everyone on screen, and a prompt with fixed character looks, who is on and off screen, the
// previous and next shot, and "one continuous shot". Clip length follows the lines (Omni 1.2 accepts 3-15 s).
// Narration is NOT voiced by the video model (it moved lips for it): it comes from the app's TTS in one narrator voice,
// mixed in after the dialogue. Dialogue timing for subtitles comes from a local whisper pass on each clip.
// Each request is sent once (one retry only on 429, after 60 s); a pre-flight guard refuses if the plan exceeds CAP.
// DRY=1 prints shots, durations, prompts and cost without calling anything.
// SHOTS=S03,S04,S06 OVERRIDES=path/to/overrides.json CAP=5 pnpm tsx --env-file-if-exists=.env.local scripts/video-sequence.ts
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getProvider } from "../lib/providers";

const run = promisify(execFile);
const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "the-ai-edge-final-project";
const BUCKET = process.env.GCS_BUCKET || "the-ai-edge-final-project-chapter2reel-data";
const DATA = path.resolve(process.env.DATA_DIR || "data", "projects", "current");
const MODEL = process.env.MODEL || "gemini-omni-1.2-flash";
const USD_PER_SEC = Number(process.env.USD_PER_SEC || 0.15); // round-1 estimate for Omni 1.2; check the real bill
const CAP = Number(process.env.CAP || 5);
const DRY = !!process.env.DRY;
// "refs": storyboard + sheets in one request, roles stated in the prompt (no task field, as the Omni docs advise).
// "first": image_to_video with the storyboard only. REF_MODE=auto tries refs and falls back to first on a 400.
let refMode = (process.env.REF_MODE || "auto") as "auto" | "refs" | "first";
const STAMP = new Date().toISOString().replace(/[:.]/g, "-");
const OUT = path.resolve("data/video-sequence", STAMP);
const BASE = `https://aiplatform.googleapis.com/v1beta1/projects/${PROJECT}/locations/global/interactions`;

type Line = { speaker: string; line: string };
type Shot = { id: string; scene?: string; visual: string; camera: string; narration: string; image?: string | null;
  characters: string[]; dialogue: Line[]; durationSec?: number };
type Character = { id: string; name: string; states: { id: string; sheet?: string }[] };
type Interaction = { id?: string; status?: string; usage?: unknown; steps?: { content?: { type: string; data?: string }[] }[] };
type Img = { file: string; role: string };

// Fixed looks taken from the character sheets, repeated in every prompt so the model cannot drift.
const LOOKS: Record<string, string> = {
  "ling-qi": "Ling Qi: young woman, long messy BLACK hair (never blue) with a hairpin, black rectangular GLASSES always on, blue eyes; clear young female voice",
  "ling-qi:ragged-outfit": "wearing a torn brown ragged shirt and trousers, worn leather satchel",
  "ling-qi:default": "wearing a gray layered disciple robe with a dark gray sash, worn leather satchel across the body",
  "dong-fu": "Dong Fu (the carriage driver): DARK NAVY-BLUE long robe, black fingerless gloves, wide straw hat hung with paper talisman strips that hide his face; deep male voice",
};

const token = async () => (await run("gcloud", ["auth", "application-default", "print-access-token"])).stdout.trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

// Dialogue at ~3.2 words/s (measured on round-1 clips) + 0.3 s between lines, after 1 s of lead-in action.
// The TTS narration starts 0.4 s after the dialogue and the clip ends 0.5 s after it. Omni 1.2 takes 3-15 s.
export function timing(s: Shot, narrSec: number) {
  const dialogue = s.dialogue.reduce((a, d) => a + words(d.line) / 3.2 + 0.3, 0);
  const narrAt = 1 + dialogue + (s.dialogue.length ? 0.4 : 0);
  const end = s.narration ? narrAt + narrSec : 1 + dialogue;
  return { seconds: Math.min(15, Math.max(4, Math.ceil(end + 0.5))), narrAt };
}

function looksFor(ref: string) {
  const [cid, sid = "default"] = ref.split(":");
  return [LOOKS[cid], LOOKS[`${cid}:${sid}`]].filter(Boolean).join(", ");
}

export function buildPrompt(shots: Shot[], i: number, chars: Character[], imgs: Img[]) {
  const s = shots[i];
  const name = (id: string) => chars.find((c) => c.id === id.split(":")[0])?.name ?? id;
  const on = s.characters.map((c) => c.split(":")[0]);
  const off = [...new Set(s.dialogue.map((d) => d.speaker).filter((sp) => !on.includes(sp)))];
  const lines = s.dialogue.map((d) => on.includes(d.speaker)
    ? `${name(d.speaker)} (on screen, lips move) says: "${d.line}"`
    : `${name(d.speaker)} (OFF SCREEN, heard only, never shown) says: "${d.line}" While he speaks, ${on.map(name).join(" and ")} keeps the mouth CLOSED and just listens.`).join("\n");
  const prev = shots.find((x) => x.id === `S${String(Number(s.id.slice(1)) - 1).padStart(2, "0")}`);
  const next = shots.find((x) => x.id === `S${String(Number(s.id.slice(1)) + 1).padStart(2, "0")}`);
  return [
    `Anime-style animated shot ${s.id}, vertical 9:16, part of one continuous scene.`,
    imgs.map((m, k) => `Image ${k + 1}: ${m.role}.`).join(" "),
    "ONE continuous shot with no cuts, no scene changes and no new locations inside the clip.",
    `On screen: ${on.map(name).join(", ") || "nobody"}.${off.length ? ` Off screen (heard only, never shown): ${off.map(name).join(", ")}.` : ""} Only the characters listed on screen appear. No other people, no faces in the window or background.`,
    `Character looks, never change them:\n${[...s.characters.map(looksFor), ...off.map((o) => LOOKS[o]).filter(Boolean)].map((l) => `- ${l}`).join("\n")}`,
    prev && `Previous shot (already happened): ${prev.visual}`,
    `This shot: ${s.visual}`,
    `Camera: ${s.camera}.`,
    lines && `Dialogue, in this order:\n${lines}`,
    s.narration && (lines
      ? "After the dialogue, the rest of the clip is quiet: nobody speaks, all mouths stay closed, ambience only (a voice-over is added later)."
      : "Nobody speaks in this shot: no voices at all, all mouths closed, only ambience and sound effects (a voice-over is added later)."),
    next && `Next shot (do not show it): ${next.visual}`,
    lines && "Speak the lines continuously in order with no silent pauses longer than 0.5 s; every line must be fully spoken before the clip ends.",
    "Natural ambient sound. No on-screen text, no subtitles, no music.",
  ].filter(Boolean).join("\n");
}

async function upload(file: string, name: string) {
  const mime = file.endsWith(".png") ? "image/png" : "image/jpeg";
  const r = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`, {
    method: "POST", headers: { Authorization: `Bearer ${await token()}`, "Content-Type": mime }, body: readFileSync(file),
  });
  if (!r.ok) throw new Error(`GCS upload ${r.status}: ${await r.text()}`);
  return { uri: `gs://${BUCKET}/${name}`, mime };
}

class Fatal extends Error {}

async function omni(prompt: string, images: { uri: string; mime: string }[], seconds: number, mode: "refs" | "first") {
  const headers = async () => ({ Authorization: `Bearer ${await token()}`, "x-goog-user-project": PROJECT, "Content-Type": "application/json" });
  const body = JSON.stringify({
    model: MODEL, background: true,
    input: [{ type: "text", text: prompt }, ...(mode === "first" ? images.slice(0, 1) : images).map((m) => ({ type: "image", uri: m.uri, mime_type: m.mime }))],
    response_format: [{ type: "video", aspect_ratio: "9:16", duration: `${seconds}s`, resolution: "720p", delivery: "inline" }],
    ...(mode === "first" ? { generation_config: { video_config: { task: "image_to_video" } } } : {}),
  });
  let r = await fetch(BASE, { method: "POST", headers: await headers(), body });
  if (r.status === 429) { console.log("429, waiting 60 s once"); await new Promise((res) => setTimeout(res, 60_000)); r = await fetch(BASE, { method: "POST", headers: await headers(), body }); }
  let j = (await r.json()) as Interaction;
  if (!r.ok) {
    const msg = `${r.status} ${JSON.stringify(j).slice(0, 600)}`;
    if (r.status === 429 || r.status === 403 || /billing|quota/i.test(msg)) throw new Fatal(msg);
    throw Object.assign(new Error(msg), { status: r.status });
  }
  const t0 = Date.now();
  // Poll the same interaction; never resubmit.
  while (j.status !== "completed") {
    if (j.status === "failed" || j.status === "cancelled") throw new Error(`${j.status} ${JSON.stringify(j).slice(0, 600)}`);
    if (Date.now() - t0 > 15 * 60_000) throw new Error(`timed out (interaction ${j.id} left running)`);
    await new Promise((res) => setTimeout(res, 10_000));
    j = (await (await fetch(`${BASE}/${j.id}`, { headers: await headers() })).json()) as Interaction;
  }
  const v = j.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video" && c.data);
  if (!v?.data) throw new Error(`no inline video: ${JSON.stringify(j).slice(0, 600)}`);
  return { bytes: Buffer.from(v.data, "base64"), usage: j.usage };
}

async function main() {
  const p = JSON.parse(readFileSync(path.join(DATA, "project.json"), "utf8")) as { shots: Shot[]; characters: Character[] };
  // Overrides (e.g. a regenerated storyboard image or corrected visual text) live outside project.json.
  const ov = process.env.OVERRIDES ? JSON.parse(readFileSync(process.env.OVERRIDES, "utf8")) as Record<string, Partial<Shot>> : {};
  const all = p.shots.map((s) => ({ ...s, ...ov[s.id] }));
  const shots = process.env.SHOTS ? all.filter((s) => process.env.SHOTS!.split(",").includes(s.id)) : all;
  // TTS narration first (cents): its length sets the clip length. DRY estimates it at 2.6 words/s instead.
  if (!DRY) mkdirSync(path.join(OUT, "narration"), { recursive: true });
  const voice = (p as { narratorVoice?: string }).narratorVoice || "Charon";
  const narr: Record<string, { file?: string; sec: number }> = {};
  for (const s of shots.filter((s) => s.narration)) {
    if (DRY) { narr[s.id] = { sec: words(s.narration) / 2.6 }; continue; }
    const { wav, durationSec } = await getProvider().speech({ text: s.narration, voice });
    const file = path.join(OUT, "narration", `${s.id}.wav`);
    writeFileSync(file, wav);
    narr[s.id] = { file, sec: durationSec };
  }
  const tm = Object.fromEntries(shots.map((s) => [s.id, timing(s, narr[s.id]?.sec ?? 0)]));
  const secs = Object.fromEntries(shots.map((s) => [s.id, tm[s.id].seconds]));
  const planned = shots.reduce((a, s) => a + secs[s.id] * USD_PER_SEC, 0);
  const sheet = (ref: string) => {
    const [cid, sid = "default"] = ref.split(":");
    const c = p.characters.find((c) => c.id === cid);
    const st = c?.states.find((x) => x.id === sid) ?? c?.states.find((x) => x.id === "default");
    return st?.sheet && { file: path.join(DATA, st.sheet), role: `character reference sheet for ${c!.name} (front, side, back), for looks only, not a frame` };
  };
  const plan = shots.map((s, i) => {
    const imgs: Img[] = [
      ...(s.image ? [{ file: path.isAbsolute(s.image) ? s.image : path.join(DATA, s.image), role: "the FIRST FRAME of the video; start exactly from it" }] : []),
      ...s.characters.map(sheet).filter((x): x is Img => !!x),
    ];
    return { s, imgs, prompt: buildPrompt(all, all.indexOf(s), p.characters, imgs) };
  });

  console.log(`${MODEL}; shots ${shots.map((s) => `${s.id}=${secs[s.id]}s`).join(", ")}; planned ~$${planned.toFixed(2)} (cap $${CAP})`);
  if (DRY) { for (const x of plan) console.log(`\n== ${x.s.id} (${secs[x.s.id]}s) images: ${x.imgs.map((m) => path.basename(m.file)).join(", ")}\n${x.prompt}`); return; }
  if (planned > CAP) throw new Error(`Planned $${planned.toFixed(2)} exceeds CAP=${CAP}; refusing`);

  const rows: Record<string, unknown>[] = [];
  for (const { s, imgs, prompt } of plan) {
    const t0 = Date.now();
    try {
      if (!imgs.length) throw new Error("no storyboard image and no character sheet");
      const up = await Promise.all(imgs.map((m, k) => upload(m.file, `video-sequence/${STAMP}/${s.id}-${k}${path.extname(m.file)}`)));
      let mode: "refs" | "first" = refMode === "first" ? "first" : "refs";
      let res;
      try { res = await omni(prompt, up, secs[s.id], mode); }
      catch (e) {
        // A 400 on the combined request costs nothing; fall back once to first-frame-only and keep that mode.
        if (refMode !== "auto" || (e as { status?: number }).status !== 400) throw e;
        console.log(`refs mode refused (${String((e as Error).message).slice(0, 160)}); using first-frame only`);
        refMode = "first"; mode = "first";
        res = await omni(prompt, up, secs[s.id], mode);
      }
      if (refMode === "auto") refMode = mode;
      const file = path.join(OUT, `${s.id}.mp4`);
      writeFileSync(file, res.bytes);
      rows.push({ shot: s.id, ok: true, s: Math.round((Date.now() - t0) / 1000), seconds: secs[s.id], usdEst: secs[s.id] * USD_PER_SEC, mode, images: imgs.map((m) => path.basename(m.file)), file, prompt, usage: res.usage });
    } catch (e) {
      rows.push({ shot: s.id, ok: false, s: Math.round((Date.now() - t0) / 1000), msg: String((e as Error).message ?? e).slice(0, 600), prompt });
      if (e instanceof Fatal) { console.log("billing/quota error; stopping"); break; }
    }
    console.log(JSON.stringify({ ...rows.at(-1), prompt: undefined, usage: undefined, file: undefined }));
    writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ model: MODEL, rows }, null, 2));
  }

  const spent = rows.reduce((a, r) => a + (r.ok ? (r.usdEst as number) : 0), 0);
  const done = rows.filter((r) => r.ok) as { shot: string; file: string }[];
  if (done.length) await compose(done, shots, narr, tm);
  console.log(`ok ${done.length}/${shots.length}; estimated spend $${spent.toFixed(2)}; out: ${OUT}`);
}

const srtTime = (t: number) => new Date(Math.max(0, t) * 1000).toISOString().slice(11, 23).replace(".", ",");

// Mix each clip's audio (dialogue + ambience) with its TTS narration at narrAt, concat, and burn subtitles:
// dialogue from a local whisper pass on the clip (exact timing, free), narration split by sentence over its TTS length.
async function compose(done: { shot: string; file: string }[], shots: Shot[], narr: Record<string, { file?: string; sec: number }>,
  tm: Record<string, { narrAt: number }>) {
  const mixed: string[] = [];
  const srt: string[] = [];
  const cue = (a: number, b: number, text: string) => srt.push(`${srt.length + 1}\n${srtTime(a)} --> ${srtTime(b)}\n${text}\n`);
  let t0 = 0;
  for (const { shot, file } of done) {
    const s = shots.find((x) => x.id === shot)!;
    const out = path.join(OUT, `${shot}-mix.mp4`);
    const n = narr[shot];
    if (n?.file) {
      const ms = Math.round(tm[shot].narrAt * 1000);
      // If the narration runs past the clip (15 s cap), hold the last frame until it ends.
      const clipSec = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).stdout);
      const hold = Math.max(0, tm[shot].narrAt + n.sec + 0.4 - clipSec).toFixed(2);
      await run("ffmpeg", ["-y", "-i", file, "-i", n.file, "-filter_complex",
        `[0:v]tpad=stop_mode=clone:stop_duration=${hold}[v];[1:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms},volume=1.6[n];[0:a]aresample=48000,aformat=channel_layouts=stereo,apad[c];[c][n]amix=inputs=2:duration=shortest:normalize=0[a]`,
        "-map", "[v]", "-map", "[a]", "-shortest", "-c:v", "libx264", "-crf", "18", "-c:a", "aac", out]);
    } else {
      await run("ffmpeg", ["-y", "-i", file, "-af", "aresample=48000,aformat=channel_layouts=stereo", "-c:v", "copy", "-c:a", "aac", out]);
    }
    mixed.push(out);
    const dur = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out])).stdout);
    if (s.dialogue.length) {
      try {
        await run("mlx_whisper", [file, "--model", "mlx-community/whisper-large-v3-turbo", "--language", "en", "--output-format", "json", "--output-dir", OUT], { maxBuffer: 1 << 24 });
        const segs = (JSON.parse(readFileSync(path.join(OUT, `${shot}.json`), "utf8")) as { segments: { start: number; end: number; text: string; no_speech_prob: number }[] }).segments;
        for (const g of segs.filter((g) => g.no_speech_prob < 0.6)) cue(t0 + g.start, t0 + g.end, g.text.trim());
      } catch (e) { console.log(`whisper failed on ${shot}: ${String(e).slice(0, 200)}`); }
    }
    if (n) {
      const parts = (s.narration.match(/[^.!?]+[.!?]*/g) ?? [s.narration]).map((x) => x.trim()).filter(Boolean);
      const total = parts.reduce((a, x) => a + words(x), 0);
      let at = t0 + tm[shot].narrAt;
      for (const x of parts) { const len = (n.sec * words(x)) / total; cue(at, at + len, x); at += len; }
    }
    t0 += dur;
  }
  const seq = path.join(OUT, "sequence.mp4");
  await run("ffmpeg", ["-y", ...mixed.flatMap((f) => ["-i", f]), "-filter_complex",
    `${mixed.map((_, i) => `[${i}:v][${i}:a]`).join("")}concat=n=${mixed.length}:v=1:a=1[v][a]`, "-map", "[v]", "-map", "[a]",
    "-c:v", "libx264", "-crf", "18", "-c:a", "aac", seq]);
  // Run ffmpeg inside OUT with relative names: the subtitles filter path breaks on spaces and colons.
  writeFileSync(path.join(OUT, "subtitles.srt"), srt.join("\n"));
  const style = "FontName=Arial,FontSize=11,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=40,Alignment=2";
  await run("ffmpeg", ["-y", "-i", "sequence.mp4", "-vf", `subtitles=subtitles.srt:force_style='${style}'`,
    "-c:v", "libx264", "-crf", "18", "-c:a", "copy", "-movflags", "+faststart", "episode.mp4"], { cwd: OUT });
  console.log(`episode: ${path.join(OUT, "episode.mp4")} (${srt.length} subtitle cues)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
