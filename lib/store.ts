import fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "./types";

// MVP keeps one active project. Files live in DATA_DIR/projects/current/.
export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), "data"));
const PROJECT_ID = "current";

export function projectDir(id = PROJECT_ID) {
  return path.join(DATA_DIR, "projects", id);
}

/** Absolute path for a project-relative file, refusing anything outside the project dir. */
export function resolveInProject(rel: string, id = PROJECT_ID) {
  const base = projectDir(id);
  const abs = path.resolve(base, rel);
  if (!abs.startsWith(base + path.sep)) throw new Error(`Path escapes project: ${rel}`);
  return abs;
}

function emptyProject(): Project {
  const now = new Date().toISOString();
  return {
    id: PROJECT_ID,
    createdAt: now,
    updatedAt: now,
    style:
      "Japanese anime / webtoon style, clean line art, cel shading, soft rim light, rich but not oversaturated colors",
    aspect: "9:16",
    characters: [],
    shots: [],
    gates: {
      characters: { approved: false },
      storyboard: { approved: false },
      cost: { approved: false },
    },
    log: [],
  };
}

export async function loadProject(): Promise<Project> {
  try {
    const raw = await fs.readFile(path.join(projectDir(), "project.json"), "utf8");
    return JSON.parse(raw) as Project;
  } catch {
    return emptyProject();
  }
}

// Writes are serialized so that parallel tool calls do not clobber each other.
let queue: Promise<unknown> = Promise.resolve();

export function updateProject(mutate: (p: Project) => void | Promise<void>): Promise<Project> {
  const run = queue.then(async () => {
    const p = await loadProject();
    await mutate(p);
    p.updatedAt = new Date().toISOString();
    p.log = p.log.slice(-200);
    await fs.mkdir(projectDir(), { recursive: true });
    const file = path.join(projectDir(), "project.json");
    await fs.writeFile(file + ".tmp", JSON.stringify(p, null, 2));
    await fs.rename(file + ".tmp", file);
    return p;
  });
  queue = run.catch(() => undefined);
  return run;
}

export async function resetProject(): Promise<Project> {
  await fs.rm(projectDir(), { recursive: true, force: true });
  return updateProject(() => undefined);
}

export async function writeProjectFile(rel: string, data: Buffer | string) {
  const abs = resolveInProject(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data);
  return rel;
}

export async function readProjectFile(rel: string) {
  return fs.readFile(resolveInProject(rel));
}

export function log(p: Project, message: string) {
  p.log.push({ at: new Date().toISOString(), message });
}
