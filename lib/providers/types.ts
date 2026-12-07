import type { z } from "zod";
import type { ImageReview } from "../types";

export interface MediaFile {
  mime: string;
  data: Buffer;
}

/** A generated clip. interactionId names the Omni turn, so a later edit can continue from it. */
export interface VideoClip extends MediaFile {
  interactionId?: string;
}

export interface JsonRequest<T> {
  /** Short label for logs and the mock provider, e.g. "extract_characters". */
  task: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Used by the mock provider instead of calling a model. */
  mock: () => T;
  images?: MediaFile[];
  /** Text model for this call; defaults to TEXT_MODEL. */
  model?: string;
}

export interface MediaProvider {
  name: "mock" | "vertex";
  json<T>(req: JsonRequest<T>): Promise<T>;
  image(req: { prompt: string; refs: MediaFile[]; aspect: "9:16" | "16:9"; label: string }): Promise<MediaFile>;
  review(req: { image: MediaFile; refs: MediaFile[]; rubric: string }): Promise<ImageReview>;
  speech(req: { text: string; voice: string }): Promise<{ wav: Buffer; durationSec: number }>;
  /** A 9:16 video clip with its own dialogue and ambience; images are the panel, then character sheets. */
  video(req: { prompt: string; images: MediaFile[]; seconds: number }): Promise<VideoClip>;
  /** Follow-up edit of an earlier clip (Omni multi-turn): the model keeps what the prompt does not mention. */
  editVideo(req: { interactionId: string; prompt: string; seconds: number }): Promise<VideoClip>;
  /** Voice names the speech() call accepts. */
  voices: { narrator: string; pool: string[] };
}

/** Rough public list prices in USD, used only for the pre-generation estimate. */
export const PRICE = {
  imageUsd: 0.034,
  ttsUsdPer1kChars: 0.02,
  /** Gemini Omni 1.2 Flash, 720p; estimate from round 1 (2026-12-07), not yet checked against the bill. */
  videoUsdPerSec: 0.15,
};
