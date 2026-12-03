// Cheapest real check of the paid path: one text JSON call (character cards) and
// ONE character sheet with the critic (at most 3 images). Roughly $0.04 to $0.13.
// DATA_DIR=data/probe MEDIA_BACKEND=vertex pnpm probe
import * as t from "../lib/tools";
import { updateProject } from "../lib/store";

async function main() {
  await t.loadChapter({});
  const cards = await t.extractCharacters();
  console.log("text JSON ok:", JSON.stringify(cards.characters));
  await t.recordGate("characters", true);
  // Keep only the first character's default state, so exactly one sheet is drawn.
  await updateProject((p) => {
    const c = p.characters[0];
    p.characters = [{ ...c, states: c.states.filter((s) => s.id === "default").slice(0, 1) }];
  });
  await t.recordGate("cost", true, "probe: one sheet");
  const sheets = await t.generateCharacterSheets({});
  console.log("sheet:", JSON.stringify(sheets.results));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
