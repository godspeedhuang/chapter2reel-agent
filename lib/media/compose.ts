import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { projectDir, resolveInProject } from "../store";
import type { Project } from "../types";

// FFmpeg runs with fixed arguments built from the storyboard. The agent never writes commands.

const run = promisify(execFile);
const W = 1080;
const H = 1920;
const FPS = 30;

let ffmpegBin: string | undefined;

async function ffmpeg(): Promise<string> {
  if (ffmpegBin) return ffmpegBin;
  const candidates = [process.env.FFMPEG_PATH, "ffmpeg"];
  try {
    const req = createRequire(import.meta.url);
    candidates.push(req("ffmpeg-static") as string);
  } catch {
    /* optional dependency */
  }
  for (const c of candidates) {
    if (!c) continue;
    try {
      await run(c, ["-version"]);
      ffmpegBin = c;
      return c;
    } catch {
      /* try next */
    }
  }
  throw new Error("ffmpeg not found. Install it (brew install ffmpeg) or set FFMPEG_PATH.");
}

function srtTime(t: number) {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

/** Ken Burns: slow zoom in on even shots, slow pan on odd shots. */
function kenBurns(i: number, frames: number) {
  const zoom = i % 2 === 0 ? `1+0.10*on/${frames}` : "1.10";
  const x = i % 2 === 0 ? "iw/2-(iw/zoom/2)" : `(iw-iw/zoom)*on/${frames}`;
  const y = "ih/2-(ih/zoom/2)";
  return `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='${zoom}':x='${x}':y='${y}':d=1:s=${W}x${H}:fps=${FPS},format=yuv420p`;
}

export async function composeVideo(p: Project) {
  const bin = await ffmpeg();
  const work = path.join(projectDir(), "render");
  await fs.rm(work, { recursive: true, force: true });
  await fs.mkdir(work, { recursive: true });

  const clips: string[] = [];
  const srt: string[] = [];
  let t0 = 0;
  for (const [i, shot] of p.shots.entries()) {
    const dur = Math.max(2.5, (shot.audioDurationSec ?? shot.durationSec) + 0.4);
    const frames = Math.round(dur * FPS);
    const out = path.join(work, `${shot.id}.mp4`);
    await run(bin, [
      "-y", "-loop", "1", "-framerate", String(FPS), "-i", resolveInProject(shot.image!),
      "-i", resolveInProject(shot.audio!),
      "-filter_complex", `[0:v]${kenBurns(i, frames)}[v];[1:a]apad,aresample=48000[a]`,
      "-map", "[v]", "-map", "[a]", "-t", dur.toFixed(3),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "-ac", "2", "-b:a", "160k",
      out,
    ], { maxBuffer: 1 << 24 });
    clips.push(out);
    for (const c of shot.cues ?? []) srt.push(`${srt.length + 1}\n${srtTime(t0 + c.start)} --> ${srtTime(t0 + c.end)}\n${c.text}\n`);
    t0 += dur;
  }

  const list = path.join(work, "clips.txt");
  await fs.writeFile(list, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n"));
  const joined = path.join(work, "joined.mp4");
  await run(bin, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);

  const srtPath = path.join(projectDir(), "output", "subtitles.srt");
  await fs.mkdir(path.dirname(srtPath), { recursive: true });
  await fs.writeFile(srtPath, srt.join("\n"));

  const rel = `output/final-${Date.now()}.mp4`;
  const finalPath = resolveInProject(rel);
  let subtitles = true;
  try {
    // Burn subtitles in. Needs an ffmpeg built with libass.
    const style = "FontName=Arial,FontSize=8,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=28,Alignment=2";
    const escaped = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
    await run(bin, ["-y", "-i", joined, "-vf", `subtitles='${escaped}':force_style='${style}'`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "copy", finalPath], { maxBuffer: 1 << 24 });
  } catch {
    subtitles = false;
    await fs.copyFile(joined, finalPath);
  }
  return { video: rel, durationSec: t0, subtitles };
}
