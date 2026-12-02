import { createGeminiProvider } from "./gemini";
import { mockProvider } from "./mock";
import type { MediaProvider } from "./types";

let cached: MediaProvider | undefined;

// MEDIA_BACKEND=vertex: everything on Vertex. mock: placeholder images, critic and voice,
// but text (extraction, storyboard) still runs on Vertex.
export function getProvider(): MediaProvider {
  if (cached) return cached;
  const real = createGeminiProvider();
  cached = (process.env.MEDIA_BACKEND || "mock").toLowerCase() === "vertex" ? real : { ...mockProvider, json: real.json };
  return cached;
}

export type { MediaProvider } from "./types";
