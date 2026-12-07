import { EPISODE_VIDEO_CAP_USD, renderMode } from "../media/timing";
import type { GateId, Project } from "../types";

// The state machine. It reads the project files and decides the one next step.
// The agent never decides the order itself: it asks for the plan, does next_action,
// and asks again. Idea borrowed from ArcReel's get_workflow_plan (ADR 0134).

export type StageId = "novel" | "characters" | "storyboard" | "render" | "preview";

export type NextAction =
  | { type: "load_chapter" }
  | { type: "extract_characters" }
  | { type: "request_approval"; gate: GateId }
  | { type: "generate_character_sheets"; pending: string[] }
  | { type: "write_storyboard" }
  | { type: "estimate_cost" }
  | { type: "render_shots"; pending: string[] }
  | { type: "synthesize_voices"; pending: string[] }
  | { type: "generate_shot_videos"; pending: string[] }
  | { type: "compose_video" }
  | { type: "done" };

export interface WorkflowPlan {
  stage: StageId;
  next_action: NextAction;
  /** Plain-language explanation the agent can relay. */
  why: string;
  progress: {
    chapter: boolean;
    characters: number;
    sheetsReady: number;
    sheetsTotal: number;
    shots: number;
    imagesReady: number;
    audioReady: number;
    /** Video mode only: shots with a clip, and shots that fell back to Ken Burns. */
    clipsReady: number;
    clipsFallback: number;
    video: boolean;
  };
  gates: Project["gates"];
  /** Items whose last review failed even after retries. Worth telling the user about. */
  flagged: string[];
}

export function computePlan(p: Project): WorkflowPlan {
  const states = p.characters.flatMap((c) => c.states.map((s) => ({ key: `${c.id}:${s.id}`, s })));
  const pendingSheets = states.filter((x) => !x.s.sheet).map((x) => x.key);
  const pendingImages = p.shots.filter((s) => !s.image).map((s) => s.id);
  const pendingAudio = p.shots.filter((s) => !s.audio).map((s) => s.id);
  const video = renderMode(p) === "video";
  const pendingClips = video ? p.shots.filter((s) => !s.clip && !s.clipError).map((s) => s.id) : [];
  const flagged = [
    ...states.filter((x) => x.s.review && !x.s.review.passed).map((x) => `character ${x.key}`),
    ...p.shots.filter((s) => s.review && !s.review.passed).map((s) => `shot ${s.id}`),
    ...(video ? p.shots.filter((s) => s.clipError).map((s) => `video ${s.id} (Ken Burns instead: ${s.clipError})`) : []),
  ];

  const progress = {
    chapter: !!p.chapter,
    characters: p.characters.length,
    sheetsReady: states.length - pendingSheets.length,
    sheetsTotal: states.length,
    shots: p.shots.length,
    imagesReady: p.shots.length - pendingImages.length,
    audioReady: p.shots.length - pendingAudio.length,
    clipsReady: p.shots.filter((s) => s.clip).length,
    clipsFallback: video ? p.shots.filter((s) => s.clipError).length : 0,
    video: !!p.video,
  };
  const base = { progress, gates: p.gates, flagged };

  if (!p.chapter)
    return { ...base, stage: "novel", next_action: { type: "load_chapter" }, why: "No chapter loaded yet." };
  if (p.characters.length === 0)
    return {
      ...base,
      stage: "characters",
      next_action: { type: "extract_characters" },
      why: "Chapter is loaded. Next, find the characters and write character cards.",
    };
  if (!p.gates.characters.approved)
    return {
      ...base,
      stage: "characters",
      next_action: { type: "request_approval", gate: "characters" },
      why: "Character cards are drafted. The user must approve them before the storyboard is written.",
    };
  if (p.shots.length === 0)
    return {
      ...base,
      stage: "storyboard",
      next_action: { type: "write_storyboard" },
      why: "The cast is approved. Next, write the storyboard.",
    };
  if (!p.gates.storyboard.approved)
    return {
      ...base,
      stage: "storyboard",
      next_action: { type: "request_approval", gate: "storyboard" },
      why: "The storyboard is drafted. The user must approve it before rendering.",
    };
  if (!p.cost)
    return {
      ...base,
      stage: "render",
      next_action: { type: "estimate_cost" },
      why: "Estimate what character sheets, shot images and voices will cost before spending anything.",
    };
  if (!p.gates.cost.approved)
    return {
      ...base,
      stage: "render",
      next_action: { type: "request_approval", gate: "cost" },
      why: `${video ? "Images, voices and video clips" : "Images and voices"} will cost about $${p.cost.usd.toFixed(2)} (at most $${p.cost.maxUsd.toFixed(2)} with every retry).${video ? ` Video stops at $${EPISODE_VIDEO_CAP_USD} per episode; shots past that use Ken Burns.` : ""} The user must approve the spend.`,
    };
  // Nothing paid happens above this line: every image and voice comes after the cost gate.
  if (pendingSheets.length)
    return {
      ...base,
      stage: "characters",
      next_action: { type: "generate_character_sheets", pending: pendingSheets },
      why: `${pendingSheets.length} character reference sheet(s) still need to be drawn.`,
    };
  if (pendingImages.length)
    return {
      ...base,
      stage: "render",
      next_action: { type: "render_shots", pending: pendingImages },
      why: `${pendingImages.length} shot image(s) still need to be rendered.`,
    };
  if (pendingAudio.length)
    return {
      ...base,
      stage: "render",
      next_action: { type: "synthesize_voices", pending: pendingAudio },
      why: `${pendingAudio.length} shot(s) still need narration and dialogue audio.`,
    };
  if (pendingClips.length)
    return {
      ...base,
      stage: "render",
      next_action: { type: "generate_shot_videos", pending: pendingClips },
      why: `${pendingClips.length} shot(s) still need a video clip (about a minute each, 4 at a time).`,
    };
  if (!p.video)
    return {
      ...base,
      stage: "preview",
      next_action: { type: "compose_video" },
      why: "All images and audio are ready. Compose the final video.",
    };
  return { ...base, stage: "preview", next_action: { type: "done" }, why: "The video is ready to watch." };
}
