import { createVertex } from "@ai-sdk/google-vertex";
import { BuiltInAgent, defineTool } from "@copilotkit/runtime/v2";
import { z } from "zod";
import { TEXT_MODEL } from "../providers/gemini";
import * as t from "../tools";
import { recordUsage } from "../usage";

// Server tools wrap lib/tools. Errors are returned as data so the agent can read the
// reason and recover instead of the run failing.
function safe<A>(fn: (a: A) => Promise<unknown>) {
  return async (a: A) => {
    try {
      return await fn(a);
    } catch (e) {
      console.error("[tool error]", e);
      return { error: e instanceof Error ? e.message : String(e), next: (await t.getWorkflowPlan()).next_action };
    }
  };
}

const tools = [
  defineTool({
    name: "get_workflow_plan",
    description:
      "Authoritative project state and the ONE next action to take. Call it first, and again after every step.",
    parameters: z.object({}),
    execute: safe(() => t.getWorkflowPlan()),
  }),
  defineTool({
    name: "load_chapter",
    description:
      "Start a new project from a chapter. Omit text to use the bundled demo chapter (Forge of Destiny, prologue). This clears the current project.",
    parameters: z.object({ text: z.string().optional(), title: z.string().optional() }),
    execute: safe((a) => t.loadChapter(a)),
  }),
  defineTool({
    name: "extract_characters",
    description: "Read the chapter and draft character cards (appearance, personality, outfit states).",
    parameters: z.object({}),
    execute: safe(() => t.extractCharacters()),
  }),
  defineTool({
    name: "update_character",
    description: "Edit a character card. Changing appearance clears that character's sheets and the shots that use them.",
    parameters: z.object({
      id: z.string(),
      name: z.string().optional(),
      appearance: z.string().optional(),
      personality: z.string().optional(),
    }),
    execute: safe((a) => t.updateCharacter(a)),
  }),
  defineTool({
    name: "generate_character_sheets",
    description:
      "Draw three-view reference sheets for the characters (only after the cost is approved). Each sheet is reviewed by a vision critic and redrawn up to 2 times if it scores under 70. Pass ids (\"id\" or \"id:state\") to redraw specific ones, and note to steer a redraw, e.g. 'colder expression'.",
    parameters: z.object({ ids: z.array(z.string()).optional(), note: z.string().optional() }),
    execute: safe((a) => t.generateCharacterSheets(a)),
  }),
  defineTool({
    name: "list_presets",
    description: "List the genre presets (house styles for the short-drama adaptation: beat template, hook types, shot grammar, music pack).",
    parameters: z.object({}),
    execute: safe(async () => t.listPresets()),
  }),
  defineTool({
    name: "set_preset",
    description: "Set the genre reference the editor chose (system, cultivation, apocalypse, mystery, romance): tone, shot and music references for the writer, not rules. Clears the current storyboard.",
    parameters: z.object({ id: z.string() }),
    execute: safe((a) => t.setPreset(a)),
  }),
  defineTool({
    name: "set_direction",
    description:
      "Set the platform editor's direction for the adaptation: audience (thrill = short-drama viewers who come for payoff, emotion = relationships and feelings, fans = readers of the novel), pace (fast, medium), latitude (faithful, balanced, bold). Applies to the next write_storyboard. Defaults: thrill, fast, balanced.",
    parameters: z.object({ audience: z.enum(["thrill", "emotion", "fans"]).optional(), pace: z.enum(["fast", "medium"]).optional(), latitude: z.enum(["faithful", "balanced", "bold"]).optional() }),
    execute: safe((a) => t.setDirection(a)),
  }),
  defineTool({
    name: "choose_alternative",
    description: "The editor picked one of the other cuts on the decision card (1-based n). Applies its direction and rewrites the storyboard. Optional note adds the editor's own words.",
    parameters: z.object({ n: z.number().int().min(1).max(3), note: z.string().optional() }),
    execute: safe((a) => t.chooseAlternative(a)),
  }),
  defineTool({
    name: "write_storyboard",
    description:
      "Write episode 1 as a storyboard for a vertical short-drama platform (6 to 10 shots and 50 to 70 seconds, as the content needs; targetShots only if the editor asks for a number): a writer drafts with short-drama guidance and the current direction, then a story editor turns the draft into a decision card for the human (logline, opening, payoff, ending, viewer risks, changes to the book, 2 or 3 other cuts). Also returns the episode plan for the chapter. Pass note to steer it, e.g. 'open on the duel'.",
    parameters: z.object({ targetShots: z.number().int().min(4).max(12).optional(), note: z.string().optional() }),
    execute: safe((a) => t.writeStoryboard(a)),
  }),
  defineTool({
    name: "update_shot",
    description: "Edit one shot's visual, camera, narration or dialogue. Clears the image or audio that depends on it.",
    parameters: z.object({
      id: z.string(),
      visual: z.string().optional(),
      camera: z.string().optional(),
      narration: z.string().optional(),
      dialogue: z.array(z.object({ speaker: z.string(), line: z.string() })).optional(),
      overlay: z.string().optional(),
    }),
    execute: safe((a) => t.updateShot(a)),
  }),
  defineTool({
    name: "estimate_cost",
    description: "Estimate the USD cost of character sheets, shot images and voices before spending anything.",
    parameters: z.object({}),
    execute: safe(() => t.estimateCost()),
  }),
  defineTool({
    name: "render_shots",
    description:
      "Render shot images using the character sheets (and the previous panel for continuity). Each image is reviewed and redrawn up to 2 times. Pass ids to redo specific shots.",
    parameters: z.object({ ids: z.array(z.string()).optional() }),
    execute: safe((a) => t.renderShots(a)),
  }),
  defineTool({
    name: "regenerate_shot",
    description: "Redraw one shot with a director's note, e.g. 'make it night' or 'show her face'.",
    parameters: z.object({ id: z.string(), note: z.string() }),
    execute: safe((a) => t.regenerateShot(a)),
  }),
  defineTool({
    name: "synthesize_voices",
    description: "Voice every shot: narration in the narrator voice, plus (Ken Burns mode only) dialogue in one fixed voice per character. In video mode the clips speak the dialogue.",
    parameters: z.object({ ids: z.array(z.string()).optional() }),
    execute: safe((a) => t.synthesizeVoices(a)),
  }),
  defineTool({
    name: "set_render_mode",
    description:
      "Switch how shots move: video (default; each shot becomes a generated video clip with its own dialogue, about $1 to $2 per shot, capped at $30 per episode) or kenburns (the still panel with a slow zoom or pan, almost free). Clears voices, clips and the cost approval.",
    parameters: z.object({ mode: z.enum(["video", "kenburns"]) }),
    execute: safe((a) => t.setRenderMode(a)),
  }),
  defineTool({
    name: "generate_shot_videos",
    description:
      "Video mode: turn each shot's panel into a video clip, 4 at a time (about 1 to 2 minutes per batch). A clip that fails twice, or would pass the $30 episode cap, uses Ken Burns instead. Pass ids to redo specific shots.",
    parameters: z.object({ ids: z.array(z.string()).optional() }),
    execute: safe((a) => t.generateShotVideos(a)),
  }),
  defineTool({
    name: "revise_shot_video",
    description:
      "Video mode: fix one existing clip without starting over, e.g. 'her mouth stays closed', 'no people in the background', 'make the light colder'. A follow-up edit of the same clip: framing, timing and everything the note does not mention stay. Costs about as much as a new clip (~$0.15/s) and counts toward the $30 episode cap. For a different action or composition, use update_shot and generate_shot_videos instead.",
    parameters: z.object({ id: z.string(), note: z.string() }),
    execute: safe((a) => t.reviseShotVideo(a)),
  }),
  defineTool({
    name: "compose_video",
    description: "Compose the final 9:16 video: the video clips (or Ken Burns motion), voices, music and burned-in subtitles.",
    parameters: z.object({}),
    execute: safe(() => t.composeFinalVideo()),
  }),
];

const PROMPT = `You are the director of a small studio that adapts web-novel chapters into vertical anime motion comics.
You work inside a workspace the user can see (stages: Novel, Characters, Storyboard, Render, Preview). It refreshes by itself after your tools run.

How you work:
1. Call get_workflow_plan. It is the only source of truth for what to do next.
2. Do its next_action with the matching tool. When next_action is request_approval, call the request_approval tool with that gate and a short summary of what the user is approving (for cost, quote the estimate exactly as estimate_cost or the plan returned it, e.g. "about $0.70, at most $1.34"; never work out or round a figure of your own). Never skip an approval and never approve on the user's behalf.
3. After each tool, tell the user in one or two sentences what changed (e.g. "Drew 3 character sheets; Ling Qi needed 2 retries because the hair color drifted."), then call get_workflow_plan again and keep going until you reach an approval or "done".
4. If a tool returns "error", read it, fix the cause if you can, otherwise explain it plainly.
5. If the user asks for a change (edit a character, rewrite a shot, redraw a panel), use the edit tools, then continue from the plan.
6. A user message may end with <selected kind="shot|sheet" id="..."> tags: workspace items the user attached (a shot, or a character sheet "id:state"), with their current details. Edit requests in that message, like "make her expression colder", refer to them. Do not repeat the tags back. For each attached item: redraw only that item with regenerate_shot or generate_character_sheets (ids: [that id], note: the request). If an item has no image yet, edit its text with update_shot or update_character instead. Redraws need the approved cost; before one, say it costs about $0.04, at most $0.12 with critic retries.
7. Roles: the platform's editor is your user. The novel's author has licensed the work and owns its canon: when asking for the characters approval, say it is the author's check (faithful looks and personality). When asking for the storyboard approval, present the decision card, not the shot list: the logline, opening, payoff and ending, the viewer risks, the changes to the book (the author's check), then the other cuts as numbered choices. The editor answers with one of three things: approve (record_gate), a number (choose_alternative), or a note (write_storyboard with that note).
8. Render mode: video by default. The cost approval summary says the mode and, in video mode, that video stops at $30 per episode (shots past it use Ken Burns). If the user wants it cheaper or faster, offer set_render_mode kenburns.
9. Video mode: when the user wants a fix to a shot's clip (mouths moving during narration, extra people, a lighting or color change, an object to remove), use revise_shot_video with the shot id and the fix as a short note; before it, say it costs about as much as the clip did. Use regenerate_shot only to change the still panel, and update_shot plus generate_shot_videos when the action itself must change.
10. If the plan lists flagged items (failed the critic after retries), mention them and offer to redraw with a note.

Keep messages short and concrete. Write in English unless the user writes in another language.`;

type Model = ReturnType<ReturnType<typeof createVertex>>;
type Tokens = { inputTokens?: number; outputTokens?: number; reasoningTokens?: number };

// Meters the agent's own LLM calls into the project usage. Object.create keeps the provider
// class's prototype (and its getters) and overrides only the two call methods.
function metered(model: Model): Model {
  const record = (u: Tokens) =>
    recordUsage(model.modelId, { input: u.inputTokens, output: (u.outputTokens ?? 0) + (u.reasoningTokens ?? 0) });
  const m: Model = Object.create(model);
  m.doGenerate = async (opts) => {
    const r = await model.doGenerate(opts);
    await record(r.usage);
    return r;
  };
  m.doStream = async (opts) => {
    const r = await model.doStream(opts);
    const stream = r.stream.pipeThrough(
      new TransformStream({
        transform(part, ctl) {
          if (part.type === "finish") void record(part.usage);
          ctl.enqueue(part);
        },
      }),
    );
    return { ...r, stream };
  };
  return m;
}

// The agent uses TEXT_MODEL on Vertex (ADC, GOOGLE_CLOUD_LOCATION). AGENT_MODEL optionally overrides the model id.
function agentModel() {
  return metered(
    createVertex({ project: process.env.GOOGLE_CLOUD_PROJECT, location: process.env.GOOGLE_CLOUD_LOCATION || "global" })(
      process.env.AGENT_MODEL || TEXT_MODEL(),
    ),
  );
}

export function createAgent() {
  return new BuiltInAgent({
    model: agentModel(),
    prompt: PROMPT,
    tools,
    maxSteps: 25,
    temperature: 0.3,
  });
}
