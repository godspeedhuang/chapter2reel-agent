// Regenerate ONE storyboard panel as a copy (project.json and the original image stay untouched), through the
// app's own image provider and shot prompt. At most TRIES attempts (default 2, ~$0.034 each).
// SHOT=S06 CAMERA="medium shot, ..." FIX="..." OUT=data/video-sequence/rerun-inputs pnpm tsx --env-file-if-exists=.env.local scripts/regen-shot-image.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getProvider } from "../lib/providers";
import { shotPrompt } from "../lib/tools/prompts";
import type { Project } from "../lib/types";

const DATA = path.resolve(process.env.DATA_DIR || "data", "projects", "current");
const SHOT = process.env.SHOT || "S06";
const OUT = path.resolve(process.env.OUT || "data/video-sequence/rerun-inputs");
const TRIES = Math.min(2, Number(process.env.TRIES || 2));
const file = (rel: string) => ({ mime: rel.endsWith(".png") ? "image/png" : "image/jpeg", data: readFileSync(path.join(DATA, rel)) });

async function main() {
  const p = JSON.parse(readFileSync(path.join(DATA, "project.json"), "utf8")) as Project;
  const i = p.shots.findIndex((s) => s.id === SHOT);
  const shot = { ...p.shots[i], ...(process.env.CAMERA ? { camera: process.env.CAMERA } : {}) };
  const names: string[] = [];
  const refs = shot.characters.flatMap((ref) => {
    const [cid, sid = "default"] = ref.split(":");
    const c = p.characters.find((c) => c.id === cid)!;
    const st = c.states.find((s) => s.id === sid) ?? c.states.find((s) => s.id === "default")!;
    if (!st.sheet) return [];
    names.push(c.name);
    return [file(st.sheet)];
  });
  const prev = p.shots[i - 1]?.image;
  if (prev) refs.push(file(prev));
  const prompt = shotPrompt(p, shot, names, !!prev, process.env.FIX ? [process.env.FIX] : []);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, `${SHOT}-prompt.txt`), prompt);
  const provider = getProvider();
  for (let t = 1; t <= TRIES; t++) {
    try {
      const img = await provider.image({ prompt, refs, aspect: "9:16", label: `${SHOT} regen` });
      const out = path.join(OUT, `${SHOT}-regen-${t}.${img.mime.includes("png") ? "png" : "jpg"}`);
      writeFileSync(out, img.data);
      console.log(`try ${t}: ${out}`);
    } catch (e) {
      console.log(`try ${t} failed: ${String((e as Error).message).slice(0, 300)}`);
      if (/429|quota|billing|RESOURCE_EXHAUSTED/i.test(String(e))) break;
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
