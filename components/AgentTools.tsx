"use client";

import { useConfigureSuggestions, useHumanInTheLoop } from "@copilotkit/react-core/v2";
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
      "Ask the user to approve a gate before continuing. gate is one of: characters, storyboard, cost. summary is 1-3 sentences on what they are approving.",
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
          ? `about $${p.cost.usd.toFixed(2)} (max $${p.cost.maxUsd.toFixed(2)}), ${p.cost.images} images, ${p.cost.ttsCharacters} TTS chars`
          : undefined;

  const done = props.status === "complete";
  return (
    <div className="my-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 text-sm text-[var(--text)]">
      <div className="mb-1 font-semibold text-[var(--accent)]">{GATE_TITLES[gate]}</div>
      {props.args.summary && <p className="mb-1">{props.args.summary}</p>}
      {detail && <p className="mb-2 text-[var(--muted)]">{detail}</p>}
      {done ? (
        <p className="text-[var(--muted)]">Answered: {props.result}</p>
      ) : (
        <>
          <textarea
            className="mb-2 w-full rounded border border-[var(--line)] bg-transparent p-2 text-sm"
            placeholder="Optional note, e.g. 'make Ling Qi's hair shorter'"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              disabled={busy || !props.respond}
              onClick={() => decide(true)}
              className="rounded bg-[var(--accent)] px-3 py-1 font-medium text-black disabled:opacity-50"
            >
              Approve
            </button>
            <button
              disabled={busy || !props.respond}
              onClick={() => decide(false)}
              className="rounded border border-[var(--line)] px-3 py-1 disabled:opacity-50"
            >
              Request changes
            </button>
          </div>
        </>
      )}
    </div>
  );
}
