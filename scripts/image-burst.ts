// Quota probe for the image model: fire N image requests, at most C in flight, each attempted ONCE
// (no retry), and report how many hit 429. Paid: about $0.034 per successful image.
// N=30 C=30 pnpm tsx --env-file-if-exists=.env.local scripts/image-burst.ts
// 2026-12-07 result, N=30 C=30 on global: 3 ok, 27 x 429 RESOURCE_EXHAUSTED. 2.5 Flash Image behaved the same.
// Cause: project quota GenContentImageGenRequestsPerMinutePerProjectPerBaseModelGlobal = 2/min, fixed by Google (raise returns 400 is_fixed).
import { GoogleGenAI, Modality } from "@google/genai";
import { mkdirSync, writeFileSync } from "node:fs";

const N = Number(process.env.N || 30);
const C = Number(process.env.C || N);
const MODEL = process.env.IMAGE_MODEL || "gemini-3.1-flash-lite-image";
const OUT = process.env.OUT || `data/image-burst/${new Date().toISOString().replace(/[:.]/g, "-")}`;
// Per-image price: output tokens per image x $30/M (1120 on 3.1 Flash-Lite Image, 1290 on 2.5 Flash Image).
const PER_IMAGE = MODEL.startsWith("gemini-2.5-flash-image") ? 0.039 : 0.034;
if (N * PER_IMAGE > 3) throw new Error(`N=${N} could cost over $3; refusing`);

const ai = new GoogleGenAI({
  vertexai: true,
  project: process.env.GOOGLE_CLOUD_PROJECT,
  location: process.env.MEDIA_LOCATION || "global",
});

type Row = { i: number; ok: boolean; ms: number; status?: number | string; msg?: string; outTok?: number; inTok?: number };

async function one(i: number): Promise<Row> {
  const s = Date.now();
  try {
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: [{ text: `anime-style 9:16 illustration of a mountain forge at dawn, variant ${i}` }] }],
      config: { responseModalities: [Modality.IMAGE], imageConfig: { aspectRatio: "9:16" } },
    });
    const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const u = res.usageMetadata ?? {};
    if (part?.inlineData?.data) writeFileSync(`${OUT}/img_${String(i).padStart(2, "0")}.png`, Buffer.from(part.inlineData.data, "base64"));
    return { i, ok: !!part, ms: Date.now() - s, inTok: u.promptTokenCount ?? 0, outTok: u.candidatesTokenCount ?? 0,
      status: part ? undefined : (res.candidates?.[0]?.finishReason ?? "no image") };
  } catch (e) {
    const err = e as { status?: number; code?: number; message?: string };
    return { i, ok: false, ms: Date.now() - s, status: err.status ?? err.code, msg: String(err.message ?? e).slice(0, 600) };
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const rows: Row[] = [];
  let next = 1;
  // C workers pull from a shared counter, so at most C requests are in flight.
  await Promise.all(Array.from({ length: Math.min(C, N) }, async () => {
    while (next <= N) rows.push(await one(next++));
  }));
  const wall = Date.now() - t0;
  rows.sort((a, b) => a.i - b.i);
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ N, C, MODEL, wall, rows }, null, 2));

  const ok = rows.filter((r) => r.ok);
  const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
  const usd = rows.reduce((a, r) => a + (r.inTok ?? 0) * 0.25e-6 + (r.outTok ?? 0) * 30e-6, 0);
  const fails: Record<string, number> = {};
  for (const r of rows.filter((r) => !r.ok)) fails[String(r.status)] = (fails[String(r.status)] ?? 0) + 1;
  console.log({ N, C, ok: ok.length, fails, p50ms: lat[Math.floor(lat.length / 2)], maxMs: lat.at(-1), wallMs: wall, usd: usd.toFixed(3), out: OUT });
  console.log("sample error:", rows.find((r) => r.msg)?.msg ?? "none");
}

main().catch((e) => { console.error(e); process.exit(1); });
