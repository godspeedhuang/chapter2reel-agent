import { placeholderClip } from "../media/compose";
import { hashString, placeholderPng, silentWav } from "../media/encode";
import { recordUsage } from "../usage";
import type { MediaProvider } from "./types";

// No network calls. Images are seeded gradients, speech is silence sized to the text,
// and reviews pass on the first try about two times in three so the retry loop is exercised.
export const mockProvider: MediaProvider = {
  name: "mock",
  async json(req) {
    return req.schema.parse(req.mock());
  },
  async image({ prompt, aspect, label }) {
    await recordUsage("mock", {}, { images: 1 });
    const [w, h] = aspect === "9:16" ? [540, 960] : [960, 540];
    return { mime: "image/png", data: placeholderPng(w, h, label + prompt) };
  },
  async review({ image }) {
    const score = 55 + (hashString(image.data.subarray(-64).toString("hex")) % 45);
    return {
      score,
      passed: score >= 70,
      issues: score >= 70 ? [] : ["(mock) face does not match the reference sheet"],
    };
  },
  async speech({ text }) {
    await recordUsage("mock", {}, { ttsChars: text.length });
    const words = text.trim().split(/\s+/).length;
    const durationSec = Math.max(1.2, words / 2.6);
    return { wav: silentWav(durationSec), durationSec };
  },
  async video({ seconds }) {
    await recordUsage("mock", {}, { videoSec: seconds });
    return { mime: "video/mp4", data: await placeholderClip(seconds), interactionId: `mock-${Date.now()}` };
  },
  async editVideo({ seconds }) {
    await recordUsage("mock", {}, { videoSec: seconds });
    return { mime: "video/mp4", data: await placeholderClip(seconds), interactionId: `mock-${Date.now()}` };
  },
  voices: { narrator: "Narrator", pool: ["Voice-A", "Voice-B", "Voice-C", "Voice-D", "Voice-E", "Voice-F"] },
};
