import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { projectDir, resolveInProject } from "../store";
import type { Project, Shot } from "../types";
import { musicMixArgs, planMusic } from "./bgm";
import { loadTracks } from "./music-sources";
import { videoShotSeconds, videoTiming } from "./timing";

// FFmpeg runs with fixed arguments built from the storyboard. The agent never writes commands.

const run = promisify(execFile);
const W = 1080;
const H = 1920;
const FPS = 30;

let ffmpegBin: string | undefined;

export async function ffmpeg(): Promise<string> {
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

/** Mock video clip: gray 720x1280 with a quiet tone, so the video-mode compose path runs without a model. */
export async function placeholderClip(seconds: number) {
  const out = path.join(os.tmpdir(), `mock-clip-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
  await run(await ffmpeg(), ["-y", "-f", "lavfi", "-i", `color=c=0x3a3f4b:s=720x1280:r=24:d=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${seconds}`,
    "-af", "volume=0.05", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", out]);
  const data = await fs.readFile(out);
  await fs.rm(out, { force: true });
  return data;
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

/** Length of a shot in the final video. */
export function clipSeconds(shot: Shot) {
  // Video clip: its own length, held on the last frame if the narration runs over.
  if (shot.clip) return videoShotSeconds(shot);
  // Ken Burns: the writer's planned length, or the real voice track plus a short tail if that turned out longer.
  return Math.max(2, shot.durationSec || 0, (shot.audioDurationSec ?? 0) + 0.4);
}

const AUDIO_OUT = ["-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "160k"];
const VIDEO_OUT = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-r", String(FPS), "-pix_fmt", "yuv420p"];

/** A video-mode shot: the 720p clip scaled to 1080x1920, its own audio, and the TTS narration mixed in at narrAt. */
function clipArgs(shot: Shot, dur: number, out: string) {
  const clipSec = shot.clipSec ?? dur;
  const ms = Math.round(videoTiming(shot, shot.audioDurationSec ?? 0).narrAt * 1000);
  return [
    "-y", "-i", resolveInProject(shot.clip!), "-i", resolveInProject(shot.audio!),
    "-filter_complex",
    `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},format=yuv420p,tpad=stop_mode=clone:stop_duration=${Math.max(0, dur - clipSec + 0.5).toFixed(2)}[v];` +
      `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad[c];` +
      `[1:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms},volume=1.6,apad[n];` +
      `[c][n]amix=inputs=2:normalize=0[a]`,
    "-map", "[v]", "-map", "[a]", "-t", dur.toFixed(3), ...VIDEO_OUT, ...AUDIO_OUT, out,
  ];
}

/** drawtext filters for shot overlays (system windows, countdowns). Text goes through files, so no escaping. */
async function overlayFilters(p: Project, work: string) {
  const filters: string[] = [];
  let t = 0;
  for (const shot of p.shots) {
    const d = clipSeconds(shot);
    if (shot.overlay) {
      const f = path.join(work, `overlay-${shot.id}.txt`);
      await fs.writeFile(f, shot.overlay);
      // Shrink long overlays so they fit the 1080 px width.
      const size = Math.max(28, Math.min(60, Math.round(1800 / Math.max(1, shot.overlay.length))));
      const fp = f.replace(/\\/g, "/").replace(/:/g, "\\:");
      filters.push(
        `drawtext=textfile='${fp}':fontcolor=white:fontsize=${size}:box=1:boxcolor=0x0B1E3Acc:boxborderw=28:x=(w-text_w)/2:y=h*0.18:enable='between(t,${(t + 0.3).toFixed(2)},${(t + d - 0.2).toFixed(2)})'`,
      );
    }
    t += d;
  }
  return filters;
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
    const dur = clipSeconds(shot);
    const frames = Math.round(dur * FPS);
    const out = path.join(work, `${shot.id}.mp4`);
    const kb = [
      "-y", "-loop", "1", "-framerate", String(FPS), "-i", resolveInProject(shot.image!),
      "-i", resolveInProject(shot.audio!),
      "-filter_complex", `[0:v]${kenBurns(i, frames)}[v];[1:a]apad,aresample=48000[a]`,
      "-map", "[v]", "-map", "[a]", "-t", dur.toFixed(3), ...VIDEO_OUT, ...AUDIO_OUT, out,
    ];
    if (shot.clip) {
      try {
        await run(bin, clipArgs(shot, dur, out), { maxBuffer: 1 << 24 });
      } catch (e) {
        // A clip ffmpeg cannot read (or one without an audio stream) shows as Ken Burns rather than failing the episode.
        console.warn(`Clip for ${shot.id} unusable, using Ken Burns:`, (e as Error).message.slice(0, 300));
        await run(bin, kb, { maxBuffer: 1 << 24 });
      }
    } else {
      await run(bin, kb, { maxBuffer: 1 << 24 });
    }
    clips.push(out);
    for (const c of shot.cues ?? []) srt.push(`${srt.length + 1}\n${srtTime(t0 + c.start)} --> ${srtTime(t0 + c.end)}\n${c.text}\n`);
    t0 += dur;
  }

  const list = path.join(work, "clips.txt");
  await fs.writeFile(list, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n"));
  const joined = path.join(work, "joined.mp4");
  await run(bin, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);

  // Background music under the voice, planned from the beats (skipped when the library is empty).
  let music: { role: string; track: string; start: number; end: number; credit: string }[] = [];
  const segments = planMusic(p, p.shots.map(clipSeconds), await loadTracks(p));
  if (segments.length) {
    const withMusic = path.join(work, "joined-music.mp4");
    try {
      await run(bin, musicMixArgs(joined, segments, withMusic), { maxBuffer: 1 << 24 });
      await fs.rename(withMusic, joined);
      music = segments.map((s) => ({ role: s.role, track: s.trackId, start: +s.start.toFixed(1), end: +s.end.toFixed(1), credit: s.credit }));
    } catch (e) {
      console.warn("Music mix failed, keeping voice only:", (e as Error).message.slice(0, 300));
    }
  }

  const srtPath = path.join(projectDir(), "output", "subtitles.srt");
  await fs.mkdir(path.dirname(srtPath), { recursive: true });
  await fs.writeFile(srtPath, srt.join("\n"));

  const rel = `output/final-${Date.now()}.mp4`;
  const finalPath = resolveInProject(rel);
  let subtitles = true;
  const overlays = await overlayFilters(p, work);
  const style = "FontName=Arial,FontSize=8,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=28,Alignment=2";
  const escaped = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
  const burn = (vf: string[]) =>
    run(bin, ["-y", "-i", joined, "-vf", vf.join(","), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "copy", finalPath], { maxBuffer: 1 << 24 });
  // Subtitles (libass) and overlays (drawtext, which needs a system font) are burned in separate passes, so a
  // missing font costs only the overlays, never the subtitles.
  try {
    await burn([`subtitles='${escaped}':force_style='${style}'`]);
  } catch {
    subtitles = false;
    await fs.copyFile(joined, finalPath);
  }
  if (overlays.length) {
    const withOverlays = path.join(work, "overlays.mp4");
    try {
      await run(bin, ["-y", "-i", finalPath, "-vf", overlays.join(","), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "copy", withOverlays], { maxBuffer: 1 << 24 });
      await fs.rename(withOverlays, finalPath);
    } catch (e) {
      console.warn("Overlay text failed, keeping the video without it:", (e as Error).message.slice(0, 300));
    }
  }
  return { video: rel, durationSec: t0, subtitles, music };
}
