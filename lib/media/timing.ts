import type { Project, RenderMode, Shot } from "../types";

// Timing for video mode, measured on Omni 1.2 clips (scripts/video-sequence.ts, 2026-12-07): the model speaks
// dialogue at about 3.2 words/s with 0.3 s between lines after 1 s of lead-in action. Narration is not voiced by
// the video model (it moved lips for it): the app's TTS narrator is mixed in 0.4 s after the dialogue.

export const renderMode = (p: Project): RenderMode => p.renderMode ?? "video";

/** Omni 1.2 accepts 3 to 15 s; 4 s is the shortest clip that still has room for action. */
const MIN_SEC = 4;
const MAX_SEC = 15;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Narration length before TTS has run (the mock TTS speaks at the same rate). */
export const narrationEstimate = (s: Pick<Shot, "narration">) => (s.narration ? words(s.narration) / 2.6 : 0);

/**
 * Clip length to request and where the narration starts. narrSec is the TTS narration length.
 * The writer's durationSec is kept when it is longer (a reaction hold, a cliffhanger beat).
 */
export function videoTiming(s: Pick<Shot, "dialogue" | "narration" | "durationSec">, narrSec: number) {
  const dialogue = s.dialogue.reduce((a, d) => a + words(d.line) / 3.2 + 0.3, 0);
  const narrAt = 1 + dialogue + (s.dialogue.length ? 0.4 : 0);
  const end = s.narration ? narrAt + narrSec : 1 + dialogue;
  const seconds = Math.min(MAX_SEC, Math.max(MIN_SEC, Math.ceil(Math.max(end + 0.5, s.durationSec || 0))));
  return { seconds, narrAt };
}

/** Length of a video-mode shot in the final cut: the clip, held on its last frame if the narration runs over. */
export function videoShotSeconds(s: Shot) {
  const { seconds, narrAt } = videoTiming(s, s.audioDurationSec ?? 0);
  const clip = s.clipSec ?? seconds;
  return s.narration ? Math.max(clip, narrAt + (s.audioDurationSec ?? 0) + 0.3) : clip;
}

/**
 * Subtitle cues for a video-mode shot, from the script text: dialogue at the measured speaking rate,
 * narration split by sentence over its real TTS length.
 * ponytail: dialogue timing is estimated; a Gemini audio pass on the clip would give exact times.
 */
export function videoCues(s: Shot, names: Map<string, string>, narrSec: number) {
  const cues: { start: number; end: number; text: string }[] = [];
  let t = 1;
  for (const d of s.dialogue) {
    const len = words(d.line) / 3.2;
    cues.push({ start: t, end: t + len, text: `${names.get(d.speaker) ?? d.speaker}: ${d.line}` });
    t += len + 0.3;
  }
  if (s.narration && narrSec > 0) {
    const parts = (s.narration.match(/[^.!?]+[.!?]*/g) ?? [s.narration]).map((x) => x.trim()).filter(Boolean);
    const total = parts.reduce((a, x) => a + words(x), 0) || 1;
    let at = videoTiming(s, narrSec).narrAt;
    for (const x of parts) {
      const len = (narrSec * words(x)) / total;
      cues.push({ start: at, end: at + len, text: x });
      at += len;
    }
  }
  return cues;
}

/** Video spend limit per episode (owner, 2026-12-07): $30, retries and redraws included. */
export const EPISODE_VIDEO_CAP_USD = Number(process.env.VIDEO_EPISODE_CAP_USD || 30);
