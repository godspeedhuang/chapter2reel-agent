import { DIRECTION_LABELS, type Direction, SHORT_DRAMA_GUIDE, directionText, narrationShots } from "../adapt/brief";
import { type GenrePreset, presetBrief } from "../presets";
import type { Beat, Character, CharacterState, Project, Shot } from "../types";

export function charactersPrompt(p: Project) {
  return `You adapt web novels into anime-style motion comics.
Read the chapter and write character cards for the characters who appear on screen (2 to 4 of them, most important first).

Rules:
- id: lowercase slug of the name, e.g. "ling-qi".
- appearance: one flowing paragraph a character designer can draw from: age, build, face, eyes, hair (color, length, style), clothing, accessories, overall vibe. Keep what the text states; invent tasteful details only where the text is silent. No camera or pose instructions.
- personality: one sentence.
- states: always include {"id":"default","change":""}. Add one more state only if the chapter clearly shows the character in a very different outfit; describe only what changes.
- Write in English.

Visual style for the whole project: ${p.style}

Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
"""
${p.chapter?.text}
"""`;
}

// Storyboard: one writing call with the short-drama guidance and the editor's direction
// (lib/adapt/brief.ts), then the editor agent turns the draft into a decision card for the human.
// See docs/storyboard.md.

const SHOT_FIELDS = `Each shot:
- id: "S01", "S02", ...
- beatId: the beat it belongs to (B1, B2, ...).
- scene: a short location label; reuse the exact same label for shots in the same place.
- visual: what we see (composition, action, expression, lighting, background). Do NOT describe faces, hair or clothing; those come from the reference sheets. No text in the image.
- shotSize: extreme-wide | wide | medium | close-up | extreme-close-up.
- camera: movement and angle, e.g. "slow push in, low angle".
- narration: voice-over, usually "" (see the voice-over budget).
- dialogue: 1 to 3 lines that move the scene, each { speaker (a character id from the cast), line, source }. source is "" for a line the chapter already has; for a line you wrote from narration or inner thoughts, source is the exact chapter passage (5 to 25 words) it dramatizes.
- characters: ids on screen, as "id" or "id:stateId" for a non-default state. Use only ids from the cast.
- tags: any of reaction, ui-overlay, before-after, reverse-shot, silence, flashback, when they apply.
- overlay: short on-screen text (a system window, a countdown, a technique name), or "".
- sceneBreak: true when the location or time changes from the previous shot.
- durationSec: how long this shot stays on screen, 2 to 10 seconds, decided by what happens in it (see the timing guide).
- durationReason: a few words on why this length (e.g. "two-line exchange", "reaction beat", "establish the plaza", "hold on the payoff").`;

function castList(p: Project) {
  return p.characters.map((c) => `- ${c.id} (${c.name}, ${c.role}): ${c.personality}; states: ${c.states.map((s) => s.id).join(", ")}`).join("\n");
}

export function storyboardPrompt(p: Project, preset: GenrePreset, direction: Direction, targetShots: number | undefined, notes: string[] = [], previous?: string) {
  return `You are the head writer of a vertical short-drama adaptation of a licensed web novel. Write episode 1 as a storyboard.

WHO THIS CUT IS FOR (the most important instruction):
${directionText(direction)}

YOUR CORE JOB: DRAMATIZE. A novel is told by a narrator; a drama is driven by characters talking to each other and acting. Most of this chapter is narration and the lead's thoughts. Turn it into scenes:
- An inner thought becomes something the character says to someone present (or a visible action or reaction). If a second character is in the scene, use them: give the lead someone to push against.
- Background and world facts come out inside an exchange with some friction (a question, a tease, a refusal), not as explanation.
- Write new lines where the chapter has none, true to the characters and to what happens; cite the passage each one dramatizes in "source".
- Example of the move: narration "She hated not having a choice." becomes the lead asking the driver "Did anyone ask whether I wanted this?" and the driver answering "Nobody here asks, girl." Two lines, a relationship, a conflict, and still the book.
Why this is the attention move, and how to do it well:
- On a phone, a face saying a line holds a thumb better than a voice over scenery. Muted viewers read the subtitles, so keep each line short enough to read at a glance (about 12 words or fewer).
- Every exchange is a small hook: a question asked is a question the viewer wants answered. Give each exchange friction or a turn (a question, a refusal, a tease, a warning, a reveal), so something new lands about every 10 seconds.
- After a line that matters, cut to the listener's reaction (close-up, tag reaction): the reaction tells the viewer how to feel.
- End on a line, a look or a sting that leaves something open, never on a narrated summary such as "things would never be the same".

${SHORT_DRAMA_GUIDE}

Reference, not rules (use what helps this story, ignore what does not):
${presetBrief(preset)}

Fill the fields in this order:
1. hookCandidates: scan the WHOLE chapter and list the 3 to 5 most gripping moments for this audience (a line, an image, a threat, a reveal), each with a short exact quote and why it would stop a thumb. They can come from anywhere, including the end.
2. chosenHook: which candidate opens episode 1 and why. Prefer front-loading a later moment over opening on scenery or a quiet start.
3. beats (3 to 7) for episode 1: fn (hook | setup | escalation | payoff | cliffhanger), purpose, intensity 0 to 10, sourceQuote (5 to 25 words copied exactly from the chapter, or "" if invented), invented, musicRole (hook | build | tension | payoff | cliffhanger), targetSec.
4. shots: ${targetShots ? `about ${targetShots}` : "6 to 10"} shots in beat order, as many as the story needs: a new shot for each meaningful change of picture, not one per sentence.
${SHOT_FIELDS}

Timing (you are also the editor of the cut):
- The episode runs 50 to 70 seconds; where in that range is your call (a dense chapter nearer 70, a quiet one nearer 50). Give each beat a targetSec so the beats add up to it.
- Give each shot the length its content needs: a line of dialogue takes as long as it takes to say (about 2.5 words per second); a reaction close-up about 2 seconds; establishing a place about 3; the payoff moment can hold longer. Cut fast in the hook, let the payoff breathe. No padding: if a shot has nothing to show for 8 seconds, it should be shorter or split.
- Most shots carry dialogue (an exchange of 2 or 3 short lines); voice-over in at most ${narrationShots(direction)} shot(s). Everything else is dialogue, faces, action and overlay text.

Who is on screen (the shots become video clips, and a visible mouth moves whenever a voice plays):
- characters lists only who is visible. A dialogue speaker who is not in characters is off screen, heard only.
- In a voice-over shot, and while an off-screen character speaks, frame the visible characters so their mouths do not show: from behind, over the shoulder, turned away toward a window, hands or feet, or a wide shot. Say this framing in visual and camera.

Firm limits: 50 to 70 seconds; only characters from the cast; mark invented beats.

Cast (approved by the author):
${castList(p)}
${previous ? `\nYour previous draft:\n${previous}\n` : ""}${notes.length ? `\nNotes to address in this version:\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
"""
${p.chapter?.text}
"""

Remember: dramatize through the characters, and this cut is for ${DIRECTION_LABELS.audience[direction.audience]}.`;
}

/** The draft as compact text, for the editor agent and for the revision call. */
export function storyboardDigest(beats: Beat[], shots: Shot[]) {
  const b = beats.map((x) => `${x.id} ${x.fn} (intensity ${x.intensity}${x.invented ? ", invented" : ""}): ${x.purpose}`).join("\n");
  const s = shots
    .map((x) => `${x.id} [${x.beatId}] ${x.durationSec}s ${x.shotSize ?? ""} ${x.camera} | ${x.visual}${x.overlay ? ` | ON SCREEN: ${x.overlay}` : ""}${x.narration ? ` | VO: ${x.narration}` : ""}${x.dialogue.map((d) => ` | ${d.speaker}: ${d.line}${d.source ? " (dramatized)" : ""}`).join("")}`)
    .join("\n");
  return `Beats:\n${b}\nShots:\n${s}`;
}

export function decisionCardPrompt(p: Project, direction: Direction, digest: string, measured: string[]) {
  return `You are the story editor at a vertical short-drama platform. A writer has drafted episode 1 of an adaptation of a licensed web novel. You do not rewrite it. Your job is to brief the person who decides (the platform editor, and the author for anything that touches the book) so they can decide in under a minute without reading the whole storyboard.

${SHORT_DRAMA_GUIDE}

The direction this draft was written for:
${directionText(direction)}

Write the decision card, in plain language a busy person can scan:
- episodes: how this chapter splits into episodes of about 60 seconds (1 to 3): title, hook, cliffhanger, which part of the chapter each covers. The draft is episode 1.
- adaptationLog: each change from the chapter in the draft that the author should know about (op: find-hook | front-load | externalize | compress | amplify | cut-at-peak; what; why; source quote or "").
- logline: one sentence, what this episode is.
- opening: what the viewer sees and hears in the first 3 seconds, and why it holds them (or not).
- payoff: the moment the episode builds to.
- ending: where it cuts and what makes a viewer tap the next episode.
- viewerRisks: up to 3 places a viewer might swipe away, each with the reason (empty if none).
- canonChanges: up to 4 things that differ from the chapter (moved, cut, invented, toned up), so the author can object (empty if none).
- alternatives: 2 or 3 other cuts the decider could ask for instead, each different from the current direction. Each has a short label, the dials it implies (audience: thrill | emotion | fans, pace: fast | medium, latitude: faithful | balanced | bold; only the ones that change), and whatChanges: concretely how THIS episode would open, pay off and end differently.
- recommendation: one sentence, approve as is or which alternative and why.

Measured by code (facts, not opinions):
${measured.map((m) => `- ${m}`).join("\n")}

Draft:
${digest}

Chapter "${p.chapter?.chapterTitle}":
"""
${p.chapter?.text}
"""`;
}

export function sheetPrompt(p: Project, c: Character, s: CharacterState, fixNotes: string[]) {
  const base = `Character reference sheet for an anime production.
Three views of the SAME character side by side on a plain white background: front view, 90-degree side view, back view. Full body, neutral standing pose, even lighting, no text, no logos.
Style: ${p.style}.
Character: ${c.name}. ${c.appearance}`;
  const change = s.id === "default" ? "" : `\nThis is an outfit/state variant called "${s.id}". Keep the face, hair and body identical to the reference image. Change only: ${s.change}`;
  return base + change + fixNotes.map((n) => `\nFix from the last attempt: ${n}`).join("");
}

export function shotPrompt(p: Project, shot: Shot, refNames: string[], hasPrevious: boolean, fixNotes: string[]) {
  const refs = refNames.map((n, i) => `Image ${i + 1} is the reference sheet for ${n}.`).join(" ");
  const prev = hasPrevious ? ` The last image is the previous panel; keep the same setting, lighting and continuity.` : "";
  return `A single vertical 9:16 anime motion-comic panel. No text, no speech bubbles, no panel borders.
Style: ${p.style}.
${refs}${prev}
Draw every character exactly as in their reference sheet (same face, hair, eyes, outfit).
Location: ${shot.scene}.
Camera: ${shot.shotSize ? `${shot.shotSize} shot, ` : ""}${shot.camera}.
What happens: ${shot.visual}${hiddenMouth(shot) ? "\nNo visible character's mouth shows in this panel (seen from behind, turned away, or hands only): the voice in this shot is a voice-over or someone off screen." : ""}` + fixNotes.map((n) => `\nFix from the last attempt: ${n}`).join("");
}

/** A voice plays that no visible character speaks: narration, or a speaker who is off screen. */
function hiddenMouth(shot: Shot) {
  const on = new Set(shot.characters.map((c) => c.split(":")[0]));
  return !!shot.narration || shot.dialogue.some((d) => !on.has(d.speaker));
}

/** Prompt for one video clip. images[0] is the storyboard panel, the rest are sheets in `sheetNames` order. */
export function videoPrompt(p: Project, i: number, sheetNames: string[]) {
  const s = p.shots[i];
  const char = (id: string) => p.characters.find((c) => c.id === id.split(":")[0]);
  const name = (id: string) => char(id)?.name ?? id;
  const look = (ref: string) => {
    const c = char(ref);
    const st = c?.states.find((x) => x.id === (ref.split(":")[1] ?? "default"));
    return c && `${c.name}: ${c.appearance}${st?.change ? ` Now: ${st.change}` : ""}`;
  };
  const on = s.characters.map((c) => c.split(":")[0]);
  const off = [...new Set(s.dialogue.map((d) => d.speaker).filter((sp) => !on.includes(sp)))];
  const lines = s.dialogue
    .map((d) => on.includes(d.speaker)
      ? `${name(d.speaker)} (on screen, lips move) says: "${d.line}"`
      : `${name(d.speaker)} (OFF SCREEN, heard only, never shown) says: "${d.line}" Meanwhile ${on.map(name).join(" and ") || "nobody on screen"} keeps the mouth CLOSED and listens.`)
    .join("\n");
  const prev = p.shots[i - 1];
  const next = p.shots[i + 1];
  return [
    `Animated shot ${s.id} in this style: ${p.style}. Vertical 9:16, part of one continuous story.`,
    `Image 1: the FIRST FRAME of the video; start exactly from it.${sheetNames.map((n, k) => ` Image ${k + 2}: character reference sheet for ${n} (front, side, back), for looks only, not a frame.`).join("")}`,
    "ONE continuous shot with no cuts, no scene changes and no new locations inside the clip.",
    `On screen: ${on.map(name).join(", ") || "nobody"}.${off.length ? ` Off screen (heard only, never shown): ${off.map(name).join(", ")}.` : ""} Only the characters listed on screen appear; no other people, no faces in windows or the background.`,
    `Character looks, never change them:\n${[...s.characters, ...off].map(look).filter(Boolean).map((l) => `- ${l}`).join("\n")}`,
    prev && !s.sceneBreak && `Previous shot (already happened): ${prev.visual}`,
    `This shot: ${s.visual}`,
    `Camera: ${s.shotSize ? `${s.shotSize} shot, ` : ""}${s.camera}.`,
    lines && `Dialogue, in this order:\n${lines}`,
    s.narration && (lines
      ? "After the dialogue the rest of the clip is quiet: nobody speaks, all mouths stay closed, ambience only (a voice-over is added later)."
      : "Nobody speaks in this shot: no voices, all mouths closed, only ambience and sound effects (a voice-over is added later)."),
    next && `Next shot (do not show it): ${next.visual}`,
    lines && "Speak the lines continuously in order with no silent pause longer than 0.5 s; every line is fully spoken before the clip ends.",
    "Natural ambient sound. No on-screen text, no subtitles, no music.",
  ].filter(Boolean).join("\n");
}

export const SHEET_RUBRIC = `You are a strict art director reviewing a character reference sheet.
Check: the three views (front, side, back) show the same character; it matches the written description; anatomy is correct (hands, limbs, face); plain background; no text.`;

export const SHOT_RUBRIC = `You are a strict art director reviewing a motion-comic panel.
Check: each character matches their reference sheet (face, hair color and style, eyes, outfit); the panel matches the described action and camera; anatomy is correct; no stray text or speech bubbles; vertical composition reads clearly on a phone.`;
