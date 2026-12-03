"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Project } from "@/lib/types";
import { media } from "./useProject";

/** A workspace item the user attached to the next message. Sheet ids are "character:state". */
export type Selection = { kind: "shot" | "sheet"; id: string; label: string };

type State = { selected: Selection[]; open: boolean };

// Shared by the workspace (selection, "Edit with Assistant") and the popup (open state, attachment chips).
let state: State = { selected: [], open: true };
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

/** The current state, for event handlers. */
export const getAssistant = () => state;

export function useAssistant() {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

const same = (a: Selection, b: Selection) => a.kind === b.kind && a.id === b.id;
export const isSelected = (sel: Selection, list: Selection[]) => list.some((x) => same(x, sel));
export const addSelection = (sel: Selection) => !isSelected(sel, state.selected) && setAssistant({ selected: [...state.selected, sel] });
export const removeSelection = (sel: Selection) => setAssistant({ selected: state.selected.filter((x) => !same(x, sel)) });
export const toggleSelection = (sel: Selection) => (isSelected(sel, state.selected) ? removeSelection(sel) : addSelection(sel));

/** The image of a selected item, if it has one. */
export function thumbOf(p: Project | undefined, sel: Selection) {
  if (sel.kind === "shot") return media(p?.shots.find((s) => s.id === sel.id)?.image);
  const [cid, sid] = sel.id.split(":");
  return media(p?.characters.find((c) => c.id === cid)?.states.find((s) => s.id === sid)?.sheet, p?.updatedAt);
}

function details(p: Project | undefined, sel: Selection) {
  if (sel.kind === "shot") {
    const s = p?.shots.find((x) => x.id === sel.id);
    return s ? { scene: s.scene, visual: s.visual, camera: s.camera, narration: s.narration, hasImage: !!s.image } : {};
  }
  const [cid, sid] = sel.id.split(":");
  const c = p?.characters.find((x) => x.id === cid);
  const st = c?.states.find((x) => x.id === sid);
  return c && st ? { name: c.name, appearance: c.appearance, state: st.id, change: st.change, hasSheet: !!st.sheet } : {};
}

// Selections travel inside the user message as tags, so the agent sees exactly which items a request
// is about and the chat history keeps them. The user bubble renders the tags as thumbnails.
const attr = (s = "") => s.replace(/"/g, "'");
const TAG = /\n*<selected kind="(shot|sheet)" id="([^"]*)" label="([^"]*)" thumb="([^"]*)">[\s\S]*?<\/selected>/g;

export function withSelection(text: string, p: Project | undefined, list: Selection[]) {
  const tags = list.map(
    (s) => `<selected kind="${s.kind}" id="${attr(s.id)}" label="${attr(s.label)}" thumb="${attr(thumbOf(p, s))}">${JSON.stringify(details(p, s))}</selected>`,
  );
  return tags.length ? `${text}\n\n${tags.join("\n")}` : text;
}

export function parseSelection(content: string) {
  const items = [...content.matchAll(TAG)].map(([, kind, id, label, thumb]) => ({ kind, id, label, thumb }));
  return { text: content.replace(TAG, "").trimEnd(), items };
}

/** Clears the selection on Escape. */
export function SelectionKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && state.selected.length > 0 && setAssistant({ selected: [] });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
