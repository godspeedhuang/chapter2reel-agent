// Domain types for one adaptation project. Everything is stored as JSON under DATA_DIR.

export type GateId = "characters" | "storyboard" | "cost";

export interface Chapter {
  title: string;
  author: string;
  chapterTitle: string;
  sourceUrl?: string;
  text: string;
}

export interface CharacterState {
  /** Stable id, e.g. "default", "battle-robes". */
  id: string;
  /** What changes relative to the base look. Empty for the default state. */
  change: string;
  /** Relative path of the reference sheet image, once generated. */
  sheet?: string;
  review?: ImageReview;
  attempts?: number;
}

export interface Character {
  id: string; // slug, e.g. "ling-qi"
  name: string;
  role: string; // protagonist, mentor, ...
  /** Narrative description of the base look: age, build, face, hair, clothing, vibe. */
  appearance: string;
  personality: string;
  /** Voice name used by TTS. Filled when voices are assigned. */
  voice?: string;
  states: CharacterState[];
}

/** Dramatic function of a beat in a ~60 s vertical episode. */
export type BeatFn = "hook" | "setup" | "escalation" | "payoff" | "cliffhanger";
/** Music role a beat asks for. The genre preset maps each role to tracks in bgm/library.json. */
export type CueRole = "hook" | "build" | "tension" | "payoff" | "cliffhanger";
/** Adaptation operators: how web-novel storytelling is turned into short-drama storytelling. */
export type AdaptOp = "find-hook" | "front-load" | "externalize" | "compress" | "amplify" | "cut-at-peak";
/** Controlled shot tags that genre checks look for. */
export type ShotTag = "reaction" | "ui-overlay" | "before-after" | "reverse-shot" | "silence" | "flashback";

export interface Beat {
  id: string; // "B1"
  fn: BeatFn;
  /** What this beat must make the viewer feel or learn. */
  purpose: string;
  /** 0 to 10. The curve across beats is the episode's emotional arc. */
  intensity: number;
  /** Short verbatim quote from the chapter that this beat is based on. Empty only when invented. */
  sourceQuote: string;
  /** True when the beat is new material, not in the chapter. The author must see these. */
  invented: boolean;
  musicRole: CueRole;
  targetSec: number;
}

/** One adaptation decision, written for the author and the editor to review. */
export interface AdaptationNote {
  op: AdaptOp;
  what: string;
  why: string;
  /** Short quote of the affected source text, if any. */
  source?: string;
}

export interface EpisodePlanItem {
  n: number;
  title: string;
  hook: string;
  cliffhanger: string;
  /** Which part of the chapter this episode covers, in plain words. */
  covers: string;
}

export interface CheckResult {
  id: string;
  passed: boolean;
  /** Kept for compatibility; checks are hints for the editor agent and the human editor, never a forced rewrite. */
  hard: boolean;
  detail: string;
}

export type ShotSize = "extreme-wide" | "wide" | "medium" | "close-up" | "extreme-close-up";

/**
 * The editor agent's brief for the human reviewer: the storyboard translated into what a person needs
 * to decide in under a minute, plus other directions to choose from. The agent does not rewrite.
 */
export interface DecisionCard {
  /** One sentence: what this episode is. */
  logline: string;
  opening: string;
  payoff: string;
  ending: string;
  /** Where a viewer might swipe away, and why. */
  viewerRisks: string[];
  /** What changed from the book (moved, cut, invented), for the author's check. */
  canonChanges: string[];
  /** Other cuts the reviewer can pick; each maps to direction dials. */
  alternatives: { label: string; audience?: "thrill" | "emotion" | "fans"; pace?: "fast" | "medium"; latitude?: "faithful" | "balanced" | "bold"; whatChanges: string }[];
  recommendation: string;
}

export interface DialogueLine {
  speaker: string; // character id
  line: string;
  /** For a line written from narration or inner thoughts: the chapter passage it dramatizes (exact quote). */
  source?: string;
}

export interface Shot {
  id: string; // "S01"
  /** Short scene label, reused across shots in the same place. */
  scene: string;
  /** What we see: composition, action, lighting. No appearance details; those come from the sheets. */
  visual: string;
  camera: string; // e.g. "close-up, slow push in"
  narration: string;
  dialogue: DialogueLine[];
  /** Characters on screen as "characterId" or "characterId:stateId". */
  characters: string[];
  /** Do not use the previous shot as a reference (scene change). */
  sceneBreak: boolean;
  durationSec: number;
  /** Why the writer gave this shot its length (pacing). */
  durationReason?: string;
  /** Beat this shot belongs to. */
  beatId?: string;
  shotSize?: ShotSize;
  tags?: ShotTag[];
  /** On-screen text drawn over the panel, e.g. a system window "[Skill acquired]" or a countdown. */
  overlay?: string;
  image?: string;
  review?: ImageReview;
  attempts?: number;
  audio?: string;
  audioDurationSec?: number;
  /** Subtitle cues relative to the start of this shot. */
  cues?: { start: number; end: number; text: string }[];
  /** Video mode: the generated clip (720p, own dialogue and ambience) and its requested length. */
  clip?: string;
  clipSec?: number;
  /** Video mode: the Omni interaction that made the current clip; revise_shot_video edits from it. */
  clipInteraction?: string;
  /** Video mode: why the clip failed after a retry. The shot then falls back to Ken Burns. */
  clipError?: string;
  /** What the audio track holds: "full" = narration and dialogue (Ken Burns), "narration" = voice-over only (video). */
  voiceKind?: "full" | "narration";
}

/** "video": each shot is a generated video clip; "kenburns": the still panel with slow zoom or pan. */
export type RenderMode = "video" | "kenburns";

export interface ImageReview {
  score: number; // 0-100
  issues: string[];
  passed: boolean;
}

export interface CostEstimate {
  images: number;
  ttsCharacters: number;
  /** Expected spend (about 1.5 attempts per image). */
  usd: number;
  /** Worst case: every image takes all critic retries. */
  maxUsd: number;
  /** Video mode: seconds of generated video. */
  videoSec?: number;
  notes: string;
}

/** Metered spend for this project, from real API responses. Survives reloads with project.json. */
export interface Usage {
  /** Actual spend in USD: metered tokens times list prices. Cloud Billing reports hours later. */
  usd: number;
  images: number;
  ttsChars: number;
  videoSec?: number;
  models: Record<string, { calls: number; inputTokens: number; outputTokens: number; usd: number }>;
  /** Models with tokens but no known price (their spend is missing from usd). */
  unpriced?: string[];
}

export interface Project {
  id: string;
  createdAt: string;
  updatedAt: string;
  style: string;
  /** Genre preset id (lib/presets): reference material for the writer. Guessed from the chapter, editable. */
  presetId?: string;
  /** The platform editor's direction for the adaptation (lib/adapt/brief.ts). */
  direction?: { audience: "thrill" | "emotion" | "fans"; pace: "fast" | "medium"; latitude: "faithful" | "balanced" | "bold" };
  aspect: "9:16";
  chapter?: Chapter;
  characters: Character[];
  /** Short-drama adaptation of the chapter: episode plan, beat sheet for episode 1, decisions, checks. */
  adaptation?: {
    episodes: EpisodePlanItem[];
    beats: Beat[];
    log: AdaptationNote[];
    checks: CheckResult[];
    /** The editor agent's brief for the human reviewer. */
    card?: DecisionCard;
    /** Moments the writer considered for the opening, and the one it chose. */
    hookCandidates?: { moment: string; quote: string; why: string }[];
    chosenHook?: string;
    /** True when a draft outside 45 to 75 s was resized once (length only). */
    resized?: boolean;
    /** Estimated spoken runtime of episode 1 in seconds. */
    estSec: number;
  };
  shots: Shot[];
  gates: Record<GateId, { approved: boolean; at?: string; note?: string }>;
  cost?: CostEstimate;
  usage?: Usage;
  narratorVoice?: string;
  /** Default "video" (lib/media/timing.ts renderMode). */
  renderMode?: RenderMode;
  video?: string;
  /** Short log of what the agent did, newest last. Shown in the UI. */
  log: { at: string; message: string }[];
}
