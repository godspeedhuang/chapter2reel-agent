"use client";

import { useAgentContext } from "@copilotkit/react-core/v2";
import { useEffect, useSyncExternalStore } from "react";
import type { Project } from "@/lib/types";
import { useProject } from "./useProject";

/** A workspace item the user picked for the assistant to edit. Sheet ids are "character:state". */
export type Selection = { kind: "shot" | "sheet"; id: string; label: string };

type State = { selected?: Selection; open: boolean };

// Shared by the workspace (selection, "Edit with Assistant") and the popup (open state, title).
let state: State = { open: true };
const subs = new Set<() => void>();

export function setAssistant(patch: Partial<State>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

function subscribe(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

export function useAssistant() {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function isSelected(sel: Selection, selected?: Selection) {
  return selected?.kind === sel.kind && selected.id === sel.id;
}

function describe(p: Project | undefined, sel: Selection | undefined) {
  if (!p || !sel) return "Nothing selected.";
  if (sel.kind === "shot") {
    const s = p.shots.find((x) => x.id === sel.id);
    if (!s) return "Nothing selected.";
    const { id, scene, visual, camera, narration } = s;
    return JSON.stringify({ kind: "storyboard shot", id, scene, visual, camera, narration, hasImage: !!s.image });
  }
  const [cid, sid] = sel.id.split(":");
  const c = p.characters.find((x) => x.id === cid);
  const st = c?.states.find((x) => x.id === sid);
  if (!c || !st) return "Nothing selected.";
  return JSON.stringify({ kind: "character sheet", id: sel.id, name: c.name, appearance: c.appearance, state: st.id, change: st.change, hasSheet: !!st.sheet });
}

/** Sends the current selection to the agent as context, and clears it on Escape. */
export function SelectionContext() {
  const { selected } = useAssistant();
  const project = useProject()?.project;
  // A string, so the context only re-registers when the selection's content changes.
  useAgentContext({ description: "The workspace item the user selected (edit requests refer to it)", value: describe(project, selected) });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && state.selected && setAssistant({ selected: undefined });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
