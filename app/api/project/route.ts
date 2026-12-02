import { NextResponse } from "next/server";
import { getProvider } from "@/lib/providers";
import { loadProject } from "@/lib/store";
import { recordGate } from "@/lib/tools";
import type { GateId } from "@/lib/types";
import { computePlan } from "@/lib/workflow/plan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const project = await loadProject();
  return NextResponse.json({ project, plan: computePlan(project), backend: getProvider().name });
}

// Records a gate decision from the approval card. The server owns the state; the agent
// only learns the outcome through the tool result and get_workflow_plan.
export async function POST(req: Request) {
  const body = (await req.json()) as { gate: GateId; approved: boolean; note?: string };
  if (!["characters", "storyboard", "cost"].includes(body.gate)) {
    return NextResponse.json({ error: "unknown gate" }, { status: 400 });
  }
  return NextResponse.json(await recordGate(body.gate, !!body.approved, body.note));
}
