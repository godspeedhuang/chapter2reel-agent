import { GoogleGenAI, Modality } from "@google/genai";
import { z } from "zod";
import { pcmToWav, wavDuration } from "../media/encode";
import { genaiTokens, recordUsage } from "../usage";
import { omniEditVideo, omniVideo } from "./omni";
import type { MediaFile, MediaProvider } from "./types";

// Vertex AI through ADC (gcloud auth application-default login); the org disallows API keys.
// Images and TTS run in MEDIA_LOCATION, text (json + critic) in GOOGLE_CLOUD_LOCATION; both default to global
// (Gemini 3.x text and image models are served from global only).
// Model names are env-configurable because Google renames preview models often.

export const TEXT_MODEL = () => process.env.TEXT_MODEL || "gemini-3.5-flash-lite";
const IMAGE_MODEL = () => process.env.IMAGE_MODEL || "gemini-3.1-flash-lite-image";
const TTS_MODEL = () => process.env.TTS_MODEL || "gemini-2.5-flash-preview-tts";

function inline(f: MediaFile) {
  return { inlineData: { mimeType: f.mime, data: f.data.toString("base64") } };
}

function stripFences(s: string) {
  return s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
}

const ReviewSchema = z.object({
  score: z.number().min(0).max(100),
  issues: z.array(z.string()),
});

// Vertex answers 400 INVALID_ARGUMENT when a large array of objects carries minItems/maxItems (the one-call
// storyboard schema), so the bounds are dropped from the schema sent to the model. Zod still checks them on parse.
function responseSchema(schema: z.ZodType) {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== "object") return node;
    return Object.fromEntries(Object.entries(node).filter(([k]) => k !== "minItems" && k !== "maxItems").map(([k, v]) => [k, strip(v)]));
  };
  return strip(z.toJSONSchema(schema));
}

function vertex(location: string) {
  return new GoogleGenAI({ vertexai: true, project: process.env.GOOGLE_CLOUD_PROJECT, location });
}

export function createGeminiProvider(): MediaProvider {
  const ai = vertex(process.env.MEDIA_LOCATION || "global");
  const textAi = vertex(process.env.GOOGLE_CLOUD_LOCATION || "global");

  async function json<T>(prompt: string, schema: z.ZodType<T>, images: MediaFile[] = [], model = TEXT_MODEL()): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await textAi.models.generateContent({
        model,
        contents: [{ role: "user", parts: [...images.map(inline), { text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: responseSchema(schema),
          temperature: 0.7,
        },
      });
      await recordUsage(model, genaiTokens(res.usageMetadata));
      try {
        return schema.parse(JSON.parse(stripFences(res.text ?? "")));
      } catch (e) {
        lastError = e;
      }
    }
    throw new Error(`Model returned JSON that does not match the schema: ${String(lastError)}`);
  }

  return {
    name: "vertex",
    json: (req) => json(req.prompt, req.schema, req.images, req.model || undefined),

    async image({ prompt, refs, aspect }) {
      const res = await ai.models.generateContent({
        model: IMAGE_MODEL(),
        contents: [{ role: "user", parts: [...refs.map(inline), { text: prompt }] }],
        config: { responseModalities: [Modality.IMAGE], imageConfig: { aspectRatio: aspect } },
      });
      const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      await recordUsage(IMAGE_MODEL(), genaiTokens(res.usageMetadata), { images: part ? 1 : 0 });
      if (!part?.inlineData?.data) {
        const why = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? "no image returned";
        throw new Error(`Image generation failed: ${why}`);
      }
      return { mime: part.inlineData.mimeType || "image/png", data: Buffer.from(part.inlineData.data, "base64") };
    },

    async review({ image, refs, rubric }) {
      const prompt = `${rubric}

The LAST image is the one to review. Any earlier images are reference sheets it must match.
Return JSON: {"score": 0-100, "issues": ["short, concrete problems"]}. Score 70+ means usable.`;
      const r = await json(prompt, ReviewSchema, [...refs, image]);
      return { score: r.score, issues: r.issues, passed: r.score >= 70 };
    },

    async speech({ text, voice }) {
      const res = await ai.models.generateContent({
        model: TTS_MODEL(),
        contents: [{ role: "user", parts: [{ text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      });
      await recordUsage(TTS_MODEL(), genaiTokens(res.usageMetadata), { ttsChars: text.length });
      const data = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
      if (!data) throw new Error("Speech generation returned no audio");
      // Gemini TTS returns raw 24 kHz 16-bit mono PCM.
      const wav = pcmToWav(Buffer.from(data, "base64"), 24000);
      return { wav, durationSec: wavDuration(wav) };
    },

    video: omniVideo,
    editVideo: omniEditVideo,

    voices: {
      narrator: "Charon",
      pool: ["Kore", "Puck", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr", "Enceladus"],
    },
  };
}
