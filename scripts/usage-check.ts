// Free check of the usage meter (no network): price math, then mock media persisted to the store.
// DATA_DIR=$(mktemp -d) MEDIA_BACKEND=mock npx tsx scripts/usage-check.ts
import assert from "node:assert/strict";
import { mockProvider } from "../lib/providers/mock";
import { loadProject } from "../lib/store";
import { addUsage, emptyUsage } from "../lib/usage";

const u = emptyUsage();
addUsage(u, "gemini-3.5-flash", { input: 1_000_000, output: 100_000 }); // 1.50 + 0.90
addUsage(u, "gemini-2.5-flash-image", { input: 500, output: 1290 }, { images: 1 }); // ~0.0388
addUsage(u, "some-new-model", { input: 10, output: 10 });
assert.equal(u.models["gemini-3.5-flash"].calls, 1);
assert.ok(Math.abs(u.usd - (2.4 + 0.00015 + 0.0387)) < 1e-9, `usd ${u.usd}`);
assert.equal(u.images, 1);
assert.deepEqual(u.unpriced, ["some-new-model"]);

async function main() {
  assert.ok(process.env.DATA_DIR, "set DATA_DIR to a temp dir");
  await mockProvider.image({ prompt: "x", refs: [], aspect: "9:16", label: "t" });
  await mockProvider.speech({ text: "Hello there", voice: "Narrator" });
  const p = await loadProject();
  assert.equal(p.usage?.images, 1);
  assert.equal(p.usage?.ttsChars, 11);
  assert.equal(p.usage?.usd, 0);
  assert.equal(p.usage?.unpriced, undefined);
  console.log("usage meter ok", JSON.stringify(p.usage));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
