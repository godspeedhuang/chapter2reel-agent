"use client";

import { useConfigureSuggestions, useHumanInTheLoop } from "@copilotkit/react-core/v2";
import { EPISODE_VIDEO_CAP_USD } from "@/lib/media/timing";
import { useState } from "react";
import { z } from "zod";
import { refreshProject, useProject } from "./useProject";

const GATE_TITLES = {
  characters: "Approve the character cards",
  storyboard: "Approve the storyboard",
  cost: "Approve the spend",
} as const;

type Gate = keyof typeof GATE_TITLES;

/** Registers the human-in-the-loop approval tool and the starter suggestions. */
export function AgentTools() {
  useConfigureSuggestions({
    suggestions: [
      { title: "Adapt the demo chapter", message: "Adapt the demo chapter into a motion comic." },
      { title: "Where are we?", message: "Where are we in the workflow, and what's next?" },
    ],
  });

  useHumanInTheLoop({
    name: "request_approval",
    description:
      "Ask the user to approve a gate before continuing. gate is one of: characters, storyboard, cost. summary is 1-3 sentences on what they are approving. For cost, copy the dollar figures from the latest estimate_cost result; do not compute your own.",
    parameters: z.object({
      gate: z.enum(["characters", "storyboard", "cost"]),
      summary: z.string(),
    }),
    render: (props) => <ApprovalCard {...props} />,
  });

  return null;
}

function ApprovalCard(props: {
  args: Partial<{ gate: Gate; summary: string }>;
  status: string;
  result?: string;
  respond?: (result: unknown) => Promise<void>;
}) {
  const snap = useProject();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const gate = props.args.gate;
  if (!gate) return null;

  const decide = async (approved: boolean) => {
    if (!props.respond) return;
    setBusy(true);
    await fetch("/api/project", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gate, approved, note: note || undefined }),
    });
    await refreshProject();
    await props.respond(
      approved
        ? { approved: true, note: note || undefined }
        : { approved: false, note: note || "The user wants changes but gave no details; ask what to change." },
    );
  };

  const p = snap?.project;
  const detail =
    gate === "characters"
      ? p?.characters.map((c) => `${c.name} (${c.role})`).join(", ")
      : gate === "storyboard"
        ? `${p?.shots.length ?? 0} shots, about ${Math.round(p?.shots.reduce((n, s) => n + s.durationSec, 0) ?? 0)} s`
        : p?.cost
          ? `about $${p.cost.usd.toFixed(2)} (max $${p.cost.maxUsd.toFixed(2)}), ${p.cost.images} images, ${p.cost.ttsCharacters} TTS chars, ` +
            (p.cost.videoSec
              ? `${p.cost.videoSec} s of video. Video stops at $${EPISODE_VIDEO_CAP_USD} per episode; any shot past that uses Ken Burns.`
              : "Ken Burns (no video clips).")
          : undefined;

  const done = props.status === "complete";
  // Renders inside the CopilotKit chat, so it uses the chat's own tokens (see DESIGN.md).
  const btn =
    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-50";
  return (
    <div className="my-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 text-sm text-[var(--card-foreground)]">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{GATE_TITLES[gate]}</h3>
        {done && <Verdict result={props.result} />}
      </div>
      {props.args.summary && <p className="mt-1.5 leading-relaxed">{props.args.summary}</p>}
      {detail && <p className="mt-1 tabular-nums text-[var(--muted-foreground)]">{detail}</p>}
      {done ? (
        <Note result={props.result} />
      ) : (
        <>
          <textarea
            className="mt-3 w-full rounded-md border border-[var(--input)] bg-transparent p-2 text-sm placeholder:text-[var(--muted-foreground)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
            placeholder="Optional note, e.g. 'make Ling Qi's hair shorter'"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mt-2 flex gap-2">
            <button
              disabled={busy || !props.respond}
              onClick={() => decide(true)}
              className={`${btn} bg-[var(--brand)] text-[#1a1206] hover:opacity-90`}
            >
              Approve
            </button>
            <button
              disabled={busy || !props.respond}
              onClick={() => decide(false)}
              className={`${btn} border border-[var(--border)] hover:bg-[var(--accent)]`}
            >
              Request changes
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// The tool result is the JSON the card sent back: {"approved": boolean, "note"?: string}.
function parseAnswer(result: unknown): { approved?: boolean; note?: string } {
  try {
    return typeof result === "string" ? JSON.parse(result) : ((result as object) ?? {});
  } catch {
    return {};
  }
}

function Verdict({ result }: { result?: unknown }) {
  return (
    <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
      {parseAnswer(result).approved ? "Approved" : "Changes requested"}
    </span>
  );
}

function Note({ result }: { result?: unknown }) {
  const { approved, note } = parseAnswer(result);
  // The reject path fills in a default note for the agent; only show what the user typed.
  if (!note || (!approved && note.startsWith("The user wants changes but gave no details"))) return null;
  return <p className="mt-2 text-[var(--muted-foreground)]">Note: {note}</p>;
}
