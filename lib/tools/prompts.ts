import type { Character, CharacterState, Project, Shot } from "../types";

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

export function storyboardPrompt(p: Project, targetShots: number) {
  const cast = p.characters
    .map((c) => `- ${c.id} (${c.name}, ${c.role}); states: ${c.states.map((s) => s.id).join(", ")}`)
    .join("\n");
  return `You are the storyboard artist for a vertical (9:16) anime motion comic of about 60 to 90 seconds.
Turn the chapter into exactly ${targetShots} shots that tell its core story beat with a clear hook at the start and a cliffhanger or emotional beat at the end.

Rules for each shot:
- id: "S01", "S02", ...
- scene: a short location label; reuse the exact same label for shots in the same place.
- visual: what we see (composition, action, expression, lighting, background). Do NOT describe faces, hair or clothing; those come from the reference sheets.
- camera: shot size and movement, e.g. "close-up, slow push in", "wide establishing shot, slow pan right".
- narration: 1 or 2 short sentences of voice-over, in English, in the novel's voice. Can be "" if the dialogue carries the shot.
- dialogue: only lines that are in the chapter (lightly trimmed). speaker must be a character id from the cast.
- characters: ids on screen, as "id" or "id:stateId" for a non-default state. Use only ids from the cast. Can be empty.
- sceneBreak: true when the location or time changes from the previous shot.
- durationSec: 4 to 10.
Keep the total spoken text under about 180 words.

Cast:
${cast}

Chapter "${p.chapter?.chapterTitle}" from "${p.chapter?.title}":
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
