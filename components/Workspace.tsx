"use client";

import { useEffect, useState } from "react";
import { getPreset } from "@/lib/presets";
import type { Project } from "@/lib/types";
import type { StageId, WorkflowPlan } from "@/lib/workflow/plan";
import { type Selection, addSelection, isSelected, setAssistant, toggleSelection, useAssistant } from "./useAssistant";
import { media, useProject } from "./useProject";

const STAGES: { id: StageId; label: string }[] = [
  { id: "novel", label: "Novel" },
  { id: "characters", label: "Characters" },
  { id: "storyboard", label: "Storyboard" },
  { id: "render", label: "Render" },
  { id: "preview", label: "Preview" },
];

export function Workspace() {
  const snap = useProject();
  const [view, setView] = useState<StageId | undefined>();
  const current = snap?.plan.stage ?? "novel";
  // Follow the agent: jump to the stage it is working on unless the user picked one.
  useEffect(() => setView(undefined), [current]);
  const shown = view ?? current;

  return (
    <main className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-[var(--line)] px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Chapter2Reel Agent</h1>
          <p className="text-xs text-[var(--muted)]">
            {snap?.project.chapter ? `${snap.project.chapter.title} · ${snap.project.chapter.chapterTitle}` : "No chapter yet"}
          </p>
        </div>
        <span className="rounded-full border border-[var(--line)] px-3 py-1 text-xs text-[var(--muted)]">
          backend: {snap?.backend ?? "…"}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="w-52 shrink-0 border-r border-[var(--line)] p-4">
          <ol className="space-y-1">
            {STAGES.map((s, i) => {
              const reached = STAGES.findIndex((x) => x.id === current) >= i;
              return (
                <li key={s.id}>
                  <button
                    onClick={() => setView(s.id)}
                    className={`w-full rounded px-3 py-2 text-left text-sm ${
                      shown === s.id ? "bg-[var(--panel)] text-[var(--text)]" : "text-[var(--muted)]"
                    }`}
                  >
                    <span className={reached ? "text-[var(--accent)]" : ""}>{i + 1}.</span> {s.label}
                    {s.id === current && <span className="ml-2 text-xs text-[var(--accent)]">●</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          {snap && <PlanBox plan={snap.plan} />}
        </nav>

        <section className="min-w-0 flex-1 overflow-y-auto p-6">
          {!snap ? (
            <p className="text-[var(--muted)]">Loading…</p>
          ) : shown === "novel" ? (
            <NovelView p={snap.project} />
          ) : shown === "characters" ? (
            <CharactersView p={snap.project} />
          ) : shown === "storyboard" || shown === "render" ? (
            <StoryboardView p={snap.project} />
          ) : (
            <PreviewView p={snap.project} />
          )}
        </section>
      </div>

      {snap && <LogBar p={snap.project} />}
    </main>
  );
}

function PlanBox({ plan }: { plan: WorkflowPlan }) {
  const g = plan.gates;
  return (
    <div className="mt-6 space-y-2 text-xs text-[var(--muted)]">
      <div className="font-semibold uppercase tracking-wide">Next</div>
      <div className="text-[var(--text)]">{plan.next_action.type.replaceAll("_", " ")}</div>
      <div>{plan.why}</div>
      <div className="pt-2 font-semibold uppercase tracking-wide">Approvals</div>
      {(["characters", "storyboard", "cost"] as const).map((k) => (
        <div key={k}>
          {g[k].approved ? "✓" : "○"} {k}
        </div>
      ))}
      {plan.flagged.length > 0 && (
        <>
          <div className="pt-2 font-semibold uppercase tracking-wide">Flagged by critic</div>
          {plan.flagged.map((f) => (
            <div key={f}>⚠ {f}</div>
          ))}
        </>
      )}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-dashed border-[var(--line)] p-8 text-center text-[var(--muted)]">{children}</div>;
}

function NovelView({ p }: { p: Project }) {
  if (!p.chapter)
    return (
      <Empty>
        Ask the assistant (bottom right): <b>“Adapt the demo chapter into a motion comic.”</b>
        <br />
        Or paste your own chapter into the chat.
      </Empty>
    );
  return (
    <article className="mx-auto max-w-2xl">
      <h2 className="mb-1 text-xl font-semibold">{p.chapter.chapterTitle}</h2>
      <p className="mb-4 text-sm text-[var(--muted)]">
        {p.chapter.title} by {p.chapter.author}
        {p.chapter.sourceUrl && (
          <>
            {" · "}
            <a className="underline" href={p.chapter.sourceUrl} target="_blank" rel="noreferrer">
              source
            </a>
          </>
        )}
      </p>
      <div className="whitespace-pre-wrap leading-7 text-[var(--text)]/90">{p.chapter.text}</div>
    </article>
  );
}

function Score({ score, attempts }: { score?: number; attempts?: number }) {
  if (score === undefined) return null;
  const ok = score >= 70;
  return (
    <span className={`rounded px-1.5 py-0.5 text-xs ${ok ? "bg-emerald-900/50 text-emerald-300" : "bg-amber-900/50 text-amber-300"}`}>
      critic {score}
      {attempts && attempts > 1 ? ` · ${attempts} tries` : ""}
    </span>
  );
}

function CharactersView({ p }: { p: Project }) {
  if (!p.characters.length) return <Empty>No characters yet. The agent drafts them after reading the chapter.</Empty>;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {p.characters.map((c) => (
        <div key={c.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="font-semibold">
              {c.name} <span className="text-xs font-normal text-[var(--muted)]">{c.role}</span>
            </h3>
            {c.voice && <span className="text-xs text-[var(--muted)]">voice: {c.voice}</span>}
          </div>
          <p className="mb-2 text-sm">{c.appearance}</p>
          <p className="mb-3 text-xs text-[var(--muted)]">{c.personality}</p>
          {c.states.map((s) => (
            <div key={s.id} className="mb-2">
              <div className="mb-1 flex items-center gap-2 text-xs text-[var(--muted)]">
                <span>{s.id}</span>
                <Score score={s.review?.score} attempts={s.attempts} />
              </div>
              <Selectable sel={{ kind: "sheet", id: `${c.id}:${s.id}`, label: `${c.name} (${s.id})` }}>
                {s.sheet ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={media(s.sheet, p.updatedAt)} alt={`${c.name} ${s.id}`} className="w-full rounded border border-[var(--line)]" />
                ) : (
                  <div className="flex aspect-video items-center justify-center rounded border border-dashed border-[var(--line)] text-xs text-[var(--muted)]">
                    sheet not drawn yet
                  </div>
                )}
              </Selectable>
              {s.review && !s.review.passed && <p className="mt-1 text-xs text-amber-300">{s.review.issues.join("; ")}</p>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Click to make an item the assistant's context; hover shows a shortcut that also opens the assistant. */
function Selectable({ sel, className = "", children }: { sel: Selection; className?: string; children: React.ReactNode }) {
  const { selected } = useAssistant();
  const label = sel.label;
  const on = isSelected(sel, selected);
  return (
    <div className={`group relative rounded ${on ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--panel)]" : ""} ${className}`}>
      <button
        type="button"
        aria-pressed={on}
        aria-label={`Select ${label} for the assistant`}
        onClick={() => toggleSelection(sel)}
        className="block w-full cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </button>
      <button
        type="button"
        onClick={() => {
          addSelection(sel);
          setAssistant({ open: true });
        }}
        aria-label={`Edit ${label} with the assistant`}
        className="absolute right-2 top-2 rounded-md border border-[var(--line)] bg-[var(--bg)]/90 px-2 py-1 text-xs font-medium opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        Edit with Assistant
      </button>
    </div>
  );
}

const FN_LABEL: Record<string, string> = { hook: "Hook", setup: "Setup", escalation: "Escalation", payoff: "Payoff", cliffhanger: "Cliffhanger" };

const AUDIENCE_LABEL: Record<string, string> = { thrill: "Short-drama viewers (payoff)", emotion: "Emotion and relationships", fans: "Readers of the novel" };

/** What the reviewer sees first: the editor agent's decision card, then the details behind it. */
function AdaptationPanel({ p }: { p: Project }) {
  const a = p.adaptation;
  if (!a) return null;
  const c = a.card;
  const hints = a.checks.filter((x) => !x.passed);
  const d = p.direction;
  return (
    <section className="mb-5 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-4">
      {c && (
        <div className="mb-4">
          <p className="text-xs text-[var(--muted)]">
            Decision card for {d ? `${AUDIENCE_LABEL[d.audience]}, ${d.pace} pace, ${d.latitude} adaptation` : "the default direction"}. About {Math.round(a.estSec)} s.
          </p>
          <h3 className="mb-2 text-base font-semibold">{c.logline}</h3>
          <div className="grid gap-3 text-xs lg:grid-cols-3">
            <p><b>Opens:</b> {c.opening}</p>
            <p><b>Pays off:</b> {c.payoff}</p>
            <p><b>Ends:</b> {c.ending}</p>
          </div>
          <div className="mt-3 grid gap-3 text-xs lg:grid-cols-3">
            <div>
              <b>Where viewers might swipe</b>
              {c.viewerRisks.length ? c.viewerRisks.map((r, i) => <p key={i} className="text-[var(--muted)]">{r}</p>) : <p className="text-[var(--muted)]">None flagged.</p>}
            </div>
            <div>
              <b>Changes to the book (author's check)</b>
              {c.canonChanges.length ? c.canonChanges.map((r, i) => <p key={i} className="text-[var(--muted)]">{r}</p>) : <p className="text-[var(--muted)]">None.</p>}
            </div>
            <div>
              <b>Other cuts (answer with the number)</b>
              {c.alternatives.map((x, i) => (
                <p key={i} className="text-[var(--muted)]">
                  <b className="text-[var(--text)]">{i + 1}. {x.label}:</b> {x.whatChanges}
                </p>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs"><b>Editor's recommendation:</b> {c.recommendation}</p>
        </div>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-[var(--muted)]">Details: episode plan, beats, hints, adaptation log</summary>
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <div>
            <b>Episode plan</b> <span className="text-[var(--muted)]">(reference: {getPreset(p.presetId)?.name ?? "auto"})</span>
            {a.episodes.map((e) => (
              <p key={e.n} className="mb-1">Ep {e.n}: {e.title}. Hook: {e.hook} Ends on: {e.cliffhanger}</p>
            ))}
            {a.chosenHook && <p className="mt-2"><b>Opening chosen:</b> {a.chosenHook}</p>}
            {(a.hookCandidates ?? []).map((h, i) => (
              <p key={i} className="text-[var(--muted)]">Candidate: {h.moment} ({h.why})</p>
            ))}
            <b className="mt-2 block">Beats (episode 1)</b>
            {a.beats.map((b) => (
              <div key={b.id} className="mb-1 flex items-center gap-2" title={b.sourceQuote ? `Source: "${b.sourceQuote}"` : "Invented: not in the chapter"}>
                <span className="w-24 shrink-0">{b.id} {FN_LABEL[b.fn]}</span>
                <span className="h-2 rounded bg-[var(--accent)]" style={{ width: `${b.intensity * 8}%` }} />
                <span className="text-[var(--muted)]">{b.intensity}</span>
                {b.invented && <span className="rounded border border-[var(--line)] px-1 text-[10px]">invented</span>}
              </div>
            ))}
          </div>
          <div>
            <b>Hints</b>
            {hints.length ? hints.map((x) => <p key={x.id} className="text-[var(--muted)]">{x.detail}</p>) : <p className="text-[var(--muted)]">All measurements in range.</p>}
          </div>
          <div>
            <b>Adaptation log</b>
            {a.log.map((l, i) => (
              <p key={i} className="mb-1">{l.op}: {l.what} <span className="text-[var(--muted)]">({l.why})</span></p>
            ))}
          </div>
        </div>
      </details>
    </section>
  );
}

function StoryboardView({ p }: { p: Project }) {
  if (!p.shots.length) return <Empty>No storyboard yet. It comes after the character sheets.</Empty>;
  const names = new Map(p.characters.map((c) => [c.id, c.name]));
  const beatFn = new Map((p.adaptation?.beats ?? []).map((b) => [b.id, b.fn]));
  return (
    <>
    <AdaptationPanel p={p} />
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-4">
      {p.shots.map((s) => (
        <div key={s.id} className="flex flex-col rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold">
              {s.id}
              {s.beatId && <span className="ml-2 font-normal text-[var(--muted)]">{s.beatId} {FN_LABEL[beatFn.get(s.beatId) ?? ""] ?? ""}</span>}
            </span>
            <Score score={s.review?.score} attempts={s.attempts} />
          </div>
          <Selectable sel={{ kind: "shot", id: s.id, label: s.id }} className="mb-2">
            {s.clip ? (
              <video src={media(s.clip, p.updatedAt)} poster={s.image && media(s.image)} controls playsInline preload="none" className="aspect-[9/16] w-full rounded object-cover" />
            ) : s.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={media(s.image)} alt={s.id} className="aspect-[9/16] w-full rounded object-cover" />
            ) : (
              <div className="flex aspect-[9/16] w-full items-center justify-center rounded border border-dashed border-[var(--line)] p-3 text-center text-xs text-[var(--muted)]">
                {s.visual}
              </div>
            )}
          </Selectable>
          <p className="text-xs text-[var(--muted)]">
            {s.scene} · {s.camera}
          </p>
          {s.shotSize && <p className="mt-1 text-xs text-[var(--muted)]">{s.shotSize}</p>}
          {s.overlay && <p className="mt-1 rounded bg-[var(--bg)] px-2 py-1 font-mono text-xs">{s.overlay}</p>}
          {s.narration && <p className="mt-1 text-sm italic">“{s.narration}”</p>}
          {s.dialogue.map((d, i) => (
            <p key={i} className="mt-1 text-sm">
              <b>{names.get(d.speaker) ?? d.speaker}:</b> {d.line}
            </p>
          ))}
          {s.clipError && <p className="mt-1 text-xs text-amber-300">Ken Burns instead of video: {s.clipError}</p>}
          {s.audio && <audio className="mt-2 w-full" controls src={media(s.audio, p.updatedAt)} />}
        </div>
      ))}
    </div>
    </>
  );
}

function PreviewView({ p }: { p: Project }) {
  if (!p.video) return <Empty>The video appears here once every shot has an image and audio.</Empty>;
  return (
    <div className="flex flex-col items-center gap-3">
      <video key={p.video} controls className="h-[75vh] rounded-lg border border-[var(--line)]" src={media(p.video)} />
      <div className="flex gap-4 text-sm">
        <a className="underline" href={media(p.video)} download>
          Download MP4
        </a>
        <a className="underline" href={media("output/subtitles.srt")} download>
          Subtitles (.srt)
        </a>
      </div>
    </div>
  );
}

function LogBar({ p }: { p: Project }) {
  const last = p.log.at(-1);
  if (!last) return null;
  return (
    <footer className="border-t border-[var(--line)] py-2 pl-6 pr-24 text-xs text-[var(--muted)]">
      {new Date(last.at).toLocaleTimeString()} · {last.message}
    </footer>
  );
}
