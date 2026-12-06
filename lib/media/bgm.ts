import fs from "node:fs/promises";
import path from "node:path";
import { getPreset, guessPreset } from "../presets";
import type { CueRole, Project } from "../types";

// Background music follows the beats, not the shots: consecutive shots whose beats ask for the
// same music role share one segment, so a 60 s episode has 2 to 4 music changes at beat boundaries.
// Where tracks come from is pluggable (lib/media/music-sources.ts): the local library (bgm/library.json),
// then an online catalog (Jamendo) for roles the library does not cover. See bgm/README.md.

export interface BgmTrack {
  id: string;
  /** Path relative to the library folder. */
  file: string;
  /** Preset id, or "any" for a track that fits every genre. */
  preset: string;
  role: CueRole;
  bpm?: number;
  source: string;
  license: string;
  /** Absolute path for tracks outside the library folder (for example cached from an online source). */
  absPath?: string;
}

export interface MusicSegment {
  role: CueRole;
  start: number;
  end: number;
  file: string;
  trackId: string;
  /** Who made it and under what license, for the credits. */
  credit: string;
  /** Play once (stinger) instead of looping. */
  oneShot: boolean;
  gainDb: number;
}

export function bgmDir() {
  return process.env.BGM_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "bgm");
}

export async function loadLibrary(): Promise<BgmTrack[]> {
  const dir = bgmDir();
  try {
    const lib = JSON.parse(await fs.readFile(path.join(dir, "library.json"), "utf8")) as { tracks: BgmTrack[] };
    const present: BgmTrack[] = [];
    for (const t of lib.tracks ?? []) {
      try {
        await fs.access(path.join(dir, t.file));
        present.push(t);
      } catch {
        /* listed but not downloaded: skip */
      }
    }
    return present;
  } catch {
    return [];
  }
}

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * Plan the music for a composed timeline. durations[i] is the length of shot i in the final video.
 * Returns no segments when the library has nothing usable (the video then has voice only).
 */
export function planMusic(p: Project, durations: number[], library: BgmTrack[]): MusicSegment[] {
  if (!library.length || !p.shots.length) return [];
  const preset = getPreset(p.presetId) ?? guessPreset(p.chapter?.text ?? "");
  const beats = new Map((p.adaptation?.beats ?? []).map((b) => [b.id, b]));
  const roleOf = (i: number): CueRole => beats.get(p.shots[i].beatId ?? "")?.musicRole ?? (i === 0 ? "hook" : i === p.shots.length - 1 ? "cliffhanger" : "build");

  // Group consecutive shots by music role.
  const groups: { role: CueRole; start: number; end: number }[] = [];
  let t = 0;
  p.shots.forEach((_, i) => {
    const role = roleOf(i);
    const last = groups.at(-1);
    if (last && last.role === role) last.end = t + durations[i];
    else groups.push({ role, start: t, end: t + durations[i] });
    t += durations[i];
  });

  const segments: MusicSegment[] = [];
  groups.forEach((g, i) => {
    const pool = library.filter((x) => x.role === g.role && x.preset === preset.id);
    const fallback = library.filter((x) => x.role === g.role && x.preset === "any");
    const choices = pool.length ? pool : fallback;
    if (!choices.length) return;
    const track = choices[hash(`${p.id}:${i}:${g.role}`) % choices.length];
    const oneShot = g.role === "cliffhanger";
    // Silence before the stinger: the cut lands on the peak.
    const start = oneShot ? Math.min(g.end - 0.5, g.start + preset.music.preCliffSilenceSec) : g.start;
    const lift = g.role === "hook" || g.role === "payoff" ? 4 : 0;
    segments.push({ role: g.role, start, end: g.end, file: track.absPath ?? path.join(bgmDir(), track.file), trackId: track.id, credit: `${track.source} (${track.license})`, oneShot, gainDb: preset.music.bedDb + lift });
  });
  return segments;
}

/** FFmpeg arguments that lay the music under the voice track of `input` and write `output`. */
export function musicMixArgs(input: string, segments: MusicSegment[], output: string): string[] {
  const args = ["-y", "-i", input];
  for (const s of segments) {
    if (!s.oneShot) args.push("-stream_loop", "-1");
    args.push("-i", s.file);
  }
  const fade = 0.6;
  const parts = segments.map((s, i) => {
    const len = Math.max(0.5, s.end - s.start);
    const fi = s.oneShot ? 0.02 : Math.min(fade, len / 3);
    const fo = Math.min(fade, len / 3);
    const ms = Math.round(s.start * 1000);
    return `[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fi.toFixed(2)},afade=t=out:st=${(len - fo).toFixed(3)}:d=${fo.toFixed(2)},volume=${s.gainDb}dB,adelay=${ms}|${ms}[m${i}]`;
  });
  const mix = segments.length === 1 ? "[m0]anull[music]" : `${segments.map((_, i) => `[m${i}]`).join("")}amix=inputs=${segments.length}:normalize=0:dropout_transition=0[music]`;
  // Duck the music under speech, then add it to the voice track.
  const graph = [
    ...parts,
    mix,
    "[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[vk][vo]",
    "[music][vk]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck]",
    "[vo][duck]amix=inputs=2:normalize=0:duration=first[aout]",
  ].join(";");
  args.push("-filter_complex", graph, "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", output);
  return args;
}
