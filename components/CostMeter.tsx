"use client";

import { useEffect, useRef } from "react";
import { useProject } from "./useProject";

// Inside the chat: CopilotKit tokens (see DESIGN.md), plus the theme orange #f0a35e for fills and focus. Amber #fcd34d means over the estimate.
const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** Usage indicator under the chat input (a ring, like Claude Code's plan usage) with a popover of spend. */
export function CostMeter() {
  const snap = useProject();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Open the panel just above the ring, right-aligned to it and clamped to the viewport,
  // wherever the chat window sits (like Claude's usage popover; covering the input is fine).
  useEffect(() => {
    const el = panel.current;
    const place = (e: Event) => {
      const b = trigger.current?.getBoundingClientRect();
      if (!b || (e as ToggleEvent).newState !== "open" || !el) return;
      el.style.right = `${Math.max(8, window.innerWidth - b.right)}px`;
      el.style.bottom = `${window.innerHeight - b.top + 6}px`;
      el.style.maxHeight = `${Math.max(120, b.top - 14)}px`;
    };
    el?.addEventListener("beforetoggle", place);
    return () => el?.removeEventListener("beforetoggle", place);
  }, [snap === undefined]);
  if (!snap) return null;
  const { usage, cost } = snap.project;
  const spent = usage?.usd ?? 0;
  const models = Object.entries(usage?.models ?? {})
    .map(([name, m]) => ({ name, tokens: m.inputTokens + m.outputTokens, ...m }))
    .sort((a, b) => b.usd - a.usd || b.tokens - a.tokens);
  const totalTokens = models.reduce((n, m) => n + m.tokens, 0);
  const ring = cost?.maxUsd ? Math.min(100, share(spent, cost.maxUsd)) : 0;
  const over = !!cost && cost.usd > 0 && spent > cost.usd;

  return (
    <div className="flex w-full justify-end px-3 py-1">
      <button
        ref={trigger}
        popoverTarget="cost-meter"
        aria-label={`Spent ${usd(spent)}. Show usage details.`}
        className="pointer-events-auto flex items-center gap-2 rounded-md px-2 py-1 text-xs tabular-nums text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-[#f0a35e]"
      >
        {usd(spent)}
        {usage?.unpriced?.length ? "+" : ""}
        <svg width="16" height="16" viewBox="0 0 36 36" aria-hidden>
          <circle cx="18" cy="18" r="15" fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.4} strokeWidth="5" />
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            stroke={over ? "#fcd34d" : "#f0a35e"}
            strokeWidth="5"
            strokeDasharray={`${(ring / 100) * 94.25} 94.25`}
            transform="rotate(-90 18 18)"
          />
        </svg>
      </button>

      {/* Native popover: light dismiss and Escape for free. Placed above the ring on open (see place). The chat input wrapper sets pointer-events: none, hence pointer-events-auto. */}
      <div
        ref={panel}
        id="cost-meter"
        popover="auto"
        className="pointer-events-auto m-0 w-[22rem] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--card)] p-0 text-sm text-[var(--card-foreground)]"
        style={{ inset: "auto 1rem 5.5rem auto" }}
      >
        <div className="px-4 pt-3 pb-1 text-[var(--muted-foreground)]">Generation spend, Vertex list prices</div>
        <Row label="Spent vs estimate" detail={cost ? `${usd(spent)} of ${usd(cost.usd)}` : "No estimate yet"} pct={cost ? share(spent, cost.usd) : undefined} />
        <Row label="Spent vs worst case" detail={cost ? `${usd(spent)} of ${usd(cost.maxUsd)}` : "No estimate yet"} pct={cost ? share(spent, cost.maxUsd) : undefined} />
        {over && <p className="px-4 pb-1 text-amber-300">Over the estimate.</p>}

        <div className="mx-4 my-2 border-t border-[var(--border)]" />
        <div className="flex justify-between px-4 py-1 text-[var(--muted-foreground)]">
          <span>Models</span>
          <span>share of {tok(totalTokens)} tokens</span>
        </div>
        {models.length === 0 && <p className="px-4 py-1 text-[var(--muted-foreground)]">No calls yet</p>}
        {models.map((m) => (
          <div key={m.name} className="flex justify-between gap-3 px-4 py-1">
            <span className="truncate">{m.name === "mock" ? "mock media" : m.name}</span>
            <span className="flex shrink-0 gap-3 tabular-nums text-[var(--muted-foreground)]">
              <span>{tok(m.tokens)}</span>
              <span className="w-9 text-right">{share(m.tokens, totalTokens)}%</span>
              <span className="w-12 text-right">{usd(m.usd)}</span>
            </span>
          </div>
        ))}
        <div className="flex justify-between px-4 py-1 tabular-nums text-[var(--muted-foreground)]">
          <span>{usage?.images ?? 0} images</span>
          <span>{tok(usage?.ttsChars ?? 0)} TTS characters</span>
        </div>
        {usage?.unpriced?.length ? (
          <p className="px-4 py-1 text-[var(--muted-foreground)]">No price for {usage.unpriced.join(", ")}, so it is not in the total.</p>
        ) : null}

        <p className="mt-2 border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-foreground)]">
          Spent is metered from each API response. Google Cloud Billing shows the same spend hours later. The estimate covers
          images and voice only{snap.backend === "mock" ? "; mock media costs $0" : ""}.
        </p>
      </div>
    </div>
  );
}

function Row({ label, detail, pct }: { label: string; detail: string; pct?: number }) {
  return (
    <div className="px-4 py-2">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-[var(--muted-foreground)]">
          {detail}
          {pct !== undefined && <span className="ml-3">{pct}%</span>}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-[var(--muted)]">
        <div className="h-full rounded-full bg-[#f0a35e]" style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </div>
    </div>
  );
}
