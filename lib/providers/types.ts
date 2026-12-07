import type { z } from "zod";
import type { ImageReview } from "../types";

export interface MediaFile {
  mime: string;
  data: Buffer;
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
  /** Voice names the speech() call accepts. */
  voices: { narrator: string; pool: string[] };
}

/** Rough public list prices in USD, used only for the pre-generation estimate. */
export const PRICE = {
  imageUsd: 0.034,
  ttsUsdPer1kChars: 0.02,
};
