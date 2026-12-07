import { createHash } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import { recordUsage } from "../usage";
import type { MediaFile, VideoClip } from "./types";

// Gemini Omni video through the Vertex v1beta1 Interactions API (ADC only). Tried 2026-12-07 in
// scripts/video-sequence.ts: images must be gs:// URIs, so inputs are uploaded to GCS_BUCKET first (named by
// content hash, so a re-run reuses them). Reference mode: the storyboard panel plus character sheets in one
// request, with each image's role stated in the prompt; no task field. Requests run in the background and are
// polled, never resubmitted.

export const VIDEO_MODEL = () => process.env.VIDEO_MODEL || "gemini-omni-1.2-flash";
const PROJECT = () => process.env.GOOGLE_CLOUD_PROJECT || "the-ai-edge-final-project";
const BUCKET = () => process.env.GCS_BUCKET || "the-ai-edge-final-project-chapter2reel-data";
const POLL_MS = 10_000;
const TIMEOUT_MS = 12 * 60_000;

/** Quota, billing or permission errors: the caller stops the whole run instead of retrying (AGENTS.md). */
export class FatalMediaError extends Error {}

const auth = new GoogleAuth({ scopes: "https://www.googleapis.com/auth/cloud-platform" });
const token = async () => (await (await auth.getClient()).getAccessToken()).token!;

async function upload(f: MediaFile) {
  const name = `video-inputs/${createHash("sha1").update(f.data).digest("hex")}.${f.mime.includes("png") ? "png" : "jpg"}`;
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${BUCKET()}/o?uploadType=media&name=${encodeURIComponent(name)}`;
  const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${await token()}`, "Content-Type": f.mime }, body: new Uint8Array(f.data) });
  if (!r.ok) throw new Error(`GCS upload ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return { type: "image", uri: `gs://${BUCKET()}/${name}`, mime_type: f.mime };
}

type Interaction = { id?: string; status?: string; steps?: { content?: { type: string; data?: string }[] }[] };

const BASE = () => `https://aiplatform.googleapis.com/v1beta1/projects/${PROJECT()}/locations/global/interactions`;
const headers = async () => ({ Authorization: `Bearer ${await token()}`, "x-goog-user-project": PROJECT(), "Content-Type": "application/json" });

/** One background interaction: submit, poll until done (never resubmitted), meter the seconds, return the clip. */
async function interact(body: Record<string, unknown>, seconds: number): Promise<VideoClip> {
  const r = await fetch(BASE(), {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      model: VIDEO_MODEL(),
      background: true,
      ...body,
      response_format: [{ type: "video", aspect_ratio: "9:16", duration: `${seconds}s`, resolution: "720p", delivery: "inline" }],
    }),
  });
  let j = (await r.json()) as Interaction;
  if (!r.ok) {
    const msg = `Video request ${r.status}: ${JSON.stringify(j).slice(0, 400)}`;
    if (r.status === 429 || r.status === 403 || /billing|quota|RESOURCE_EXHAUSTED/i.test(msg)) throw new FatalMediaError(msg);
    throw new Error(msg);
  }
  const t0 = Date.now();
  while (j.status !== "completed") {
    if (j.status === "failed" || j.status === "cancelled") throw new Error(`Video ${j.status}: ${JSON.stringify(j).slice(0, 400)}`);
    if (Date.now() - t0 > TIMEOUT_MS) throw new Error(`Video timed out (interaction ${j.id} left running)`);
    await new Promise((res) => setTimeout(res, POLL_MS));
    j = (await (await fetch(`${BASE()}/${j.id}`, { headers: await headers() })).json()) as Interaction;
  }
  const v = j.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video" && c.data);
  if (!v?.data) throw new Error(`Video returned no clip: ${JSON.stringify(j).slice(0, 400)}`);
  // Billed per second of video; metered at the list estimate in PRICE (usage.ts).
  await recordUsage(VIDEO_MODEL(), {}, { videoSec: seconds });
  return { mime: "video/mp4", data: Buffer.from(v.data, "base64"), interactionId: j.id };
}

export async function omniVideo({ prompt, images, seconds }: { prompt: string; images: MediaFile[]; seconds: number }): Promise<VideoClip> {
  const input = [{ type: "text", text: prompt }, ...(await Promise.all(images.slice(0, 6).map(upload)))];
  return interact({ input }, seconds);
}

// Multi-turn edit: Omni keeps the earlier clip (stored server-side; store is left at its default) and changes
// only what the prompt names. Not yet tried against the real API (2026-12-07): whether duration may differ from
// the source clip, and how long an interaction stays editable, are unknown.
export async function omniEditVideo({ interactionId, prompt, seconds }: { interactionId: string; prompt: string; seconds: number }): Promise<VideoClip> {
  return interact({ previous_interaction_id: interactionId, input: [{ type: "text", text: prompt }] }, seconds);
}
