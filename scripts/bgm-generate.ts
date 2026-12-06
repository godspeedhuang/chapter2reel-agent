// Fills bgm/ with background music for one genre preset using Lyria on Vertex AI (one 30 s instrumental clip
// per music role), then updates bgm/library.json. Run once per preset; the app only retrieves from the library.
//   pnpm tsx --env-file-if-exists=.env.local scripts/bgm-generate.ts cultivation          (dry run: prompts and cost)
//   pnpm tsx --env-file-if-exists=.env.local scripts/bgm-generate.ts cultivation --yes    (generates 5 clips)
// Auth is ADC, like the rest of the app. Lyria is served regionally (LYRIA_LOCATION, default us-central1).
// Check current Lyria pricing before running; LYRIA_USD_PER_CLIP only feeds the printed estimate.
import fs from "node:fs/promises";
import path from "node:path";
import { GoogleAuth } from "google-auth-library";
import { bgmDir, type BgmTrack } from "../lib/media/bgm";
import { PRESETS } from "../lib/presets";
import type { CueRole } from "../lib/types";

const MAX_CLIPS = 10;

async function main() {
  const [presetId, flag] = process.argv.slice(2);
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Usage: bgm-generate.ts <${PRESETS.map((p) => p.id).join(" | ")}> [--yes]`);
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  if (!project) throw new Error("GOOGLE_CLOUD_PROJECT is not set (see .env.example).");
  const location = process.env.LYRIA_LOCATION || "us-central1";
  const model = process.env.LYRIA_MODEL || "lyria-002";
  const roles = Object.entries(preset.music.cues) as [CueRole, string][];
  if (roles.length > MAX_CLIPS) throw new Error("Too many clips for one run.");
  const perClip = Number(process.env.LYRIA_USD_PER_CLIP || "0.06");

  console.log(`Preset ${preset.id}: ${roles.length} clips with ${model} in ${location}, estimated $${(roles.length * perClip).toFixed(2)} (check pricing).`);
  for (const [role, prompt] of roles) console.log(`  ${role}: ${prompt}`);
  if (flag !== "--yes") {
    console.log("\nDry run. Add --yes to generate.");
    return;
  }

  const client = await new GoogleAuth({ scopes: "https://www.googleapis.com/auth/cloud-platform" }).getClient();
  const url = `https://${location}-aiplatform.googleapis.com/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:predict`;
  const dir = bgmDir();
  const libPath = path.join(dir, "library.json");
  const lib = JSON.parse(await fs.readFile(libPath, "utf8")) as { note?: string; tracks: BgmTrack[] };
  await fs.mkdir(path.join(dir, preset.id), { recursive: true });

  for (const [role, prompt] of roles) {
    const res = await client.request<{ predictions?: { audioContent?: string; bytesBase64Encoded?: string; mimeType?: string }[] }>({
      url,
      method: "POST",
      data: { instances: [{ prompt: `${prompt}, instrumental`, negative_prompt: "vocals, singing, speech, lyrics" }], parameters: { sample_count: 1 } },
    });
    // The Lyria API reference documents audioContent; keep bytesBase64Encoded (the Imagen-style field) as a fallback.
    const pred = res.data.predictions?.[0];
    const audio = pred?.audioContent ?? pred?.bytesBase64Encoded;
    // Stop on the first failure (billing, quota or a changed API); do not retry around it.
    if (!audio) throw new Error(`No audio returned for ${role}: ${JSON.stringify(res.data).slice(0, 300)}`);
    const file = `${preset.id}/${role}-lyria.wav`;
    await fs.writeFile(path.join(dir, file), Buffer.from(audio, "base64"));
    const id = `${preset.id}-${role}-lyria`;
    lib.tracks = lib.tracks.filter((t) => t.id !== id);
    lib.tracks.push({ id, file, preset: preset.id, role, source: `Lyria (${model}, Vertex AI), ${new Date().toISOString().slice(0, 10)}, prompt: ${prompt}`, license: "Generated with Google Lyria on Vertex AI (see Google Cloud terms)" });
    await fs.writeFile(libPath, JSON.stringify(lib, null, 2) + "\n");
    console.log(`  saved ${file}`);
  }
  console.log(`Done. ${lib.tracks.length} tracks in ${libPath}.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
