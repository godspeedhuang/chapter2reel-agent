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

export interface DialogueLine {
  speaker: string; // character id
  line: string;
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
  image?: string;
  review?: ImageReview;
  attempts?: number;
  audio?: string;
  audioDurationSec?: number;
  /** Subtitle cues relative to the start of this shot. */
  cues?: { start: number; end: number; text: string }[];
}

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
  notes: string;
}

/** Metered spend for this project, from real API responses. Survives reloads with project.json. */
export interface Usage {
  /** Actual spend in USD: metered tokens times list prices. Cloud Billing reports hours later. */
  usd: number;
  images: number;
  ttsChars: number;
  models: Record<string, { calls: number; inputTokens: number; outputTokens: number; usd: number }>;
  /** Models with tokens but no known price (their spend is missing from usd). */
  unpriced?: string[];
}

export interface Project {
  id: string;
  createdAt: string;
  updatedAt: string;
  style: string;
  aspect: "9:16";
  chapter?: Chapter;
  characters: Character[];
  shots: Shot[];
  gates: Record<GateId, { approved: boolean; at?: string; note?: string }>;
  cost?: CostEstimate;
  usage?: Usage;
  narratorVoice?: string;
  video?: string;
  /** Short log of what the agent did, newest last. Shown in the UI. */
  log: { at: string; message: string }[];
}
