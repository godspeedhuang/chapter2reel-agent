import type { Beat, BeatFn, CueRole, Shot, ShotTag } from "../types";

// Genre presets: house style for turning a web-novel chapter into a ~60 s vertical episode.
// Three layers of control:
//   L1 SHORT_DRAMA_RULES  every genre (checked in lib/adapt/checks.ts)
//   L2 TRANSLATE_RULES    how web-novel-only material goes on screen
//   L3 GenrePreset        beat template, hook types, shot grammar, genre checks, music pack
// The editor picks the preset like a visual style; it defaults to a keyword guess from the chapter.

export interface GenreCheck {
  id: string;
  /** Rule text injected into the prompt. */
  rule: string;
  test: (shots: Shot[], beats: Beat[]) => boolean;
}

export interface GenrePreset {
  id: "system" | "cultivation" | "apocalypse" | "mystery" | "romance";
  name: string;
  /** Royal Road tags that map to this preset. */
  matchTags: string[];
  /** Lowercase words that suggest the genre when tags are missing. */
  keywords: string[];
  payoff: string;
  hookTypes: string[];
  beatTemplate: { fn: BeatFn; purpose: string; music: CueRole }[];
  shotGrammar: string[];
  translateRules: string[];
  checks: GenreCheck[];
  /** Default visual style suggestion; the project's style still wins if set. */
  visualStyle: string;
  music: {
    palette: string;
    /** How far the music sits under the voice, in dB. */
    bedDb: number;
    /** Silence before the cliffhanger stinger, in seconds. */
    preCliffSilenceSec: number;
    /** Prompt per role, used to build the library offline (Lyria or a curated search). */
    cues: Record<CueRole, string>;
  };
}

const hasTag = (shots: Shot[], tag: ShotTag, min = 1) => shots.filter((s) => s.tags?.includes(tag)).length >= min;

export const SHORT_DRAMA_RULES = [
  "One episode is 50 to 70 seconds of speech and picture.",
  "Beat 1 is the hook (intensity 7 or more): the strongest moment or line of the episode, shown in the first 3 seconds. Front-load it even if it happens later in the chapter, then rewind.",
  "The last beat is the cliffhanger: stop at the emotional peak (intensity within 1 of the highest beat), on a new threat, a question or a line, never on a resolution.",
  "At most 4 characters on screen in the episode, at most 2 clues or mysteries for the viewer to track.",
  "Every beat cites a short verbatim quote from the chapter. A beat with no source must be marked invented.",
  "Dialogue comes from the chapter, lightly trimmed. Narration is at most 40% of spoken words: show, do not tell.",
  "The intensity curve must move: hook high, a dip to set up, a climb, a peak, a cut.",
];

export const TRANSLATE_RULES = [
  "Inner monologue becomes a facial close-up, an action or at most one line of voice-over. Never read a paragraph of thoughts.",
  "World-building or rules: at most one sentence, said inside the conflict, never its own shot.",
  "A flashback is at most one shot, tagged flashback.",
  "Drop chapter titles, author notes, update schedules and Patreon mentions.",
];

const BASE_CUES = (palette: string): Record<CueRole, string> => ({
  hook: `${palette}, instant impact, no intro, 10 seconds`,
  build: `${palette}, low and restrained, steady pulse, loopable`,
  tension: `${palette}, rising tension, tight rhythm, loopable`,
  payoff: `${palette}, triumphant full release, loud`,
  cliffhanger: `${palette}, single dramatic hit then ring out, 3 seconds`,
});

export const PRESETS: GenrePreset[] = [
  {
    id: "system",
    name: "System / LitRPG progression",
    matchTags: ["LitRPG", "GameLit", "Progression", "Strategy", "Virtual Reality", "Dungeon"],
    keywords: ["level", "skill", "status", "stat", "class", "quest", "experience", "xp", "dungeon", "notification", "system"],
    payoff: "a visible jump in numbers or power: new skill, hidden class, beating a stronger enemy",
    hookTypes: ["a system window pops up with a shocking message", "a stat or warning that should be impossible"],
    beatTemplate: [
      { fn: "hook", purpose: "the system window or the power jump, shown first", music: "hook" },
      { fn: "setup", purpose: "how weak or stuck the hero is, and what they want", music: "build" },
      { fn: "escalation", purpose: "the challenge; one sentence of rules at most", music: "tension" },
      { fn: "payoff", purpose: "the numbers jump; the hero wins or unlocks something", music: "payoff" },
      { fn: "cliffhanger", purpose: "a new window, a stronger enemy, or a price to pay", music: "cliffhanger" },
    ],
    shotGrammar: [
      "System windows and stats are on-screen overlays: put the text in overlay and tag the shot ui-overlay; the image itself stays text-free.",
      "Close-up on the hero's eyes when the window appears.",
      "Low-angle shot at the moment of the power jump.",
    ],
    translateRules: ["Status screens and notifications in square brackets become overlay text, kept short (under 12 words)."],
    checks: [
      { id: "system_overlay", rule: "At least one shot shows a system window or stat change as overlay (tag ui-overlay).", test: (s) => hasTag(s, "ui-overlay") && s.some((x) => !!x.overlay) },
    ],
    visualStyle: "clean modern anime, crisp lines, glowing translucent game UI accents",
    music: { palette: "hybrid electronic and orchestral, 120 to 140 BPM, synth pulses", bedDb: -16, preCliffSilenceSec: 0.5, cues: BASE_CUES("hybrid electronic and orchestral, 120 to 140 BPM, synth pulses") },
  },
  {
    id: "cultivation",
    name: "Cultivation / xianxia underdog",
    matchTags: ["Xianxia", "Wuxia", "Cultivation", "Martial Arts", "Eastern"],
    keywords: ["cultivation", "cultivator", "qi", "sect", "immortal", "elder", "dao", "meridian", "disciple", "spirit stone", "realm"],
    payoff: "the looked-down-on hero reveals hidden strength and the onlookers are stunned (face-slap)",
    hookTypes: ["a public humiliation line", "a sign in the sky or a sudden surge of power"],
    beatTemplate: [
      { fn: "hook", purpose: "the humiliation or the omen, shown first", music: "hook" },
      { fn: "setup", purpose: "the hero endures; what they stand to lose", music: "build" },
      { fn: "escalation", purpose: "the opponent or the trial pushes harder", music: "tension" },
      { fn: "payoff", purpose: "the hero strikes or breaks through; onlookers react", music: "payoff" },
      { fn: "cliffhanger", purpose: "a stronger power notices, or a cost is revealed", music: "cliffhanger" },
    ],
    shotGrammar: [
      "Extreme wide shots for mountains, sects and sky omens.",
      "Slow motion on the decisive move.",
      "Right after the payoff, a crowd or onlooker reaction shot (tag reaction): the face-slap needs witnesses.",
    ],
    translateRules: ["Cultivation realms and techniques get named once, out loud, at the moment they matter."],
    checks: [
      { id: "cultivation_reaction", rule: "A reaction shot (tag reaction) comes at or after the payoff beat.", test: (s, b) => {
        const payoff = b.find((x) => x.fn === "payoff")?.id;
        const i = s.findIndex((x) => x.beatId === payoff);
        return i >= 0 && s.slice(i).some((x) => x.tags?.includes("reaction"));
      } },
    ],
    visualStyle: "painterly Chinese fantasy illustration, misty mountains, flowing robes, ink-wash accents",
    music: { palette: "Chinese epic orchestral, guzheng, taiko drums, choir", bedDb: -15, preCliffSilenceSec: 0.6, cues: BASE_CUES("Chinese epic orchestral, guzheng, taiko drums, choir") },
  },
  {
    id: "apocalypse",
    name: "Apocalypse / survival / base-building",
    matchTags: ["Post Apocalyptic", "Survival", "Kingdom Building", "Apocalypse", "Dystopia", "Zombies"],
    keywords: ["apocalypse", "zombie", "survivor", "supplies", "shelter", "base", "countdown", "monsters", "end of the world", "ration"],
    payoff: "resources or safety visibly gained against the clock",
    hookTypes: ["a countdown to disaster", "the moment the world breaks"],
    beatTemplate: [
      { fn: "hook", purpose: "the countdown or the disaster, shown first", music: "hook" },
      { fn: "setup", purpose: "what is scarce and who depends on the hero", music: "build" },
      { fn: "escalation", purpose: "the plan under pressure", music: "tension" },
      { fn: "payoff", purpose: "before and after: the gain is visible", music: "payoff" },
      { fn: "cliffhanger", purpose: "a new threat arrives", music: "cliffhanger" },
    ],
    shotGrammar: ["Before-and-after pair for the gain (tag before-after).", "Top-down shot of the base or the supplies.", "Countdowns and resource numbers as overlay."],
    translateRules: ["Inventory lists collapse into one overlay line with the key number."],
    checks: [
      { id: "apocalypse_numbers", rule: "A time or resource number appears as overlay.", test: (s) => s.some((x) => /\d/.test(x.overlay ?? "")) },
    ],
    visualStyle: "gritty semi-realistic comic, desaturated palette with warning-orange accents",
    music: { palette: "low drone, industrial percussion, heartbeat pulse", bedDb: -16, preCliffSilenceSec: 0.6, cues: BASE_CUES("low drone, industrial percussion, heartbeat pulse") },
  },
  {
    id: "mystery",
    name: "Mystery / horror",
    matchTags: ["Horror", "Mystery", "Psychological", "Thriller", "Supernatural"],
    keywords: ["blood", "corpse", "whisper", "shadow", "murder", "ghost", "strange", "door", "missing", "scream", "dark"],
    payoff: "a reveal or a reversal of what the viewer believed",
    hookTypes: ["one wrong detail in a normal scene", "a sound or a line that should not be there"],
    beatTemplate: [
      { fn: "hook", purpose: "the wrong detail, shown first", music: "hook" },
      { fn: "setup", purpose: "the normal world and who is in it", music: "build" },
      { fn: "escalation", purpose: "investigation; a false sense of safety", music: "tension" },
      { fn: "payoff", purpose: "the scare or the reveal", music: "payoff" },
      { fn: "cliffhanger", purpose: "a question left open", music: "cliffhanger" },
    ],
    shotGrammar: ["Slow push-ins, point-of-view shots, partly hidden figures.", "One held moment of silence before the scare (tag silence)."],
    translateRules: ["Keep at most two clues; cut the rest even if the chapter lingers on them."],
    checks: [{ id: "mystery_silence", rule: "One shot holds silence before the scare (tag silence).", test: (s) => hasTag(s, "silence") }],
    visualStyle: "dark atmospheric comic, heavy shadows, cold muted colors",
    music: { palette: "ambient drone, dissonant strings, almost no melody", bedDb: -18, preCliffSilenceSec: 1.2, cues: BASE_CUES("ambient drone, dissonant strings, almost no melody") },
  },
  {
    id: "romance",
    name: "Romance",
    matchTags: ["Romance", "Slice of Life", "Drama"],
    keywords: ["kiss", "heart", "blush", "love", "wedding", "fiance", "husband", "wife", "date", "cheeks"],
    payoff: "a heart-flutter moment, or a misunderstanding cleared (or deepened)",
    hookTypes: ["a clashing first meeting line", "a public confession or rejection"],
    beatTemplate: [
      { fn: "hook", purpose: "the clash or the confession, shown first", music: "hook" },
      { fn: "setup", purpose: "who they are to each other; the misunderstanding", music: "build" },
      { fn: "escalation", purpose: "forced closeness", music: "tension" },
      { fn: "payoff", purpose: "the heart-flutter moment", music: "payoff" },
      { fn: "cliffhanger", purpose: "a rival, a secret or a misread look", music: "cliffhanger" },
    ],
    shotGrammar: ["Shot / reverse shot for key dialogue (tag reverse-shot).", "Tight two-shot for the flutter moment.", "Eye close-ups."],
    translateRules: ["A blush or racing heart described in prose becomes a close-up, not narration."],
    checks: [{ id: "romance_reverse", rule: "Key dialogue uses shot / reverse shot (2 or more shots tagged reverse-shot).", test: (s) => hasTag(s, "reverse-shot", 2) }],
    visualStyle: "soft shoujo anime, warm light, pastel palette",
    music: { palette: "piano and strings, gentle lo-fi", bedDb: -17, preCliffSilenceSec: 0.5, cues: BASE_CUES("piano and strings, gentle lo-fi") },
  },
];

export function getPreset(id?: string): GenrePreset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** Guess the preset from Royal Road tags, else from keyword counts in the chapter text. */
export function guessPreset(text: string, tags: string[] = []): GenrePreset {
  const lowerTags = tags.map((t) => t.toLowerCase());
  const byTag = PRESETS.find((p) => p.matchTags.some((t) => lowerTags.includes(t.toLowerCase())));
  if (byTag) return byTag;
  const lower = text.toLowerCase();
  let best = PRESETS[0];
  let bestScore = -1;
  for (const p of PRESETS) {
    const score = p.keywords.reduce((n, k) => n + (lower.match(new RegExp(`\\b${k.replace(/ /g, "\\s+")}\\b`, "g"))?.length ?? 0), 0)
      + (p.id === "system" ? (text.match(/\[[^\]\n]{3,80}\]/g)?.length ?? 0) * 2 : 0);
    if (score > bestScore) [best, bestScore] = [p, score];
  }
  return best;
}

/** The preset as prompt text. */
export function presetBrief(p: GenrePreset): string {
  return `Genre preset: ${p.name}
Core payoff the viewer comes for: ${p.payoff}
Hook types that work: ${p.hookTypes.join("; ")}
Beat template (adapt it to the chapter; you may use 4 to 7 beats):
${p.beatTemplate.map((b, i) => `  ${i + 1}. ${b.fn}: ${b.purpose} (music: ${b.music})`).join("\n")}
Shot grammar:
${p.shotGrammar.map((r) => `  - ${r}`).join("\n")}
Genre rules:
${[...p.translateRules, ...p.checks.map((c) => c.rule)].map((r) => `  - ${r}`).join("\n")}`;
}
