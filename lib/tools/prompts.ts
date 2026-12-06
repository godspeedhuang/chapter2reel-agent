import { type Direction, SHORT_DRAMA_GUIDE, directionText } from "../adapt/brief";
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
- narration: voice-over in the novel's voice, or "".
- dialogue: lines, mostly from the chapter. speaker must be a character id from the cast.
- characters: ids on screen, as "id" or "id:stateId" for a non-default state. Use only ids from the cast.
- tags: any of reaction, ui-overlay, before-after, reverse-shot, silence, flashback, when they apply.
- overlay: short on-screen text (a system window, a countdown, a technique name), or "".
- sceneBreak: true when the location or time changes from the previous shot.
- durationSec: 3 to 10.`;

function castList(p: Project) {
  return p.characters.map((c) => `- ${c.id} (${c.name}, ${c.role}): ${c.personality}; states: ${c.states.map((s) => s.id).join(", ")}`).join("\n");
}

export function storyboardPrompt(p: Project, preset: GenrePreset, direction: Direction, targetShots: number, notes: string[] = [], previous?: string) {
  return `You are the head writer of a vertical short-drama adaptation of a licensed web novel. Write episode 1 as a storyboard.

${SHORT_DRAMA_GUIDE}

Direction from the platform editor for this cut:
${directionText(direction)}

Reference, not rules (use what helps this story, ignore what does not):
${presetBrief(preset)}

What to write:
1. episodes: how this chapter splits into episodes of about 60 seconds (1 to 3), each with a title, its hook, its cliffhanger and which part of the chapter it covers. Decide by how much happens, not by the chapter boundary.
2. For episode 1:
   - beats (3 to 7): the turns of the episode. Each: fn (hook | setup | escalation | payoff | cliffhanger), purpose, intensity 0 to 10, sourceQuote (5 to 25 words copied exactly from the chapter, or "" if invented), invented (true or false), musicRole (hook | build | tension | payoff | cliffhanger), targetSec.
   - adaptationLog: each choice the author should know about (op: find-hook | front-load | externalize | compress | amplify | cut-at-peak; what; why; source quote or "").
   - shots: about ${targetShots} shots in beat order, 50 to 70 seconds of speech in total (about 130 to 180 spoken words).
${SHOT_FIELDS}

Firm limits: about 60 seconds; only characters from the cast; mark anything invented.

Cast (approved by the author):
${castList(p)}
${previous ? `\nYour previous draft:\n${previous}\n` : ""}${notes.length ? `\nNotes to address in this version:\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
"""
${p.chapter?.text}
"""`;
}

/** The draft as compact text, for the editor agent and for the revision call. */
export function storyboardDigest(beats: Beat[], shots: Shot[]) {
  const b = beats.map((x) => `${x.id} ${x.fn} (intensity ${x.intensity}${x.invented ? ", invented" : ""}): ${x.purpose}`).join("\n");
  const s = shots
    .map((x) => `${x.id} [${x.beatId}] ${x.shotSize ?? ""} ${x.camera} | ${x.visual}${x.overlay ? ` | ON SCREEN: ${x.overlay}` : ""}${x.narration ? ` | VO: ${x.narration}` : ""}${x.dialogue.map((d) => ` | ${d.speaker}: ${d.line}`).join("")}`)
    .join("\n");
  return `Beats:\n${b}\nShots:\n${s}`;
}

export function decisionCardPrompt(p: Project, direction: Direction, digest: string, measured: string[]) {
  return `You are the story editor at a vertical short-drama platform. A writer has drafted episode 1 of an adaptation of a licensed web novel. You do not rewrite it. Your job is to brief the person who decides (the platform editor, and the author for anything that touches the book) so they can decide in under a minute without reading the whole storyboard.

${SHORT_DRAMA_GUIDE}

The direction this draft was written for:
${directionText(direction)}

Write the decision card, in plain language a busy person can scan:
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
What happens: ${shot.visual}` + fixNotes.map((n) => `\nFix from the last attempt: ${n}`).join("");
}

export const SHEET_RUBRIC = `You are a strict art director reviewing a character reference sheet.
Check: the three views (front, side, back) show the same character; it matches the written description; anatomy is correct (hands, limbs, face); plain background; no text.`;

export const SHOT_RUBRIC = `You are a strict art director reviewing a motion-comic panel.
Check: each character matches their reference sheet (face, hair color and style, eyes, outfit); the panel matches the described action and camera; anatomy is correct; no stray text or speech bubbles; vertical composition reads clearly on a phone.`;
