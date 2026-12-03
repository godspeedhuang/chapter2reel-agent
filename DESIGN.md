---
name: Chapter2Reel Agent
description: A quiet dark workspace where a director agent and a human turn a novel chapter into a motion comic.
colors:
  bg: "#0f1115"
  panel: "#171a21"
  line: "#262b36"
  text: "#e7e9ee"
  muted: "#9aa3b2"
  accent: "#f0a35e"
  attention: "#fcd34d"
typography:
  page-title:
    fontSize: "1.125rem"
    fontWeight: 600
  section-title:
    fontSize: "1.25rem"
    fontWeight: 600
  card-title:
    fontSize: "0.875rem"
    fontWeight: 500
  body:
    fontSize: "0.875rem"
    fontWeight: 400
  meta:
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  control: "6px"
  card: "8px"
  chip: "9999px"
spacing:
  tight: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.card}"
    padding: "16px"
  stage-marker:
    textColor: "{colors.accent}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#1a1206"
    rounded: "{rounded.control}"
    padding: "6px 12px"
---

# Design

## Overview

Operate mode: the user is reviewing and approving work, so the UI stays out of the way. Two surfaces share the screen. The **workspace** (full width) uses this file's tokens. The **assistant** is CopilotKit's popup, a floating window in the bottom-right corner, a neutral gray dark theme; anything rendered inside it (approval cards, tool renders) uses CopilotKit's own tokens so it looks native there.

The whole app is near-monochrome. Hierarchy comes from weight, size and the two text tones (`text`, `muted`), not from color.

## Colors

- `bg`, `panel`, `line`: page, card and divider. Nothing else gets a background color.
- `text` for content, `muted` for metadata (counts, durations, prices, hints).
- `accent` (orange, `#f0a35e`) is the **theme color**. It goes on three things only: the one primary action in a view (filled button, dark text `#1a1206`), keyboard focus rings, and small progress markers (current stage dot, reached stage numbers). Never on titles, body text, badges or large areas.
- `attention` (Tailwind `amber-300`) only for something the user must look at, such as a critic flag. Success needs no color: say it in words.
- No other hues. Do not reach for Tailwind `emerald`, `rose`, `blue` and so on.

Inside the chat use CopilotKit's variables, which flip with its light and dark theme: `--card`, `--card-foreground`, `--border`, `--input`, `--muted-foreground`, `--accent` (a gray hover fill there). For the theme color inside the chat use `--brand` (same orange as `accent`).

Gotcha: CopilotKit redefines `--muted` and `--accent` inside `[data-copilotkit]` as dark gray backgrounds. Our `var(--muted)` and `var(--accent)` therefore turn into dark-on-dark inside the chat. That is why chat components must use CopilotKit's tokens plus `--brand`. CopilotKit's own send button is hard-coded white; leave it.

## Typography

System sans (Tailwind default). Three weights only: 400 body, 500 card titles and buttons, 600 page and section titles. Numbers that change (cost, seconds, counts) use `tabular-nums`.

## Elevation & Depth

Flat. Depth is a 1px `line` (or `--border`) and a slightly lighter `panel`. No shadows, glows or gradients.

## Shapes

`rounded-md` for controls, `rounded-lg` for cards, `rounded-full` only for small chips. Cards are never nested.

## Components

- **Approval card (chat):** card-title + status on one row, the agent's summary in body text, the computed figures in `--muted-foreground` below. Status after answering is a plain word ("Approved", "Changes requested") in muted text, never raw JSON. Buttons: one primary (`--brand` fill) and one outline.
- **Selectable item (workspace):** shot images and character sheets are buttons that make the item the assistant's context. Selected shows a 2px `accent` ring (it counts as a focus marker). Hover or focus reveals an outline "Edit with Assistant" button that attaches the item and opens the assistant. Several items can be attached. Escape clears them.
- **Attachment chips (chat):** attached items show above the input as small chips (thumbnail, label, remove button) in `--card` with a `--border` line. A sent message shows them as 80px thumbnails with a caption above the user's text, like an image attachment.
- **Buttons:** one primary per group, in the theme color; everything else outline or plain text. Visible focus ring in the theme color. Disabled at 50% opacity.
- **Metadata lines:** `muted`, `meta` size, no icons.

## Do's and Don'ts

- Do say status in words. Don't use colored pills or badges for success.
- Do keep the theme color to the primary action, focus and progress markers. Don't color titles, text or badges orange, and never use two filled orange buttons side by side.
- Do use CopilotKit tokens inside the chat. Don't use `--muted` or `--accent` there.
- Don't use emoji or Unicode glyphs as icons.
- Don't add a new color without updating this file first.
- Known deviation to fix: the critic score pill in `Workspace.tsx` colors passing scores emerald; passing should be neutral.
