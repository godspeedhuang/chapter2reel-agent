import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { createAgent } from "@/lib/agent";

export const runtime = "nodejs";
// Rendering a full episode can take several minutes.
export const maxDuration = 900;

const handler = createCopilotRuntimeHandler({
  runtime: new CopilotRuntime({ agents: { default: createAgent() } }),
  basePath: "/api/copilotkit",
});

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
