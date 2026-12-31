---
name: "SAN WhatsApp Gateway"
description: "Dual-surface design system: High-Density Enterprise Operate console and State Kiosk Print public landing page."
colors:
  operate-primary: "#10B981"
  operate-primary-hover: "#059669"
  operate-on-primary: "#030712"
  operate-background: "#030712"
  operate-surface: "#0B0F19"
  operate-surface-subtle: "#111827"
  operate-on-surface: "#F9FAFB"
  operate-on-surface-muted: "#9CA3AF"
  operate-border: "#1F2937"
  operate-accent: "#0EA5E9"
  operate-warning: "#F59E0B"
  operate-error: "#EF4444"
  operate-info: "#3B82F6"
  operate-light-primary: "#047857"
  operate-light-background: "#F1F5F9"
  operate-light-surface: "#FFFFFF"
  operate-light-surface-subtle: "#F8FAFC"
  operate-light-on-surface: "#0F172A"
  operate-light-on-surface-muted: "#475569"
  operate-light-border: "#E2E8F0"
  operate-light-accent: "#0284C7"
  kiosk-board: "#E2DCD1"
  kiosk-board-deep: "#D7D2C6"
  kiosk-board-paper: "#EAE5DC"
  kiosk-navy: "#213860"
  kiosk-navy-ink: "#1A2D4E"
  kiosk-red: "#BD3928"
  kiosk-red-ink: "#9D2E20"
  kiosk-olive: "#6B7745"
  kiosk-olive-dark: "#4F5932"
  kiosk-slate: "#353941"
  kiosk-muted: "#525861"
typography:
  display:
    fontFamily: "Pragati Narrow, Archivo Narrow, Arial, sans-serif"
    fontSize: "5.5rem"
    fontWeight: 700
    lineHeight: 0.87
    letterSpacing: "0.005em"
  headline:
    fontFamily: "Archivo Narrow, Spline Sans, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "0.02em"
  title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "JetBrains Mono Kiosk, JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.04em"
rounded:
  none: "0px"
  sm: "4px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "20px"
  space-6: "24px"
  space-8: "32px"
  space-10: "40px"
  space-12: "48px"
  space-16: "64px"
components:
  button-operate-primary:
    backgroundColor: "{colors.operate-primary}"
    textColor: "{colors.operate-on-primary}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "48px"
  button-operate-primary-hover:
    backgroundColor: "{colors.operate-primary-hover}"
  button-operate-secondary:
    backgroundColor: "{colors.operate-surface-subtle}"
    textColor: "{colors.operate-on-surface}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "48px"
  button-kiosk-signin:
    backgroundColor: "{colors.kiosk-navy}"
    textColor: "{colors.kiosk-board-paper}"
    rounded: "{rounded.none}"
    padding: "0 20px"
    height: "46px"
  button-kiosk-signin-hover:
    backgroundColor: "{colors.kiosk-red}"
  button-kiosk-copy:
    backgroundColor: "{colors.kiosk-red}"
    textColor: "{colors.kiosk-board-paper}"
    rounded: "{rounded.none}"
    padding: "0 18px"
    height: "44px"
  button-kiosk-copy-hover:
    backgroundColor: "{colors.kiosk-red-ink}"
  button-kiosk-outline:
    backgroundColor: "{colors.kiosk-board}"
    textColor: "{colors.kiosk-navy}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "46px"
  input-operate:
    backgroundColor: "{colors.operate-surface-subtle}"
    textColor: "{colors.operate-on-surface}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "48px"
  card-operate:
    backgroundColor: "{colors.operate-surface}"
    textColor: "{colors.operate-on-surface}"
    rounded: "{rounded.md}"
    padding: "16px"
  card-kiosk-stub:
    backgroundColor: "{colors.kiosk-board-paper}"
    textColor: "{colors.kiosk-navy}"
    rounded: "{rounded.none}"
    padding: "0 12px 0 0"
    height: "44px"
  badge-operate-status:
    backgroundColor: "{colors.operate-surface}"
    textColor: "{colors.operate-on-surface}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
---

# Design System: SAN WhatsApp Gateway

## Overview

**Creative North Star: "Sovereign Switchboard and Civic Dispatch Ledger"**

SAN WhatsApp Gateway operates across two strictly isolated visual contexts within one Next.js 15 application. The authenticated Operate console (`/dashboard`, `/login`, `/sessions`, `/apps`, `/flows`, `/logs`, `/settings`, `/pair`) uses a High-Density Enterprise dark-first instrument aesthetic built around obsidian slate surfaces, signal emerald primary actions, and non-destructive five-state telemetry (Cold Skeleton, Empty, Populated, Stale-While-Revalidate, and Actionable Error).

When `ENABLE_LANDING_PAGE=true` is enabled at runtime, the optional public landing page at `/` adopts the State Kiosk Print visual world scoped strictly under `.san-landing`. Rather than glowing dark SaaS gradients or generic marketing cards, the landing surface presents a perforated ticket dispatch strip printed in three restricted offset inks (night navy, civic vermilion red, and depot olive green) on recycled gray-buff board.

Both worlds reject purple/indigo gradients, neon borders, soft 3D clay illustrations, external CDN font requests, and placeholder Lorem Ipsum. Every control enforces 44px+ interactive targets, visible keyboard focus rings, `tabular-nums` alignment on metrics, and full `prefers-reduced-motion: reduce` compliance.

**Key Characteristics:**
- Strict surface separation: `--san-*` tokens govern the Operate console while `.san-landing` isolates `--kiosk-*` State Kiosk Print tokens.
- Zero external font or script dependencies under strict CSP (`font-src 'self'`, `img-src 'self' data: blob:`).
- Deterministic 4px spacing base, crisp 1px-1.5px borders, and zero-shadow or minimal-elevation layering.
- Accessibility-first interaction: 44px-48px touch targets, semantic landmarks, `aria-live` state feedback, and English/French parity.

## Colors

The system maintains two intentional palettes: an emerald-and-obsidian High-Density Enterprise palette for daily gateway operations (with a light-theme toggle), and a three-ink offset-print palette on recycled board for the opt-in public landing page.

### Primary
- **Signal Emerald (`operate-primary`)**: High-contrast emerald fill used for primary operator CTAs, active navigation tabs, and unread indicator dots in the dark Operate console, darkening on hover (`operate-primary-hover`) with obsidian text (`operate-on-primary`) and shifting to deeper forest emerald (`operate-light-primary`) in light mode.
- **Night Navy Ink (`kiosk-navy`)**: Primary structural ink of the State Kiosk Print landing page, governing display headlines, `1.5px` frames, `4px` horizontal section rules, primary Sign In buttons, and comparison headers, paired with deeper body ink (`kiosk-navy-ink`) for long-form copy and terminal panels.

### Secondary
- **Telemetry Sky (`operate-accent`)**: Cool sky accent reserved in the Operate console for keyboard focus rings, driver badges (`waha_gows`), inline secondary action links, and live SSE event labels, adapting cleanly in light mode (`operate-light-accent`).
- **Civic Vermilion Red (`kiosk-red`)**: High-urgency print accent on `.san-landing` reserved exclusively for active ticket stub selection, the primary `COPY` action, hover transitions, keyboard focus outlines, and the `463 BREAKER` seal, paired with `kiosk-red-ink` for hover states and negative comparison cells.

### Tertiary
- **Depot Olive Green (`kiosk-olive`)**: Functional clearance ink on `.san-landing` marking the `BULLMQ FIFO` pacing gate, the `WAHA GOWS` active status pill (`kiosk-olive-dark`), copy confirmation states, and affirmative ledger cells.
- **Operate Semantic Statuses (`operate-warning`, `operate-error`, `operate-info`)**: Amber (`operate-warning`) marks paused sessions and offline revalidation pills; crimson (`operate-error`) flags `timelock_463` alerts, DLQ entries, and error banners; diagnostic blue (`operate-info`) marks informational indicators.

### Neutral
- **Obsidian Console Stack (`operate-background`, `operate-surface`, `operate-surface-subtle`, `operate-border`)**: Deep obsidian canvas (`operate-background`), elevated slate card/header panels (`operate-surface`), recessed control fields (`operate-surface-subtle`), and crisp `1px` borders (`operate-border`), supporting crisp chalk copy (`operate-on-surface`) and muted steel metadata (`operate-on-surface-muted`).
- **Operate Light Neutral Stack (`operate-light-background`, `operate-light-surface`, `operate-light-surface-subtle`, `operate-light-border`)**: High-legibility slate-paper fallback activated by `[data-theme="light"]` with deep ink text (`operate-light-on-surface`) and muted slate labels (`operate-light-on-surface-muted`).
- **Recycled Kiosk Board Stack (`kiosk-board`, `kiosk-board-deep`, `kiosk-board-paper`, `kiosk-slate`, `kiosk-muted`)**: Tiled gray-buff paper board (`kiosk-board`) layered with deeper table headers (`kiosk-board-deep`), warm ticket paper surfaces (`kiosk-board-paper`), charcoal body copy (`kiosk-slate`), and stamped ash tags (`kiosk-muted`).

### Named Rules
**The Surface Isolation Rule.** Never import `--kiosk-*` print tokens into Operate console components, and never bleed `--san-*` dark neon-emerald surfaces into `.san-landing`.
**The Three-Ink Discipline Rule.** Within `.san-landing`, reserve civic vermilion red for active lane state, `COPY`, and `463 BREAKER` warnings, and reserve depot olive green for queue clearance and affirmative comparison cells.

## Typography

**Display Font:** `Pragati Narrow` (fallback `Archivo Narrow, Arial, sans-serif`) on the public landing page; `Inter` (fallback `-apple-system, sans-serif`) in the Operate console
**Body Font:** `Inter` (fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) in Operate; `Spline Sans` (self-hosted WOFF2) on `.san-landing`
**Label/Mono Font:** `JetBrains Mono` / `JetBrains Mono Kiosk` (fallback `ui-monospace, SFMono-Regular, Menlo, monospace`)

**Character:** Compact geometric grotesques and tabular monospace figures balance high information density in the admin switchboard against monumental condensed newspaper-ticket authority on the public kiosk surface.

### Hierarchy
- **Display** (`700`, `clamp(44px, 6.7vw, 88px)` / `5.5rem`, `0.87` line-height, `0.005em` tracking): Uppercase two-line three-ink monument headline on `.san-landing` (`ONE WHATSAPP LINE. / EVERY APP ISOLATED.`).
- **Headline** (`700`, `clamp(22px, 2.1vw, 28px)` / `1.75rem`, `1.15` line-height): Condensed `Archivo Narrow` section titles (`01 / How SAN compares`, narrative chapters, and ticket labels).
- **Title** (`700`, `1.25rem` / `20px`, `1.25` line-height, `-0.025em` tracking): Operate console page titles in `DashboardShell` and `LoginPage` (`text-xl` and `text-lg`), paired with `14px` card subheadings (`text-sm font-bold`).
- **Body** (`400`-`500`, `0.875rem` / `14px`, `1.35`-`1.55` line-height): Base UI copy, table cells (`13px` in kiosk ledger, `12px` `text-xs` in dense Operate tables), and narrative chapters capped at readable measure.
- **Label** (`600`, `0.625rem`-`0.75rem` / `10px`-`12px`, `0.04em`-`0.06em` tracking, uppercase in tags/tabs): Monospace API key prefixes, quota counters, status pills, CLI flags, and `EN / FR` toggle labels.

### Named Rules
**The Tabular Numerals Rule.** Apply `font-variant-numeric: tabular-nums` on every counter, 24h message metric, quota indicator, TOTP input, timestamp, and ticket stub index (`01`, `02`, `03`).
**The Self-Hosted Font Rule.** Serve all landing display and body fonts exclusively from local `/fonts/*.woff2` assets and keep Operate console fonts offline-safe without external CDN stylesheet requests.

## Layout

Both surfaces constrain content centrally within clean horizontal rhythm while tuning density for their audience. The Operate console uses a sticky full-width header (`max-w-7xl` / `1280px` inner container, `px-4`, `py-6`, `space-y-6`) above responsive 12-column / 5-column split grids (`lg:grid-cols-5` pairing a 3-column session health table with a 2-column live SSE feed) and `4px`-stepped spacing (`4px` to `64px`).

The `.san-landing` surface uses a wider editorial container (`max-width: 1440px`, `padding-inline: clamp(16px, 4.6vw, 66px)`) anchored by a `80px`-minimum civic header, an above-the-fold CLI ledger bar, and a 10-track horizontal `kiosk-ticket-strip` grid (`minmax(210px, 1.85fr)` stubs -> connectors -> `BULLMQ FIFO` -> `WAHA GOWS` -> `463 BREAKER` -> dashed separator -> two roadmap stubs).

At `max-width: 1120px`, the ticket strip collapses into a 2-column grid (hiding horizontal arrow connectors and dashed separators) and split sections (`minmax(220px, 280px) minmax(0, 1fr)`) stack vertically. Below `820px`, 3-column narrative grids and 2-column install grids stack to 1 column with bottom hairlines replacing vertical cell dividers; below `600px`, the ticket strip stacks to 1 column while comparison tables scroll smoothly inside `.kiosk-table-wrap`.

## Elevation & Depth

Depth is communicated primarily through crisp `1px` or `1.5px` structural borders and tonal surface stepping rather than blurred drop shadows. The Operate console steps from obsidian root (`operate-background`) to console surface (`operate-surface`) to subtle interactive wells (`operate-surface-subtle`), reserving `--san-shadow-sm` through `--san-shadow-xl` only for floating overlays or optional light elevation. The State Kiosk Print landing page is strictly flat (`box-shadow: none`) and derives depth purely from offset ink fills, `4px` horizontal rules, `1.5px` solid frames, and `2px` dashed ticket perforations.

### Shadow Vocabulary
- **Flat / None (`none`)**: Default surface state across all `.san-landing` components and rest-state Operate cards.
- **Subtle (`0 1px 2px 0 rgba(0, 0, 0, 0.05)`)**: Light-touch separation for compact Operate controls when elevated in light theme.
- **Medium / Modal (`0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)` to `0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)`)**: Reserved for floating dialogs (`WhatsNewModal`) above the sticky console header (`z-30`).

### Named Rules
**The Flat-Print Depth Rule.** Never apply CSS `box-shadow`, glassmorphism blur, or radial glow effects to `.san-landing`; express hierarchy strictly with ink contrast, rule thickness (`1px`, `1.5px`, `4px`), and paper board tones.
**The Hairline Layering Rule.** In the Operate console, separate nested panels (`surface` inside `background`, `surface-subtle` inside `surface`) with `1px` solid `operate-border` strokes rather than heavy drop shadows.

## Shapes

The Operate console pairs crisp utility corners (`4px` radius `sm` on buttons, inputs, code chips, and skeleton bars; `8px` radius `md` on section cards and alert banners; `12px` radius `lg` on the centered login card) with full-pill status indicators (`9999px` radius `full` on `StatusBadge` and `RevalidatingPill`).

In contrast, `.san-landing` enforces a sharp zero-radius print geometry (`0px` on all cards, buttons, CLI bars, code blocks, and comparison tables), using `9999px` circles strictly inside miniature geometric ticket dots (`kiosk-dot` `9px`, `kiosk-tick-dot` `5px`) and `2px`-`3px` dashed vertical borders to evoke tear-off dispatch perforations.

## Components

### Buttons
- **Shape:** Subtle square-cut corners (`4px` radius) in Operate; crisp zero-radius rectangular plates (`0px` radius) in `.san-landing`.
- **Primary:** Operate primary actions fill with `operate-primary` and `operate-on-primary` bold `12px`-`14px` text at `48px` (`min-h-12`) height and `0 16px` horizontal padding; `.san-landing` uses solid `kiosk-navy` (`46px` height, `0 20px` padding) for Sign In and `kiosk-red` (`44px` height, `0 18px` padding) for `COPY`.
- **Hover / Focus:** Operate primary shifts to `operate-primary-hover` (`150ms` `cubic-bezier(0.2, 0.0, 0.0, 1.0)`) with a `2px` `operate-accent` focus ring; `.san-landing` buttons translate `(-1px, -1px)` over `140ms` `cubic-bezier(0.16, 1, 0.3, 1)` (`Sign In` flips to `kiosk-red`, `COPY` darkens to `kiosk-red-ink` and shifts to `kiosk-olive-dark` when copied) with a `2px` `kiosk-red` focus outline.
- **Secondary / Ghost / Outline:** Operate secondary controls use `operate-surface-subtle` with `1px` `operate-border` (`48px` height); `.san-landing` `GitHub` and install tabs use transparent fill with `1.5px` `kiosk-navy` strokes, inverting to `kiosk-navy` fill on active tab (`aria-selected="true"`) or hover.

### Chips
- **Style:** Full-pill `StatusBadge` and `RevalidatingPill` (`9999px` radius, `4px 10px` padding, `12px` medium `tabular-nums` text) featuring an `8px` semantic status dot; `.san-landing` uses sharp `0px` rectangular tags (`1.5px` or `1px` border, uppercase `JetBrains Mono Kiosk`).
- **State:** `active`/`delivered`/`sent` maps to `operate-success`, `pairing`/`queued`/`pending` maps to `operate-accent`, `timelock_463`/`dlq`/`failed` maps to `operate-error`, `paused`/offline maps to `operate-warning`, and disconnected defaults to `operate-border`.

### Cards / Containers
- **Corner Style:** `8px` (`md`) on Operate dashboard panels and `12px` (`lg`) on `/login`; `0px` (`none`) on `.san-landing` dispatch cards, narrative grid cells, and dark `kiosk-navy-ink` code panels.
- **Background:** `operate-surface` on `operate-background` in Operate; `kiosk-board-paper` on `kiosk-board` in `.san-landing` (with `kiosk-olive` solid fill for the `BULLMQ FIFO` gate and transparent fill for roadmap placeholders).
- **Shadow Strategy:** Flat `none` at rest, relying on `1px` `operate-border` or `1.5px` `kiosk-navy` frames.
- **Internal Padding:** `16px` (`space-4`) on Operate dashboard cards, `24px` (`space-6`) on login card and narrative cells (`24px 20px`), `14px 10px` to `18px 20px` on kiosk strip cards and code blocks.

### Inputs / Fields
- **Style:** `48px` (`min-h-12`) height, `4px` radius (`sm`), `1px` `operate-border`, `operate-surface-subtle` background, `0 12px` horizontal padding, and `tabular-nums` monospace styling on TOTP/API fields.
- **Focus:** `2px` focus-visible ring in `operate-accent` (`--san-color-border-focus`) with zero outline suppression.
- **Error / Disabled:** Validation and submission errors render in a dedicated `role="alert"` `ErrorBanner` (`operate-error` tinted background and border) with localized hints and a `48px` retry button; disabled submit buttons drop to `0.6` opacity.

### Navigation
- **Style, typography, default/hover/active states, mobile treatment:** Operate `DashboardShell` renders a sticky top header (`z-30`, `1px` bottom border, `max-w-7xl`) with brand favicon, `waDriver` monospace badge, wrapping `48px`-tall nav links (`operate-primary` active pill vs `operate-surface-subtle` hover), live `RevalidatingPill`, `What's New`, `LanguageSwitcher`, `ThemeToggle`, and `Logout`. `.san-landing` `LandingNav` renders a static `80px`-min top bar with a `1.5px` bottom `kiosk-navy` rule, geometric brand mark (`78x39`), `44px` anchor links (`Story`, `Queues`, `Compare`, `Install`) shifting to `kiosk-red` with `6px` underline offset on hover, `EN / FR` toggle, and solid `kiosk-navy` `Sign In` button, wrapping cleanly across mobile widths.

### Ticket Dispatch Strip
Interactive horizontal routing diagram in `LandingHero` (`kiosk-ticket-strip`) linking three clickable `44px` perforated app stubs (`01 OTP AUTH`, `02 SHOP ORDERS`, `03 CRM SUPPORT`) with a live `aria-live="polite"` inspector panel (`LandingNarrative`), flowing via arrow connectors through the `kiosk-olive` `BULLMQ FIFO` gate, `WAHA GOWS` active plate, `kiosk-red` `463 BREAKER` seal, and dashed-divider roadmap stubs (`BAILEYS`, `META CLOUD`).

## Do's and Don'ts

### Do:
- **Do** enforce `44px`-`48px` minimum hit targets (`min-h-12` in Operate, `min-height: 44px` in `.san-landing`) on every link, tab, button, and form input.
- **Do** apply `font-variant-numeric: tabular-nums` to all live counters, timestamps, TOTP codes, and queue metrics.
- **Do** preserve all five non-destructive UI states (`ColdSkeletonRows`, `EmptyStateView`, `Populated`, `RevalidatingPill` for SWR/offline, and actionable `ErrorBanner` with retry) on every Operate data view.
- **Do** pair every color, spacing, and typography decision with existing `--san-*` (`tokens.css`) or `--kiosk-*` (`landing-tokens.css`) custom properties, keeping `.san-landing` scoped away from Operate routes.
- **Do** respect `@media (prefers-reduced-motion: reduce)` by collapsing transitions and animations to `0.01ms`.

### Don't:
- **Don't** introduce purple/indigo gradients, glowing neon shadows, glassmorphism blurs, or 3D clay illustrations on either surface.
- **Don't** add external Google Fonts links, third-party CDN stylesheets, or unhosted image URLs that violate the strict `font-src 'self'` and `img-src 'self' data: blob:` CSP.
- **Don't** place `box-shadow` or rounded corners onto `.san-landing` cards, buttons, tables, or CLI panels (except the `9999px` miniature geometric dots inside ticket marks).
- **Don't** invent placeholder testimonials, fake star counts, latency claims, or present `baileys` / `meta_cloud` roadmap stubs as active drivers.
- **Don't** suppress `:focus-visible` outlines or apply `select-none` globally on `<body>` where operators and developers copy CLI commands and synthetic payloads.
