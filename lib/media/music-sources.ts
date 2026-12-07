import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getPreset, guessPreset } from "../presets";
import { DATA_DIR } from "../store";
import type { CueRole, Project } from "../types";
import { type BgmTrack, loadLibrary } from "./bgm";

// Music sources behind one interface. compose asks for tracks for the project's genre and the music
// roles its beats need; each source fills the roles the previous ones left empty.
//   BGM_SOURCES=library,jamendo (default). Add a source by implementing MusicSource and listing it here.
// A paid catalog (a stock-music API with a key) plugs in the same way: search by genre tags and role,
// download to the cache, return a BgmTrack with source and license filled in.

export interface MusicSource {
  name: string;
  /** Tracks for the given genre and roles; return what you have, never throw. */
  find(presetId: string, roles: CueRole[]): Promise<BgmTrack[]>;
}

const library: MusicSource = {
  name: "library",
  async find(presetId, roles) {
    const all = await loadLibrary();
    return all.filter((t) => roles.includes(t.role) && (t.preset === presetId || t.preset === "any"));
  },
};

// Jamendo: free Creative Commons music with a public API (developer.jamendo.com, free client_id).
// Many tracks are non-commercial (CC BY-NC), fine for a course demo; credit the artist.
const JAMENDO_TAGS: Record<string, string[]> = {
  system: ["electronic", "epic", "cinematic", "synthwave"],
  cultivation: ["epic", "orchestral", "asian", "cinematic"],
  apocalypse: ["dark", "industrial", "cinematic", "ambient"],
  mystery: ["dark", "ambient", "suspense", "horror"],
  romance: ["piano", "romantic", "acoustic", "soft"],
};
const JAMENDO_SPEED: Record<CueRole, string[]> = {
  hook: ["high", "veryhigh"],
  build: ["low", "medium"],
  tension: ["medium", "high"],
  payoff: ["high", "veryhigh"],
  cliffhanger: ["medium", "high"],
};

const jamendo: MusicSource = {
  name: "jamendo",
  async find(presetId, roles) {
    const clientId = process.env.JAMENDO_CLIENT_ID;
    if (!clientId) return [];
    const cache = path.join(DATA_DIR, "bgm-cache");
    await fs.mkdir(cache, { recursive: true });
    const out: BgmTrack[] = [];
    for (const role of roles) {
      try {
        const q = new URLSearchParams({
          client_id: clientId,
          format: "json",
          limit: "10",
          vocalinstrumental: "instrumental",
          audioformat: "mp32",
          fuzzytags: (JAMENDO_TAGS[presetId] ?? ["cinematic"]).join("+"),
          speed: JAMENDO_SPEED[role].join("+"),
          durationbetween: "20_300",
        });
        const res = await fetch(`https://api.jamendo.com/v3.0/tracks/?${q}`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const body = (await res.json()) as { results?: { id: string; name: string; artist_name: string; audio: string; license_ccurl: string }[] };
        const results = (body.results ?? []).filter((r) => r.audio);
        if (!results.length) continue;
        // Same project and role, same pick: reproducible runs.
        const pick = results[parseInt(createHash("sha1").update(`${presetId}:${role}`).digest("hex").slice(0, 8), 16) % results.length];
        const file = path.join(cache, `jamendo-${pick.id}.mp3`);
        try {
          await fs.access(file);
        } catch {
          const audio = await fetch(pick.audio, { signal: AbortSignal.timeout(20000) });
          if (!audio.ok) continue;
          await fs.writeFile(file, Buffer.from(await audio.arrayBuffer()));
        }
        out.push({ id: `jamendo-${pick.id}`, file: path.basename(file), absPath: file, preset: presetId, role, source: `"${pick.name}" by ${pick.artist_name} (Jamendo)`, license: pick.license_ccurl });
      } catch (e) {
        console.warn(`Jamendo lookup failed for ${role}:`, (e as Error).message);
      }
    }
    return out;
  },
};

const SOURCES: Record<string, MusicSource> = { library, jamendo };

/** Tracks for this project from the configured sources, in order; later sources only fill missing roles. */
export async function loadTracks(p: Project): Promise<BgmTrack[]> {
  const preset = getPreset(p.presetId) ?? guessPreset(p.chapter?.text ?? "");
  const wanted = [...new Set((p.adaptation?.beats ?? []).map((b) => b.musicRole))] as CueRole[];
  let missing: CueRole[] = wanted.length ? wanted : ["hook", "build", "tension", "payoff", "cliffhanger"];
  const tracks: BgmTrack[] = [];
  for (const name of (process.env.BGM_SOURCES || "library,jamendo").split(",").map((s) => s.trim())) {
    const source = SOURCES[name];
    if (!source || !missing.length) continue;
    const found = await source.find(preset.id, missing);
    tracks.push(...found);
    missing = missing.filter((r) => !found.some((t) => t.role === r));
  }
  return tracks;
}
