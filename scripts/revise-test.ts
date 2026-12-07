// Tries revise_shot_video on a COPY of the current project: one clip per test shot through the app's own
// generate_shot_videos, then a follow-up edit of each through reviseShotVideo, then a side-by-side mp4
// (left: original, right: revised) per shot. The real project is not touched.
// MEDIA_BACKEND=offline: free, no network (checks the flow). MEDIA_BACKEND=vertex: paid, about $0.15/s
// per clip and per edit (default shots S04 + S05, ~$6-7 in all).
//   pnpm tsx --env-file-if-exists=.env.local scripts/revise-test.ts
// SHOTS=S04,S05 picks shots; NOTE_<id> overrides that shot's edit note.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const NOTES: Record<string, string> = {
  // The lip problem: the clip ends on a quiet stretch where the TTS narration is mixed in later.
  S04: "After her line, Ling Qi keeps her mouth fully closed for the rest of the clip; only the off-screen driver's voice is heard while he speaks, and after his line nobody's lips move at all.",
  // A plain look change, to see how much else drifts.
  S05: "Change the light to a warm golden-hour sunset, with long soft shadows on the stone plaza.",
};

async function main() {
  const shots = (process.env.SHOTS || "S04,S05").split(",").map((s) => s.trim());
  const root = path.resolve("data/revise-test", new Date().toISOString().replace(/[:.]/g, "-"));
  await fs.cp(path.resolve("data/projects/current"), path.join(root, "projects/current"), { recursive: true });
  // Keep only the test shots, with no clips yet, so generate_shot_videos makes exactly these.
  const pj = path.join(root, "projects/current/project.json");
  const p = JSON.parse(await fs.readFile(pj, "utf8"));
  p.shots = p.shots.filter((s: { id: string }) => shots.includes(s.id));
  for (const s of p.shots) for (const k of ["clip", "clipSec", "clipInteraction", "clipError"]) delete s[k];
  p.video = undefined;
  await fs.writeFile(pj, JSON.stringify(p, null, 2));
  process.env.DATA_DIR = root;

  const t = await import("../lib/tools");
  const { loadProject } = await import("../lib/store");
  const { ffmpeg } = await import("../lib/media/compose");
  console.log(`backend=${process.env.MEDIA_BACKEND} shots=${shots.join(",")} dir=${root}`);

  let t0 = Date.now();
  const gen = await t.generateShotVideos({});
  console.log(`generate_shot_videos ${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(gen).slice(0, 400));
  const before = await loadProject();
  const report: Record<string, unknown>[] = [];
  for (const id of shots) {
    const s0 = before.shots.find((s) => s.id === id)!;
    if (!s0.clip) {
      report.push({ id, error: `no clip: ${s0.clipError}` });
      continue;
    }
    const note = process.env[`NOTE_${id}`] || NOTES[id] || "Keep the same shot, but make the light a little colder.";
    t0 = Date.now();
    try {
      const r = await t.reviseShotVideo({ id, note });
      const secs = (Date.now() - t0) / 1000;
      const dir = path.join(root, "projects/current");
      const side = path.join(root, `${id}-side-by-side.mp4`);
      // Original on the left, revised on the right; audio from the revised clip.
      await run(await ffmpeg(), ["-y", "-i", path.join(dir, s0.clip), "-i", path.join(dir, r.clip),
        "-filter_complex", "[0:v]scale=540:960,setsar=1[a];[1:v]scale=540:960,setsar=1[b];[a][b]hstack=inputs=2[v]",
        "-map", "[v]", "-map", "1:a?", "-c:v", "libx264", "-crf", "23", "-preset", "veryfast", "-c:a", "aac", "-shortest", side]);
      report.push({ id, note, seconds: s0.clipSec, editSec: Math.round(secs), original: s0.clip, revised: r.clip, sideBySide: side, videoUsd: r.videoUsd });
      console.log(`revise ${id} ${secs.toFixed(0)}s -> ${side}`);
    } catch (e) {
      report.push({ id, note, error: (e as Error).message.slice(0, 400) });
      console.log(`revise ${id} FAILED: ${(e as Error).message.slice(0, 400)}`);
    }
  }
  await fs.writeFile(path.join(root, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
