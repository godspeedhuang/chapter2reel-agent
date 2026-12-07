// Redraw storyboard panels as copies (project.json and the original images stay untouched), in order, through the
// app's image provider and shot prompt: character sheets + the NEW previous panel as references, then a Gemini
// review of hair, glasses and costume; one retry if it fails. Image quota is 2/min, so calls are spaced 31 s apart.
// Writes <OUT>/overrides.json (image, camera, visual per shot) for scripts/video-sequence.ts.
// PLAN=data/video-sequence/v3-inputs/plan.json OUT=data/video-sequence/v3-inputs pnpm tsx --env-file-if-exists=.env.local scripts/storyboard-redraw.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getProvider } from "../lib/providers";
import { SHOT_RUBRIC, shotPrompt } from "../lib/tools/prompts";
import type { Project } from "../lib/types";

const DATA = path.resolve(process.env.DATA_DIR || "data", "projects", "current");
const OUT = path.resolve(process.env.OUT || "data/video-sequence/v3-inputs");
const PER_IMAGE = 0.034;
const MAX_USD = Number(process.env.MAX_USD || 0.6);
// Per shot: camera/visual override, "reuse" an existing image instead of drawing, and "check" = extra review rules.
type Plan = Record<string, { camera?: string; visual?: string; reuse?: string; check?: string }>;
const LOOK_CHECK = "Ling Qi must have BLACK hair (not blue) and black rectangular glasses. Dong Fu, if present, must wear a dark navy-blue robe and a straw hat hung with paper talisman strips that hide his face. Fail the panel if any of these is wrong.";

const file = (abs: string) => ({ mime: abs.endsWith(".png") ? "image/png" : "image/jpeg", data: readFileSync(abs) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const p = JSON.parse(readFileSync(path.join(DATA, "project.json"), "utf8")) as Project;
  const plan = JSON.parse(readFileSync(process.env.PLAN!, "utf8")) as Plan;
  const draws = p.shots.filter((s) => plan[s.id] && !plan[s.id].reuse).length;
  if (draws * 2 * PER_IMAGE > MAX_USD) throw new Error(`up to ${draws * 2} images could exceed $${MAX_USD}; refusing`);
  mkdirSync(OUT, { recursive: true });
  const ovPath = path.join(OUT, "overrides.json");
  const ov: Record<string, Record<string, string>> = existsSync(ovPath) ? JSON.parse(readFileSync(ovPath, "utf8")) : {};
  const provider = getProvider();
  let calls = 0;
  let prev: string | undefined;

  for (const base of p.shots) {
    const pl = plan[base.id];
    if (!pl) { prev = base.image ? path.join(DATA, base.image) : prev; continue; }
    const shot = { ...base, ...(pl.camera ? { camera: pl.camera } : {}), ...(pl.visual ? { visual: pl.visual } : {}) };
    ov[shot.id] = { ...(ov[shot.id] ?? {}), camera: shot.camera, visual: shot.visual };
    if (pl.reuse) { ov[shot.id].image = path.resolve(pl.reuse); prev = ov[shot.id].image; console.log(`${shot.id}: reuse ${pl.reuse}`); continue; }

    const names: string[] = [];
    const refs = shot.characters.flatMap((ref) => {
      const [cid, sid = "default"] = ref.split(":");
      const c = p.characters.find((c) => c.id === cid)!;
      const st = c.states.find((s) => s.id === sid) ?? c.states.find((s) => s.id === "default")!;
      if (!st.sheet) return [];
      names.push(c.name);
      return [file(path.join(DATA, st.sheet))];
    });
    const sheets = [...refs];
    if (prev) refs.push(file(prev));
    let fix: string[] = [];
    for (let t = 1; t <= 2; t++) {
      const prompt = shotPrompt(p, shot, names, !!prev, fix);
      if (calls++) await sleep(31_000);
      let img;
      try { img = await provider.image({ prompt, refs, aspect: "9:16", label: `${shot.id} redraw` }); }
      catch (e) {
        console.log(`${shot.id} try ${t} failed: ${String((e as Error).message).slice(0, 300)}`);
        if (/429|quota|billing|RESOURCE_EXHAUSTED/i.test(String(e))) throw e;
        continue;
      }
      const out = path.join(OUT, `${shot.id}-${t}.${img.mime.includes("png") ? "png" : "jpg"}`);
      writeFileSync(out, img.data);
      const r = await provider.review({ image: img, refs: sheets, rubric: `${SHOT_RUBRIC}\n${LOOK_CHECK}${pl.check ? `\n${pl.check}` : ""}\nCharacters in order of the reference images: ${names.join(", ")}.\nIntended panel: ${shot.visual} Camera: ${shot.camera}.` });
      console.log(JSON.stringify({ shot: shot.id, try: t, score: r.score, passed: r.passed, issues: r.issues }));
      ov[shot.id].image = out; // keep the latest even if it fails twice; the review page shows the issues
      if (r.passed) break;
      fix = r.issues.slice(0, 4);
    }
    prev = ov[shot.id].image;
    writeFileSync(ovPath, JSON.stringify(ov, null, 1));
  }
  writeFileSync(ovPath, JSON.stringify(ov, null, 1));
  console.log(`images drawn ${calls}, est. $${(calls * PER_IMAGE).toFixed(2)}; overrides: ${ovPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
