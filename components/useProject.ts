"use client";

import { useEffect, useState } from "react";
import type { Project } from "@/lib/types";
import type { WorkflowPlan } from "@/lib/workflow/plan";

export interface ProjectSnapshot {
  project: Project;
  plan: WorkflowPlan;
  backend: string;
}

// The server is the source of truth. The workspace polls it, so whatever the agent's
// tools write shows up within a second or two without extra wiring.
let shared: ProjectSnapshot | undefined;
const listeners = new Set<(s: ProjectSnapshot) => void>();
let timer: ReturnType<typeof setInterval> | undefined;

export async function refreshProject() {
  const res = await fetch("/api/project", { cache: "no-store" });
  if (!res.ok) return;
  shared = (await res.json()) as ProjectSnapshot;
  listeners.forEach((l) => l(shared!));
}

export function useProject() {
  const [snap, setSnap] = useState<ProjectSnapshot | undefined>(shared);
  useEffect(() => {
    listeners.add(setSnap);
    if (!timer) {
      void refreshProject();
      timer = setInterval(refreshProject, 1500);
    }
    return () => {
      listeners.delete(setSnap);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  }, []);
  return snap;
}

export function media(rel?: string, bust?: string) {
  return rel ? `/api/media/${rel}${bust ? `?v=${encodeURIComponent(bust)}` : ""}` : undefined;
}
