// The short-drama editor's knowledge, used in two places in the storyboard step:
//   1. as craft guidance inside the storyboard prompt (the writer drafts with it), and
//   2. as the persona of the editor agent that reviews the draft and writes notes (one revision).
// It is guidance, not rules: the model decides how to apply it. Only runtime and canon are firm.
// Business framing: the novel platform incubates IP cheaply and shows which stories readers follow
// (Project 1); the short drama is a second revenue stream on the same IP, sold on attention
// (free, ad-supported vertical platforms such as Hongguo). Each format grows the other.

export type Audience = "thrill" | "emotion" | "fans";
export type Pace = "fast" | "medium";
export type Latitude = "faithful" | "balanced" | "bold";

/** Three dials the platform editor can set. They become a few sentences of direction, not rules. */
export interface Direction {
  audience: Audience;
  pace: Pace;
  latitude: Latitude;
}

export const DEFAULT_DIRECTION: Direction = { audience: "thrill", pace: "fast", latitude: "balanced" };

export const DIRECTION_LABELS = {
  audience: { thrill: "Thrill seekers (male-skewed short-drama viewers)", emotion: "Emotion and relationships", fans: "Readers of the novel" },
  pace: { fast: "Fast", medium: "Medium" },
  latitude: { faithful: "Faithful", balanced: "Balanced", bold: "Bold" },
} as const;

const AUDIENCE_DIRECTION: Record<Audience, string> = {
  thrill:
    "This cut is for viewers who scroll short dramas for payoff: power, comeback, being proven right, danger. They give you 3 seconds. Open on the most charged moment you can find anywhere in the chapter (a threat, a humiliation, an impossible display of power, an ominous line) even if it comes late, then rewind. The lead must want something and be blocked by someone. End on a threat or a line that promises a clash. If the chapter's appeal is cleverness or warmth rather than power, keep that appeal and stage it as the payoff (the moment the plan lands, the moment someone is protected); do not bolt on a fight the story does not have. Example of the difference: a calm arrival scene opens instead on the warning that newcomers who walk alone do not last, then shows her arriving into that danger.",
  emotion:
    "This cut is for viewers who come for feelings and relationships. Center the episode on what two characters mean to each other: open on a charged look, a hurtful or tender line between them; the payoff is an emotional release; end on a doubt, a secret or a moment that could go either way. Example: a journey scene becomes the stranger who brought her here and the one kindness he shows her.",
  fans:
    "This cut is for readers of the novel. They know the world and want it done justice: keep the author's voice (a little more narration is fine), the signature lines, the rules of the world, and the order of events where it matters. The hook can be a moment fans would recognize; the ending can be the chapter's own question. Example: keep her inner wit in one or two narrated lines and the exact wording of the key dialogue.",
};

const PACE_DIRECTION: Record<Pace, string> = {
  fast: "Pace it fast: a turn or new information about every 10 seconds, short lines, no lingering.",
  medium: "Pace it with room to breathe: still a hook up front and a cut on the peak, but let one moment hold.",
};

const LATITUDE_DIRECTION: Record<Latitude, string> = {
  faithful: "Stay close to the chapter: reorder and compress, but invent nothing beyond connective lines.",
  balanced: "Reorder, compress and sharpen freely; small invented moments are fine if marked.",
  bold: "Treat the chapter as source material: restructure, merge, invent scenes if it makes a stronger episode, as long as characters and world stay true. Mark what is invented.",
};

export function directionText(d: Direction) {
  return [AUDIENCE_DIRECTION[d.audience], PACE_DIRECTION[d.pace], LATITUDE_DIRECTION[d.latitude]].join("\n");
}

/** How much of the spoken text may be narration for this audience (reported, not enforced). */
export function narrationTarget(d: Direction) {
  return d.audience === "fans" ? 0.35 : d.audience === "emotion" ? 0.2 : 0.15;
}

/** How many shots may carry voice-over for this audience, given as a budget in the prompt. */
export function narrationShots(d: Direction) {
  return d.audience === "fans" ? 3 : d.audience === "emotion" ? 2 : 1;
}

/** Craft knowledge of a senior editor at a vertical short-drama platform. */
export const SHORT_DRAMA_GUIDE = `How vertical short dramas work (what the platform's editors know):
- Who it is for: a free, ad-supported vertical video platform. Viewers scroll and swipe away within seconds. The platform judges an episode by three numbers: how many stay past the first 3 seconds, how many finish it, how many tap the next episode (an ad often plays in between, so the ending has to make them sit through it).
- The source: a web novel licensed from its author. Novels build slowly through prose and inner thoughts; an episode of about 60 seconds holds one core event, one to three scenes, and ends on a hook. One chapter is not automatically one episode: a dense chapter may hold two or three, a slow one may be worth less than one.
- Attention: open in the middle of motion or conflict, not on scenery or world-building. By about 10 seconds the viewer should know what the lead wants and what stands in the way. Keep something new arriving (a turn, a reveal, a raised stake) so there is never a reason to swipe. Land the payoff before the end, then cut on the highest point; the next episode picks up from there.
- The screen: a phone held upright, often with the sound off. Faces and close-ups read better than wide scenery; the picture and the subtitles must carry the story on their own. Novel-only material such as system windows, stats or technique names goes on screen as short overlay text, not read out.
- Translating the novel: a novel is told by a narrator; a drama is driven by characters talking and acting. On a phone this is also what holds attention: faces and short spoken lines (readable as subtitles with the sound off), each exchange a small question the viewer wants answered. Narration and inner thoughts become dialogue with someone in the scene, or action and reaction; side plots go; voice-over is the exception, kept for a line that only the author's voice can deliver. The moment the episode is built on should be findable in the chapter.
- Taste: what makes this particular story worth watching (its own appeal, characters and voice) matters more than any formula. Formula with nothing of the book in it is what viewers call "AI slop" and swipe past.`;
