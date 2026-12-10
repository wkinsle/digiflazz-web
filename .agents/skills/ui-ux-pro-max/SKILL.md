---
name: ui-ux-pro-max
description: >-
  High-craft UI/UX design and frontend quality skill for building polished,
  accessible, responsive web interfaces with dark/light theme parity, clean
  visual hierarchy, and mobile-first layouts.
---

# UI/UX Pro Max Skill

Use this skill when designing, reviewing, or refactoring frontend UI/UX in this workspace.

## 1. Visual Hierarchy & Layout
- Keep primary actions unmistakable (one dominant CTA per section/card).
- Group related controls with consistent spacing (`8px` / `12px` / `16px` / `24px` scale).
- Never let cards, badges, or nav pills clip or overflow horizontally on narrow screens.
- Use `minmax(0, 1fr)` in CSS Grid so long text truncates cleanly instead of blowing out columns.

## 2. Dark & Light Theme Contrast Parity
- Always define semantic CSS variables (`--bg`, `--surface`, `--surface-2`, `--text`, `--text-muted`, `--border`, `--primary`) and verify **every** component under both themes.
- Text over dark photography/hero banners must stay `#ffffff` with a subtle `text-shadow` or dark scrim overlay even in Light Mode.
- Never hardcode `#fff` / `#f8fafc` on cards, headings, or table cells without a corresponding `body.light-theme` override.

## 3. Multi-Device Responsiveness
- **Desktop (`> 1024px`):** Multi-column grids, full header navigation.
- **Tablet (`<= 1024px`):** Collapse 2-column split heroes (`hero-grid`) to 1 column; reduce dense grids to 2–3 columns.
- **Mobile (`<= 768px` & `<= 480px`):**
  - Stack multi-column order/invoice layouts (`grid-template-columns: 1fr !important`).
  - Wrap topbar clusters cleanly; truncate long user/account names with `text-overflow: ellipsis`.
  - Use horizontal scroll tracks (`overflow-x: auto`) for Flash Sale / promo strips on mobile.
  - Ensure touch targets are at least `36px–44px` tall.

## 4. Perceived Performance & Feedback
- Never leave initial data regions blank during API fetches: render shimmer skeleton cards or instant `localStorage` cache first.
- Disable action buttons with loading state (`isLoading` guard) during async requests to prevent double-submission.
- Provide clear empty, loading, and error/retry states.

## 5. Verification Checklist
Before finishing any UI change:
1. Check syntax (`node --check` on JS files).
2. Inspect both **Dark Mode** and **Light Mode** for unreadable/low-contrast text.
3. Test at desktop (`1366px`), tablet (`768px`), and mobile (`375px–412px`) widths to confirm zero horizontal overflow.
