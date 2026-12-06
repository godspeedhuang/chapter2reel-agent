import { type GenrePreset, SHORT_DRAMA_RULES, TRANSLATE_RULES, presetBrief } from "../presets";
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

// Storyboard = two steps. Step 1 adapts the chapter into a short-drama beat sheet (the narrative layer
// the editor approves); step 2 turns the beats into shots (the visual layer). See docs/storyboard.md.

const ADAPT_OPS = `Adaptation operators (web-novel storytelling to short-drama storytelling). Log every one you apply:
- find-hook: pick the single most emotional, most visual moment as the episode's core.
- front-load: move that moment (or a flash-forward of it) to the first 3 seconds, then rewind.
- externalize: turn inner monologue and description into faces, actions, short lines or on-screen overlays.
- compress: cut side plots, merge scenes and minor characters.
- amplify: sharpen the conflict, make each character's label obvious, make the payoff explicit.
- cut-at-peak: end the episode at the emotional peak, not where the chapter ends; the rest goes to the next episode.`;

export function beatSheetPrompt(p: Project, preset: GenrePreset, fixNotes: string[] = []) {
  const cast = p.characters.map((c) => `- ${c.id} (${c.name}, ${c.role}): ${c.personality}`).join("\n");
  return `You are the head writer of a vertical short-drama platform (episodes of about 60 seconds, viewers swipe away within 3 seconds if nothing happens).
A web-novel chapter has been licensed from its author. Adapt it: web novels build slowly through prose and inner thoughts; short dramas start at the conflict and end on a cliffhanger.

Do three things:
1. candidates: list 3 to 8 emotional moments in the chapter, each with a short verbatim quote and an intensity from 0 to 10.
2. episodes: split the chapter into 1 to 3 episodes of about 60 seconds. Each has a title, its hook, its cliffhanger and which part of the chapter it covers. Most chapters hold more than one episode; do not force the whole chapter into one.
3. For EPISODE 1 only: beats (4 to 7) and adaptationLog.
   Each beat: fn (hook | setup | escalation | payoff | cliffhanger), purpose, intensity (0 to 10), sourceQuote (a verbatim phrase of 5 to 25 words copied exactly from the chapter), invented (true only if the beat is not in the chapter; then sourceQuote is ""), musicRole (hook | build | tension | payoff | cliffhanger), targetSec (beats sum to 50 to 70).
   adaptationLog: one entry per decision, written so the novel's author understands what changed and why: op, what, why, source (short quote of the affected text, or "").

${ADAPT_OPS}

Short-drama rules (checked by code):
${SHORT_DRAMA_RULES.map((r) => `- ${r}`).join("\n")}

Web-novel translation rules:
${TRANSLATE_RULES.map((r) => `- ${r}`).join("\n")}

${presetBrief(preset)}

Approved cast (the author has signed off on these characters; do not add new ones):
${cast}
${fixNotes.length ? `\nThe last draft failed these checks. Fix them:\n${fixNotes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
"""
${p.chapter?.text}
"""`;
}

export function storyboardPrompt(p: Project, preset: GenrePreset, beats: Beat[], targetShots: number, fixNotes: string[] = []) {
  const cast = p.characters
    .map((c) => `- ${c.id} (${c.name}, ${c.role}); states: ${c.states.map((s) => s.id).join(", ")}`)
    .join("\n");
  const beatList = beats
    .map((b) => `- ${b.id} ${b.fn} (intensity ${b.intensity}, about ${b.targetSec} s): ${b.purpose}${b.sourceQuote ? ` | source: "${b.sourceQuote}"` : " | invented"}`)
    .join("\n");
  return `You are the storyboard artist for a vertical (9:16) anime motion comic, episode 1 of a short-drama adaptation.
The beat sheet below is approved by the editor. Turn it into exactly ${targetShots} shots, in beat order. Every beat gets at least one shot; shot 1 belongs to the first beat and the last shot to the last beat.

Rules for each shot:
- id: "S01", "S02", ...
- beatId: the beat it belongs to (B1, B2, ...).
- scene: a short location label; reuse the exact same label for shots in the same place.
- visual: what we see (composition, action, expression, lighting, background). Do NOT describe faces, hair or clothing; those come from the reference sheets. No text in the image.
- camera: shot size and movement. Match the intensity: wide or medium and slow for low intensity, close-up and faster push for high intensity.
- narration: voice-over in the novel's voice, at most 1 short sentence, "" when the picture or dialogue carries it. Narration must stay under 40% of all spoken words.
- dialogue: lines from the chapter, lightly trimmed. speaker must be a character id from the cast.
- characters: ids on screen, as "id" or "id:stateId" for a non-default state. Use only ids from the cast.
- tags: any of reaction, ui-overlay, before-after, reverse-shot, silence, flashback, when they apply.
- overlay: short on-screen text drawn over the panel (a system window, a countdown, a technique name), or "".
- sceneBreak: true when the location or time changes from the previous shot.
- durationSec: 3 to 10.
Spoken text (narration plus dialogue) totals 130 to 180 words, so the episode runs 50 to 70 seconds.

${presetBrief(preset)}

Beat sheet:
${beatList}

Cast:
${cast}
${fixNotes.length ? `\nThe last draft failed these checks. Fix them:\n${fixNotes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}" (for exact dialogue):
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
Camera: ${shot.camera}.
What happens: ${shot.visual}` + fixNotes.map((n) => `\nFix from the last attempt: ${n}`).join("");
}

export const SHEET_RUBRIC = `You are a strict art director reviewing a character reference sheet.
Check: the three views (front, side, back) show the same character; it matches the written description; anatomy is correct (hands, limbs, face); plain background; no text.`;

export const SHOT_RUBRIC = `You are a strict art director reviewing a motion-comic panel.
Check: each character matches their reference sheet (face, hair color and style, eyes, outfit); the panel matches the described action and camera; anatomy is correct; no stray text or speech bubbles; vertical composition reads clearly on a phone.`;
