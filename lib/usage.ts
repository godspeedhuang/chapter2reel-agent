import { updateProject } from "./store";
import { PRICE } from "./providers/types";
import type { Usage } from "./types";

// Metered spend: real token counts from Vertex usageMetadata times list prices.
// USD per 1M tokens, Vertex global standard tier (checked 2026-12-02; Google renames and reprices often).
// Image models bill output image tokens (1120 per 1K image on 3.1 Flash-Lite Image, so ~$0.034 each; checked
// 2026-12-03); TTS bills audio tokens.
export const TOKEN_PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash": { input: 1.5, output: 9 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-2.5-flash-image": { input: 0.3, output: 30 },
  "gemini-3.1-flash-lite-image": { input: 0.25, output: 30 },
  "gemini-2.5-flash-preview-tts": { input: 0.5, output: 10 },
  "gemini-2.5-flash-tts": { input: 0.5, output: 10 },
};

export function emptyUsage(): Usage {
  return { usd: 0, images: 0, ttsChars: 0, models: {} };
}

export function tokenUsd(model: string, input: number, output: number): number | undefined {
  const p = TOKEN_PRICES[model];
  return p && (input * p.input + output * p.output) / 1e6;
}

/** Add one call to the usage record. Pure, so it can be checked without the store. */
export function addUsage(
  u: Usage,
  model: string,
  tokens: { input?: number; output?: number },
  extra: { images?: number; ttsChars?: number; videoSec?: number } = {},
): Usage {
  const input = tokens.input ?? 0;
  const output = tokens.output ?? 0;
  const m = (u.models[model] ??= { calls: 0, inputTokens: 0, outputTokens: 0, usd: 0 });
  m.calls++;
  m.inputTokens += input;
  m.outputTokens += output;
  // Video bills per second, not per token.
  const usd = extra.videoSec ? (model === "mock" ? 0 : extra.videoSec * PRICE.videoUsdPerSec) : tokenUsd(model, input, output);
  if (usd === undefined) {
    // Unknown model: keep the tokens, flag it instead of guessing a price. Mock media costs nothing.
    if (model !== "mock" && !(u.unpriced ??= []).includes(model)) u.unpriced.push(model);
  } else {
    m.usd += usd;
    u.usd += usd;
  }
  u.images += extra.images ?? 0;
  u.ttsChars += extra.ttsChars ?? 0;
  if (extra.videoSec) u.videoSec = (u.videoSec ?? 0) + extra.videoSec;
  return u;
}

/** Record one model call against the current project. Never throws: metering must not break a run. */
export async function recordUsage(
  model: string,
  tokens: { input?: number; output?: number },
  extra?: { images?: number; ttsChars?: number; videoSec?: number },
) {
  try {
    await updateProject((p) => {
      p.usage = addUsage(p.usage ?? emptyUsage(), model, tokens, extra);
    });
  } catch (e) {
    console.warn("usage metering failed", e);
  }
}

/** Tokens from a @google/genai usageMetadata. Thinking tokens bill as output. */
export function genaiTokens(u?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }) {
  return { input: u?.promptTokenCount ?? 0, output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) };
}
