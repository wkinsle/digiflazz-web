---
name: impeccable
description: >-
  Frontend design and craftsmanship skill focused on eliminating generic AI-looking
  interfaces through intentional typography, restrained color systems, crisp
  spacing, authentic micro-interactions, and strict dark/light + mobile QA.
---

# Impeccable Design Skill

Apply these principles whenever designing, auditing, or polishing web interfaces in this project so the result feels hand-crafted rather than AI-generated.

## 1. Anti-AI-Slop Rules
- **Avoid decorative clutter:** Never stack excessive neon glows, heavy gradient borders, or redundant badges on every card.
- **Restrained palette:** Use one primary brand accent (`--primary`), neutral slate surfaces, and semantic status colors (`success`, `warning`, `danger`) sparingly.
- **Typography & numerals:** Enforce `tabular-nums` on prices, countdowns, and balances; maintain clear scale contrast between headings, body, and metadata.

## 2. Layout & Spatial Rhythm
- Align containers and grids cleanly; avoid cramped padding or orphaned controls.
- Use `minmax(0, 1fr)` on grid tracks and `text-overflow: ellipsis` on dynamic user labels so narrow viewports never clip or scroll horizontally.
- Collapse multi-column order/invoice/checkout layouts to a single clean column on mobile (`<= 768px`).

## 3. Theme Parity (Dark & Light)
- Every surface, border, input, table, modal, and text element must be explicitly verified in both Dark Mode and Light Mode (`body.light-theme`).
- Text sitting over photography/banners must preserve high contrast (`#ffffff` + dark gradient scrim) regardless of theme.

## 4. Interaction & Polish
- Use smooth `cubic-bezier(0.22, 1, 0.36, 1)` transitions on hover/focus states.
- Show shimmer skeletons or cached content immediately on load—never a blank flash.
- Guard async buttons against double-clicks and display clear feedback states.
