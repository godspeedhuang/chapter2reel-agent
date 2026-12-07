// Runs the whole pipeline without the agent, gates auto-approved.
// MEDIA_BACKEND=mock pnpm smoke   (free)  |  MEDIA_BACKEND=vertex pnpm smoke  (paid, read AGENTS.md)
import * as t from "../lib/tools";

async function main() {
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    const r = await fn();
    console.log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`, JSON.stringify(r).slice(0, 300));
  };
  await step("load_chapter", () => t.loadChapter({}));
  await step("extract_characters", () => t.extractCharacters());
  await step("approve characters", () => t.recordGate("characters", true));
  await step("write_storyboard", () => t.writeStoryboard({ targetShots: 6 }));
  await step("approve storyboard", () => t.recordGate("storyboard", true));
  await step("estimate_cost", () => t.estimateCost());
  await step("approve cost", () => t.recordGate("cost", true));
  await step("generate_character_sheets", () => t.generateCharacterSheets({}));
  await step("render_shots", () => t.renderShots({}));
  await step("synthesize_voices", () => t.synthesizeVoices({}));
  await step("generate_shot_videos", () => t.generateShotVideos({}));
  await step("compose_video", () => t.composeFinalVideo());
  console.log(await t.getWorkflowPlan());
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
