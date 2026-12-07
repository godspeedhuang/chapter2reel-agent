import { createGeminiProvider } from "./gemini";
import { mockProvider } from "./mock";
import type { MediaProvider } from "./types";

let cached: MediaProvider | undefined;

// MEDIA_BACKEND=vertex: everything on Vertex. mock: placeholder images, critic and voice,
// but text (extraction, storyboard) still runs on Vertex.
export function getProvider(): MediaProvider {
  if (cached) return cached;
  const real = createGeminiProvider();
  // offline: text is mocked too (free, no network), for checking the pipeline end to end.
  const backend = (process.env.MEDIA_BACKEND || "mock").toLowerCase();
  cached = backend === "vertex" ? real : backend === "offline" ? mockProvider : { ...mockProvider, json: real.json };
  return cached;
}

export type { MediaProvider } from "./types";
