---
name: Voice Agent Web
register: product
summary: A restrained dark operations interface for creating, monitoring, and reviewing voice-agent tasks.
colors:
  background: "#0f1115"
  surface: "#181c24"
  border: "#2a3140"
  text: "#e6e9ef"
  muted: "#8a93a6"
  accent: "#7fbcff"
  success: "#95e3a8"
  warning: "#ffd07f"
  danger: "#ff8888"
fonts:
  body: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
radii:
  control: "6px"
  card: "8px"
  pill: "999px"
---

# Design

## 1. Overview

Voice Agent Web is a quiet control room for asynchronous voice and SMS operations. The visual system is dark, compact, and operational: a fixed sidebar, constrained content width, clear form controls, bordered panels, and status-first task surfaces. The design should preserve the existing identity while improving clarity, states, and density where needed.

The interface serves repeated work, not persuasion. It should load directly into useful screens, keep navigation predictable, and make running work, failures, and ambiguous responses easy to scan.

## 2. Colors

Use the committed CSS variables in `src/styles.css` as the source of truth:

- `--bg: #0f1115` for the app background and active navigation surfaces.
- `--panel: #181c24` for sidebars, cards, inputs, and contained tool areas.
- `--border: #2a3140` for structural borders, dividers, and secondary controls.
- `--text: #e6e9ef` for primary text.
- `--muted: #8a93a6` for labels, metadata, and secondary descriptions.
- `--accent: #7fbcff` for primary actions, links, current selections, focus outlines, and running state.
- `--accent-2: #95e3a8` for success and completed state.
- `--warn: #ffd07f` for warning or needs-attention state.
- `--error: #ff8888` for destructive and failed state.

Color use should remain restrained. Accent color is functional, not decorative. Avoid purple gradients, neon glows, beige/cream panels, and monochrome blue saturation. State indicators must not rely on color alone; pair color with text, labels, icons, or position.

## 3. Typography

Use the existing system sans stack for all UI:

`ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`

Keep type scales fixed and compact. Product screens should favor legible labels, concise headings, and scannable metadata over display typography. Use heading hierarchy sparingly: page titles and panel titles should orient the user without dominating the workspace. Body copy should stay direct and task-focused.

Avoid fluid viewport-scaled type, decorative display fonts, tracked uppercase eyebrows, and oversized hero-style headings inside tool surfaces.

## 4. Elevation

The app currently uses borders and surface contrast instead of shadows. Preserve that low-elevation model:

- Use `--panel` plus a `1px` `--border` stroke for cards, inputs, sidebars, and grouped controls.
- Use spacing and dividers for hierarchy before adding shadows.
- Reserve elevation for true overlays such as dialogs, popovers, toasts, or menus.
- Keep shadows subtle and functional if introduced; do not use glassmorphism or decorative glow.

## 5. Components

Core components should follow the existing vocabulary:

- App shell: `220px` sidebar with a bordered right edge and a constrained main content area around `980px`.
- Navigation links: compact block links, `6px` radius, active state using `--bg` and `--accent`.
- Buttons: primary filled accent, secondary transparent with border, destructive filled danger. Every button needs hover, focus, disabled, and loading behavior when async.
- Inputs, textareas, and selects: panel background, border, `6px` radius, full width, clear label above, accent focus outline.
- Cards: panel background, `1px` border, `8px` radius, compact padding, used for discrete repeated items or contained task tools.
- List rows: flex layout with dividers, metadata in muted text, enough spacing for repeated scanning.
- Status pills: rounded pill with explicit status text, bordered state color, and compact sizing.
- Toolbars: horizontal command areas with fixed gaps and right-aligned secondary actions when useful.

Do not nest cards inside cards. Use inline sections, tables, lists, or full-width bands when grouping grows beyond a single item.

## 6. Do's and Don'ts

Do make operational state visible before promotion or decoration. Do keep CLI and web experimentation language aligned. Do use familiar controls for forms, tabs, tables, filters, status, and actions. Do design empty, loading, error, and ambiguous states as first-class product states.

Do not create a landing page when a working app screen is expected. Do not add decorative AI motifs, gradient text, side-stripe card accents, or generic SaaS hero metrics. Do not obscure sensitive workflow details behind conversational copy. Do not ship controls without keyboard focus states and disabled/loading/error handling.
