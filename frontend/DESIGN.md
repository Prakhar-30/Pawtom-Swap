---
name: Pawtom
description: A Uniswap v4 hook whose swaps pay for how far they move the price; graphite and soft grey with one Cherenkov cyan.
colors:
  bg: "#f0f2f5"
  surface: "#f7f8fa"
  raised: "#ffffff"
  ink: "#1b1f27"
  ink-2: "#434a56"
  muted: "#626a77"
  line: "rgb(27 31 39 / 0.13)"
  line-strong: "rgb(27 31 39 / 0.22)"
  grid: "rgb(27 31 39 / 0.05)"
  accent: "#3fcff2"
  accent-ink: "#10151c"
  accent-text: "#0a6d88"
  accent-soft: "rgb(63 207 242 / 0.16)"
  accent-edge: "rgb(16 21 28 / 0.18)"
  contour: "#9aa1ad"
  contour-index: "#434a56"
  contour-faint: "rgb(98 106 119 / 0.3)"
  lp: "#1c7450"
  lp-soft: "rgb(28 116 80 / 0.1)"
  danger: "#b3322c"
  danger-soft: "rgb(179 50 44 / 0.08)"
  focus: "#0a6d88"
  scrim: "rgb(16 21 28 / 0.4)"
  token-usdc: "#2775ca"
  token-weth: "#4d5566"
  night-bg: "#1b1f27"
  night-surface: "#232832"
  night-raised: "#2c323e"
  night-ink: "#f0f2f5"
  night-ink-2: "#c4c9d2"
  night-muted: "#959caa"
  night-line: "rgb(240 242 245 / 0.11)"
  night-line-strong: "rgb(240 242 245 / 0.2)"
  night-grid: "rgb(240 242 245 / 0.04)"
  night-accent-text: "#5fd8f5"
  night-accent-soft: "rgb(63 207 242 / 0.14)"
  night-contour: "#6e7686"
  night-contour-index: "#c4c9d2"
  night-lp: "#62d59c"
  night-lp-soft: "rgb(98 213 156 / 0.12)"
  night-danger: "#ff7d70"
  night-focus: "#5fd8f5"
typography:
  display:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2rem, 1.2rem + 2.6vw, 3.8125rem)"
    fontWeight: 650
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.4375rem"
    fontWeight: 650
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5625rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  lede:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 1.4
  body:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  button:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
  label:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 550
    lineHeight: 1.5
  tab-label:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.2
  caption:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.25
  map-label:
    fontFamily: "Schibsted Grotesk Variable, Pawtom Math, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  mono:
    fontFamily: "JetBrains Mono Variable, ui-monospace, monospace"
    fontSize: "0.92em"
    letterSpacing: "0em"
rounded:
  card: "16px"
  control: "10px"
  inset: "8px"
  tight: "6px"
  sm: "4px"
  mark: "2px"
  chip: "999px"
  round: "50%"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "72px"
  s-9: "112px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "44px"
  icon-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    size: "36px"
  top-bar:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    height: "56px"
  tab-bar:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.muted}"
    typography: "{typography.tab-label}"
    height: "64px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "{spacing.s-5}"
  swap-field:
    backgroundColor: "{colors.bg}"
    rounded: "{rounded.inset}"
    padding: "{spacing.s-4}"
  review-sheet:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    width: "440px"
  menu-item:
    rounded: "{rounded.tight}"
    height: "36px"
  status-pill:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    typography: "{typography.caption}"
    rounded: "{rounded.chip}"
  skeleton:
    backgroundColor: "{colors.line}"
    rounded: "{rounded.sm}"
    width: "9ch"
    height: "0.9em"
---

# Design System: Pawtom

> **Build status (2026-11-19).** Every page is built: Home, Swap, Pool (list, new position, position), Portfolio,
> Analytics, Docs, the 404, the command menu, the account popover, the phone tab bar and the review sheet. The canonical
> sections below (Overview to Do's and Don'ts) are written from that code (`app/styles/tokens.css` and the per-surface
> stylesheets, `app/components/**`). They are **normative for every page**. The v3 spec after them is kept as the record
> of layout and UX decisions; where it disagrees with this half (it predates the Cherenkov palette, names Dashboard where
> the page is now Portfolio, and puts Docs in the nav), this half wins.

## Overview

**Creative North Star: "The Measured Price"**

Pawtom's idea is a measurement: the hook records the pool price once per window, and a swap pays for how far it moves
the price away from that record. The system is built around making that one value, μ, and the distance from it,
visible and calm. Graphite ink on soft grey paper carries everything structural; a single Cherenkov cyan (the blue light
of a particle outrunning light in water) marks the act of measuring and the one thing to do on each screen; a green
marks value paid to liquidity providers; red marks errors and nothing else.

The landing page draws the live pool as a contour map whose geometry is the hook's own Gaussian band, computed in the
browser from live σ. The app surfaces (Swap, Pool, Portfolio, Analytics) are Operate mode: dense, scannable, familiar
trading patterns (order entry on the right, review before signing), with the brand in precise details rather than
decoration. Docs are Read mode and live apart from the app, reached only through explicit links.

**Key Characteristics:**
- One base pair (graphite and soft grey) and one contrast accent (cyan), in two themes; colour carries meaning.
- The accent is "act here" and "the measurement": primary buttons, μ, focus. Green is "paid to LPs". Red is "error".
- One sharp grotesk (Schibsted Grotesk) for everything, STIX for maths, JetBrains Mono only for addresses and hashes.
- Panels are flat sheets: tone, a hairline border and one low layered shadow.
- Radii are a concentric ladder: 16 panel, 10 control, 8 inset, 6 menu item, 4 skeleton, 2 mark, pill.
- Strong ease-out motion, 120 to 420 ms, interruptible, collapsed under reduced motion.
- A custom mascot, Pawtom: a cat split down its axis, measured half in ink, uncertain half in contour rings of the accent.

## Colors

The light theme is the token default; the night theme redefines every role under `:root[data-theme="dark"]` (front
matter keys prefixed `night-`). Every text pairing meets WCAG 2.2 AA in both themes; chart series were checked with the
dataviz palette validator (separation and contrast pass in light and dark).

### Primary
- **Cherenkov Cyan** (`accent`, both themes `#3fcff2`): the fill of the primary button (one per view), the measured-price
  marker μ, the selected range on the LP chart, the uncertain half of the mascot. Text on it is `accent-ink` (`#10151c`).
  When the accent sets text or a thin stroke on paper it uses **Accent Text** (`accent-text`: `#0a6d88` light, `#5fd8f5`
  night), which is also the focus colour. **Accent Soft** is its wash: the selected range, the dead-zone band in charts,
  the window-due notice.

### Secondary
- **LP Green** (`lp`: `#1c7450` light, `#62d59c` night): value that reaches liquidity providers. The charged part of a
  trade's path, the charge meter fill, "In range" status, share-of-charges figures, charge cells in tables, charged-swap
  dots in charts. **LP Soft** is its ground (the deposit estimate, the charged charge block).

### Neutral
- **Background / Surface / Raised** (`bg`, `surface`, `raised`): the page, panels on it, and the highest paper (secondary
  buttons, the review sheet's large values, tooltips).
- **Ink / Ink 2 / Muted** (`ink`, `ink-2`, `muted`): primary text and the measured-price line in charts; secondary copy;
  labels, captions and chart context (the pool price line is muted gray context).
- **Line / Line Strong** (`line`, `line-strong`): alpha borders and dividers; strong for control borders and crosshairs.
- **Grid** (`grid`): the map graticule only.
- **Contour / Contour Index / Contour Faint**: the landing map's probability terrain (every fourth line heavier).
- **Danger** (`danger`, `danger-soft`): errors only (failed steps, "Not enough USDC", reverted transactions).
- **Token marks** (`token-usdc`, `token-weth`): the two coins' circular marks and the deposit ratio bar, same in both themes.
- **Scrim** (`scrim`): the dimming behind the review sheet. **Accent Edge** (`accent-edge`): the primary button's hairline.

### Bands (landing)
The landing page changes ground in sudden, full-width bands: **inverse** (`.band-inverse`: graphite in the light theme,
paper in the dark theme) behind the live review step and the closing call to action, and **accent** (`.band-accent`:
Cherenkov cyan with ink text, 9.96:1) once, behind the tagline. A band re-declares the colour tokens, so everything
inside it adapts. The app pages have no bands.

### Named Rules
**The One Accent Rule.** Cyan means "act here" or "the measured price". It is never decoration, never a series colour for
ordinary data, and never a status.

**The Paid-to-LPs Rule.** Green marks value that reaches LPs, and nothing else; success ticks in the review sheet use ink.

**The Never-Red Charge Rule.** A charge is a payment to LPs, not a loss: it is never drawn in danger red.

## Typography

**Display Font:** Schibsted Grotesk Variable (with "Pawtom Math", then ui-sans-serif, system-ui)
**Maths Font:** "Pawtom Math", a 32 KB subset of STIX Two Math (OFL) loaded by `unicode-range` for ±, Greek, primes,
arrows, mathematical operators and ⌘
**Mono Font:** JetBrains Mono Variable (0.92em), for addresses, transaction hashes and code only

**Character:** A sharp grotesk at semibold weights with tight tracking; STIX gives σ, μ, √ and ≥ the weight of notation.
No rounded typefaces; numerals in display art (the 404) are square-ended to match.

### Hierarchy
- **Display** (650, clamp(2rem, 1.2rem + 2.6vw, 3.8125rem), 1.02): the landing headline only.
- **Headline** (650, 2.4375rem): landing section headings and the 404.
- **Title** (650 to 700, 1.5625rem): page titles in app headers (Swap, USDC / WETH, Your portfolio), large amounts.
- **Lede** (400, 1.25rem): the landing subhead.
- **Body** (400, 1rem, 1.5): default; `text-wrap: pretty` on paragraphs, `balance` on headings.
- **Label** (550, 0.875rem): nav, buttons in dense rows, table cells, legends.
- **Caption** (400, 0.8125rem): fact labels, field labels, footnotes, chart ticks (12 px in SVG).
- **Tab label** (600, 0.6875rem): the phone tab bar only.

### Named Rules
**The Figures Rule.** Schibsted's tabular set widens "." and "," to digit width, so tabular figures (`tnum`) are used only
in the editable amount inputs, where they stop digits jittering while typing. Everything else uses lining proportional
figures (`num`), and numeric table columns align by right alignment.

**The Notation Rule.** Greek and maths come from the STIX subset in the same font stack, never from a system face.

**The Sentence Case Rule.** Headings, buttons and labels are sentence case. Loading labels end in "…".

## Layout

App pages sit in a centred column (1120 to 1320 px) with a gutter of max(24 px, safe-area inset). Swap and New position
use the trading layout: the context (mechanism map, range chart) on the left, the action column on the right (480 px on Swap, 440 px on New position);
below 1000 to 1100 px the action column comes first. Pool, Portfolio and Analytics share one header card (pair marks or
title, then a five-fact strip divided by hairlines) followed by panels. A single filter row (Analytics' range) sits
above everything it scopes. The landing is a full-bleed live map with the title block and legend set into it, then a
live strip, three step cards, evidence, and three route cards.

Spacing follows a 4 px base: 4, 8, 12, 16, 24, 32, 48, 72, 112 px (`s-1` to `s-9`).

**Responsive.** Below 768 px the phone tab bar (Swap, Pool, Portfolio, Analytics) replaces the top nav and the page gains
64 px plus the safe-area inset of bottom padding. The swap card's action bar is sticky at the bottom edge (above the tab
bar on phones), so the primary button is never scrolled out of reach. Panels are `minmax(0, 1fr)` grids: tables and tab
rows scroll inside them with a faded right edge (`scroll-mask-x`), and the page never widens. At 360 px and below the
wordmark steps aside for the cat "o" alone. On coarse pointers every control is at least 44 px; inline links get an
invisible hit area instead.

### Named Rules
**The Action Column Rule.** The primary action lives inside its card, on the right on desktop and first on phones.

**The One Filter Row Rule.** Filters sit in one row above the content they scope, and live in the URL.

## Elevation & Depth

Depth comes from tone (bg, surface, raised) and a hairline border; shadows are layered, low-alpha stacks. Panels sit at
one level; buttons rise one step on hover and settle on press; the review sheet and popovers use the third step.

### Shadow Vocabulary
- **Panel** (`shadow-1`): every panel and card at rest; buttons at rest.
- **Lift** (`shadow-2`): buttons and route cards on hover; tooltips; the trade handle.
- **Float** (`shadow-3`): the review sheet, popovers, the command menu.

### Named Rules
**The One Elevation Rule.** A panel has one elevation. Anything nested in it (swap fields, review values, position rows)
is inset by tone, never by a second shadow.

**The Glass Rule.** Glass (a translucent tint with backdrop blur) is used only where something live sits behind it:
the landing header over the live map and the bands, the hero's title block and legend set into the map, and a light
blur on the scrim behind the review sheet. Never on app panels or cards, where numbers must read instantly. The tint
carries the contrast (`--glass`, `--glass-strong`), not the blur; under `prefers-reduced-transparency` glass becomes a
solid surface.

## Shapes

A concentric radius ladder (inner radius = outer radius − padding): `card` 16 px for panels; `control` 10 px for buttons,
inputs and menus; `inset` 8 px for a control inside a panel (swap fields, review values, position rows); `tight` 6 px
for an item inside a menu, kbd keys and the focus ring; `sm` 4 px for skeletons and inline code; `mark` 2 px for legend
keys, the nav underline, ticks and the sheet grip; `chip` for pills, tracks and bars. Circles are reserved for token
marks, status dots, the trade handle and chart dots. Borders are 1 px alpha hairlines. Continuous corners are a
progressive enhancement through the `squircle` utility.

### Named Rules
**The Concentric Rule.** A 10 px control inside a 16 px panel with an 8 px gap is wrong; it is 8 px.

## Components

### Buttons
- **Primary:** accent ground, accent-ink text, accent-edge hairline (`button-primary`); one per view. It names the
  blocker when there is one ("Connect to swap", "Switch to Unichain Sepolia", "Not enough USDC") and the action when
  there is not ("Review swap").
- **Secondary:** raised ground, ink text, line-strong border. **Danger** variant: secondary with danger text (Remove).
- **States:** hover lifts to `shadow-2`; press scales to 0.97; focus is a 2 px focus-colour ring offset 2 px; disabled
  drops to 55% opacity. 44 px tall (36 px small, 44 px on touch).
- **Icon button:** 36 px square (44 px on touch), surface ground, hairline border.
- **Text link:** underlined in line-strong, darkening to currentColor on hover.

### Navigation and shell
- **Top bar:** 56 px, sticky; the logo (below), a Testnet tag, nav (Swap, Pool, Portfolio,
  Analytics; the active link carries a 2 px underline), then search (⌘K), a live status dot with a tooltip, the theme
  toggle and the account button. Docs is not in the nav; it opens only from explicit links.
- **Account popover:** address with copy, balances, "Get test USDC and WETH", Portfolio, explorer links, Disconnect.
- **Wrong network:** a bar under the top bar with the fix in it (Switch).
- **Phone tab bar:** four tabs, 24 px icons at 1.8 stroke, tab labels, safe-area padding.
- **Skip link:** "Skip to content", visible on first Tab.

### Panels and header cards
Surface ground, 16 px radius, hairline border, `shadow-1`, 24 px padding. Header cards add a fact strip: five
`dt`/`dd` pairs divided by hairlines, each value a skeleton until read.

### Swap card (signature, Operate)
Two fields on the bg ground (8 px inset), each with label, a large amount input (tabular), a static token chip and a
balance line with Max; a flip button between them. Then the charge block (the Pawtom charge in bps and tokens, a meter
from 0 to the cap with its zone label, and "How the charge works"), minimum received, network cost, a details
disclosure, the sticky action bar (primary button and "Simulate instead, nothing is sent") and the window line.

### Review sheet
A drawer from the right on desktop (440 px) and from the bottom on phones, over the scrim. Large pay and receive values,
then review rows; the charge row is highlighted. Steps (approve, then the action) show "Confirm in your wallet",
"Waiting for the block", a check when done, and an explorer link; errors say what to do and the button becomes "Try
again". Swipe or back dismisses it except while a step runs.

### Liquidity
The range chart: a liquidity histogram, the current price (dashed), μ (accent triangle) and its dead zone, and the
selected range with two draggable, keyboard-movable handles (36 px invisible grab area). Presets (Narrow, Common, Wide,
Full) and min/max price inputs with "% from now". Position rows show the range, amounts, a status pill (dot plus words)
and the share of each charge.

### Charts
One y-axis per chart. Gray context series, ink for μ, LP green for value to LPs, accent wash for the dead zone. Solid
hairline grid, clean ticks, 2 px lines, ≥ 8 px dots with a 2 px surface ring. A crosshair snaps to the nearest point; the
tooltip lists every series, value first, keyed by a short line; arrow keys move it. Charts draw at their container's real
width (220 px tall on phones, 300 px on desktop). Refetching dims the previous render instead of flashing skeletons.

**The price valley** (`PriceValley`, landing hero and the swap page's Charge tab). The charge drawn as a landscape a
daily trader reads at a glance, from the hook's own kernel: the floor is μ with a flat free zone (accent wash, ±z), the
walls are the extra charge, height(p) = cap · K(|p − μ| − z), rising to the cap (dashed). Your trade is a handle you drag
either way (an ARIA slider; arrows ±1 bp, shift ±10). Climbing the wall is charged (LP green line and area: paid to
LPs); walking back toward μ is free (dotted accent). The view spans the free zone plus about 4.5 widths, so the ramp is
always visible; the x axis is in plain percent with ticks at the free zone's edges. "Preview a re-measure" glides μ to
the price (GSAP), so the valley visibly moves under the trade.

### Status pill
A dot and words, never colour alone: "In range" (LP green dot), "Out of range" (outlined dot).

### Empty states and the 404
The empty-state scene (Pawtom on a floor of loosening rings) above a heading, one sentence and the next action. The 404
is "4, an unmeasured cat, 4" with "Nothing measured here", then Go to Swap and Home.

### Skeleton
Inline 9ch × 0.9em, 4 px radius, a line-to-line-strong shimmer. Every async value has one.

### Logo
The word in lowercase, "paw" and "tom" in Schibsted Grotesk 700 at −0.035em, with the split cat as the "o": its left half
solid ink with an open eye, its right half two contour lines in the accent. The name carries the mascot, so there is no
separate glyph beside it. The cat sits on the baseline at x-height with its ears rising like ascenders (0.86em square,
0.1em clear of the "w"). Colours are tokens (ink, accent, bg as the eye), so it follows the theme. The cat alone is the
icon wherever the word won't fit: the favicon (with an opposite-tone halo so the ink half reads on any tab colour, and
a darker contour on light schemes), the app icons (a graphite tile) and headers at 360 px and below. Code:
`app/components/art/Logo.tsx` (`Wordmark`, `CatO`).

### Pawtom (mascot and illustration)
A cat split down its axis of symmetry: the left half measured (solid ink, eye open), the right half still a probability
(contour rings in the accent, eye shut, tail curled like a question mark). Measuring fills the right half in. Size ladder:
40 px and under, the head mark; up to 112 px, a simplified figure; larger, full detail. The
three story beats (Measurement, Uncertainty, Payment) share one 480 × 320 sheet and play from idle to active as they
scroll into view.

**Pawtom, acted** (`CatActor`, GSAP). The life is in the drawing, not in moving it around the screen. The figure has
parts to act with (closed, happy and dead eyes, a smile, a yawning mouth, a tongue, a raised forepaw; whiskers and inner
ears that move), and CatActor plays them: breathing, a tail on its own pivot, and small random actions (blinks, whisker
twitches, ear flicks, glances, tail flicks, the odd yawn or groom). Scenes: *groom* (licking a paw: busy while a
transaction confirms), *happy* (alive: measured, happy eyes, a smile, a hop and sparkles), *dead* (Schrödinger's other
outcome: crossed eyes, tongue out, rolled onto its side). The landing's hero and cyan-band cats are drawn in place in
the page; the corner cat (desktop only) peeks from the bottom-left gutter, ducks down while a page cat is on screen,
rises on hover, takes the palette of the band behind it, and acts out `catMood()`: groom while pending, happy on
success, dead for a moment on failure. There are no on-page controls on the cat (removed by request): loops are
finite on phones and reduced motion holds still poses. `html[data-motion="paused"]` still stops every loop, ready for
a future settings entry; note that continuous desktop loops need such a pause control to meet WCAG 2.2.2.

**The confirmation loader** (`TxLoader`). Confirming opens a frosted-glass modal over everything (transitions-dev modal
timing): the cat on top (grooming, then happy or dead), a status line, and each step with its own state: numbered while
waiting, a spinner while the wallet asks, a slower ring while the block confirms, a drawn ink check when done, a cross
on failure, and a View link per transaction. Success shows the summary and Done; failure the reason, Try again and Back
to review.

**Token symbols and your avatar.** Tokens show their real marks (`TokenIcon`): USDC's coin, the Ether diamond for ETH,
the diamond in a dashed ring for WETH. Once connected the header shows only your avatar (`Avatar`): a cat built from the
logo's head mark with traits read off your address (background, fur, a patch, eye colour and shape), the same for the
same wallet every time. Header CTAs are full pills and its icon controls circles.

### Motion
Strong ease-out `cubic-bezier(0.23, 1, 0.32, 1)` for everything interactive; ease-in-out only for the skeleton
shimmer. 120 ms (press, colour), 220 ms (shadows, dims), 420 ms (story beats). Animations are interruptible. Under
`prefers-reduced-motion` transitions collapse to 1 ms and the art renders its final state.

**Page transitions** (view transitions, from transitions-dev's page slide, tuned to read on a phone: 28 px over 340 ms,
4 px blur). The page eases back and fades while the next slides in from the direction you are going, in the app's order
(Swap, Pool, Portfolio, Analytics; back reverses); landing to app rises. The active tab's underline (top bar) and pill
(tab bar) are shared elements that glide to the new tab. Headers, the tab bar, the corner cat and its controls hold
still. Browsers without view transitions get a page entrance instead.

**Ambient loops** (the companion, the landing's floating glass cards and its drifting light) run only on larger screens
and stop under reduced motion (or `html[data-motion="paused"]`).

## Do's and Don'ts

### Do:
- **Do** show the charge before anyone signs, as its own highlighted row.
- **Do** keep the primary action inside its card, named after the blocker when there is one.
- **Do** use cyan only for the primary action, μ and focus; green only for value to LPs; red only for errors.
- **Do** use `num` everywhere except the editable amount inputs, and right-align numeric columns.
- **Do** keep radii on the concentric ladder and colours on tokens; add a token before adding a value.
- **Do** give every async value a skeleton and every animation a reduced-motion path.
- **Do** keep filters, tabs and presets in the URL.

### Don't:
- **Don't** colour a charge red; it is a payment to LPs.
- **Don't** put a second accent colour or a gradient on a button.
- **Don't** stack a second shadow inside an elevated panel.
- **Don't** use glass where nothing live sits behind it, and never on app panels; no glows.
- **Don't** put two y-scales on one chart.
- **Don't** set Greek or maths in a system face.
- **Don't** use rounded typefaces, Uniswap pink, or the split hero of headline + swap widget + badge row.
- **Don't** put Docs in the app navigation.

## Spec v3: provenance, stack and chain

> Preserved from the v3 pre-build spec ("Pawtom frontend: layouts and design system (v3, final)"). Sections 0 to 8
> below are that spec; visual decisions in them are superseded by the canonical sections above where noted.

v1 was drafted from market research, then argued against by a separate critic that applied the installed design skills
(impeccable, hallmark, design-taste-frontend, frontend-design, landing-page-design, ui-ux-pro-max, web-design-guidelines,
bencium, uizze-ui, shadcn-ui). v2 adopted its fixes except where marked; v3 adopts its second and third rounds; the third round found no S1 and one S2 (faucet abuse), now fixed. Tags show which rule drove a decision.

Stack: Vite 8 + React 19 + TypeScript; React Router 7 **framework mode** with `prerender` for `/` and `/docs/*`;
wallets: solariskit on wagmi 3 (browser wallets, WalletConnect, Base), no social login (owner decision: Pawtom is a DeFi
venue, not a social app; Privy was built, then removed); TanStack Query
(stale-while-revalidate); React Router 7 (view transitions); Motion (interruptible springs); cmdk; sonner; vaul; Radix
primitives. Supabase arrives with the backend (indexer + profiles).
Chain: Unichain Sepolia (1301). Hook v6 `0x4c252FC4735909D935e1BdD29C82ab3E130510c4`, PoolManager
`0x00B036B58a818B1BC34d502D3fE730Db729e62AC`, router `0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba` (plain ERC-20
approve, not Permit2: the critic's Permit2 point does not apply to this router), V4Quoter
`0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472`.

## 0. The product, truthfully

A Uniswap v4 hook. Each pool keeps a reference price μ, re-measured at the **first swap after the window T has passed**
(and only with liquidity in range). Moves within the dead zone (= LP fee) of μ pay only the LP fee; moves beyond it pay
a growing share, capped at 40 bps, donated to in-range LPs in the same swap. Width of "normal" moves: w = σ√T.
It charges **distance moved**, not knowledge: on real Unichain flow, displacing swaps paid ~2× more per dollar. Copy
never claims to detect informed traders.

## 1. Global shell

- **Top bar** (56 px, sticky, surface at 80% + backdrop blur, alpha bottom border): Pawtom glyph + wordmark · Swap ·
  Dashboard · Analytics · Docs · ⌘K search pill (with `⌘K` hint) · **network pill** · theme toggle · **one Connect
  button**. No separate "Pool" nav: liquidity lives in Dashboard. [lpd one CTA]

  > **Built (landing; supersedes the visual parts above):** the top bar is solid sheet colour (Survey Paper) with a 1 px hairline below: no translucency and no backdrop blur (The No Decorative Blur Rule). Built contents: glyph + wordmark · Swap · Dashboard · Analytics · Docs · network pill · theme toggle · a small primary "Launch app" button. The ⌘K pill and the Connect button are spec only; when the wallet stack lands, Connect takes the Launch-app slot so the bar keeps one CTA.

- **Network pill** = chain + "Testnet" mark + data freshness (line 1 "Unichain Sepolia", line 2 "block 1.2 s ago"); when data is stale it
  shows muted ink + a clock icon + "data 40 s old" (amber is reserved for the mechanism) (SWR status). Two lines, no
  middle-dot string. Values never show USD; test tokens show token amounts only. [critic S2]

  > **Built:** two lines ("Unichain Sepolia" / "block N") beside a survey-blue live dot; when data is older than 20 s or the read fails, the dot turns muted and line 2 reads "data N s old". The "Testnet" mark and the clock icon are not built yet. Amber never appears here (The Benchmark Rule).

- **Connect** opens solariskit's wallet list directly (browser wallets, WalletConnect, Base). No social login: the
  owner decided against it (a DeFi venue, not a social app). Connected: short address; menu: copy, dashboard, an
  explorer submenu (safe-triangle aiming), disconnect.
- **No wallet gate anywhere.** Every page renders from public RPC + indexer. A write action opens the wallet list in
  place and resumes the exact action after connecting (amount, tokens preserved).
- **Test gas and tokens** [critic S1]: "Get test ETH and tokens" is one action backed by a rate-limited serverless
  drip (Vercel function, funded burner): 0.001 ETH + test USDC/WETH once per address, idempotency key = address.
  Abuse limits [critic round 3]: a signed message from the address (proves control), max 3 per IP per day,
  skip addresses already holding ≥ 0.0005 ETH; when the drip wallet runs low the button reads "Faucet empty, try
  Simulate" so it never dead-ends. Built
  as the first backend piece, right after the frontend. Until it ships, and for anyone who never connects, every swap
  card has **"Simulate this swap"**: it runs the exact quote and shows the full result (output, charge, where it lands on
  the curve, LPs paid) with no wallet and no gas.
- **Command menu** (⌘K / Ctrl K, also `/` on swap for token search): pages, tokens, actions ("Swap 1 WETH → USDC",
  "Copy hook address", "Toggle theme"), docs headings. Every action shows its shortcut on the right.
- **Shortcuts** (ignored while an input has focus) shown in tooltips: `F` flip, `M` max, `Esc` close, `G S` / `G D` / `G A` navigate, `?` shortcut sheet.
- **Mobile** (< 768 px): top bar = glyph + network dot + Connect; bottom tab bar (Swap · Dashboard · Analytics · More)
  with `env(safe-area-inset-bottom)`; More holds Docs, theme, search. Sheets (token picker, settings, connect, review)
  are vaul bottom sheets: swipe-to-dismiss, and each pushes a history entry so Android back / predictive back closes the
  sheet, not the page.
- **Theme**: first visit follows `prefers-color-scheme`; the choice is stored and applied by an inline script before first
  paint in the prerendered HTML (no flash).

  > **Built:** as specified (choice stored as `pawtom-theme`, inline script sets `data-theme` before paint, `theme-color` metas per scheme); the toggle switches through a view transition unless reduced motion is on.

- **Footer** on landing and docs only.

  > **Built:** landing footer (testnet notice, GitHub, hook contract, Docs).


## 2. Landing (`/`), pre-rendered

Goal: grasp it in 10 s, try it with no wallet, trust it in 60 s.

1. **Hero** (one viewport). Left: balanced headline **"Swaps pay for how far they move the price."** Subhead (the charge depends on distance from μ,
   not on trade size): **"Swaps near the last measured price pay the LP fee. Moves away pay LPs."** (13 words: a
   deliberate one-word waiver of the 12-word rule, for accuracy) Primary CTA **"Try a swap, no wallet
   needed"** → `/swap`; secondary text link "How it works". Right: **the live charge curve**, the product itself
   [hm signature; critic S1]: the pool's real μ, dead zone and band (band width driven by live σ), and a draggable trade
   marker that starts at the *current* price (not at μ), so a small swap that starts beyond the dead zone visibly pays; dragging shows "this move pays 12.4 bps → LPs" from the formula with live parameters. The Pawtom glyph sits
   in the curve as the marker's handle.

  > **Built (supersedes the left/right split above):** the hero is the full-bleed survey map of the live pool (contours from live σ, μ benchmark, dead zone, window and w bar, hachures where a move pays). Headline, subhead, primary CTA and "How it works" link sit in the title block at upper left; the live charge reading ("this move pays N bps") sits in the legend box at lower right; the trade starts at the current price and the Pawtom glyph is its draggable handle. Copy as specified. See Layout (The Cartouche Rule) and Components (Survey map, Legend box).

2. **How it works**: one diagram that advances through three beats as you scroll (Measure → Uncertainty → Charge), the
   same SVG re-composed, not three cards. Each beat's heading names the physics in sentence case
   ("Schrödinger: the price is measured, then left alone", "Heisenberg: the band of normal moves", "Uniswap v4: the
   charge goes to LPs in the same swap"), then one sentence.

  > **Built:** a sticky square figure beside three scroll-driven steps; the same SVG re-composed per beat (cat, band, flow). Beat 2 reads "Heisenberg: a band of normal moves".

3. **Evidence**, honest and inline-SVG (themes correctly): six-year backtest (8–10% less LP loss) · split-invariance
   (99.97% vs 52%) · 2,190 / 2,190 on-chain replay. Directly beside them, the caveat in the same type size: "On real
   Unichain flow, displacing swaps paid about twice as much per dollar. Next: a reference that tracks fair value inside
   the window, without an oracle." [critic S1]

  > **Built:** heading "The evidence, including where it falls short"; the split-invariance chart (Pawtom 99.97% in survey blue vs linear surcharge 52% dashed) beside three facts (8–10%, 2,190 of 2,190, About 2×); the caveat is the third fact, same size and ink. Link to the docs for the full evidence.

4. **Closing**: one row of three plain links: "Trade", "Provide liquidity", "Integrate". [critic S2: no card triad]

  > **Built:** heading "Start where you are" with the three links set large (Title size, underlined).

5. Footer.

Dropped from v1: the 4-number live strip (hero-metric template; reads ~0 on testnet). [imp refuse]

## 3. Swap (`/swap`), the core (Operate mode: brand lives in precision, no mascot) [imp]

Desktop ≥ 1200 px: swap card (440 px) left-centre, **Mechanism panel** right. < 1200 px: card, then panel as tabs below.

**Swap card**
- Auto slippage = price-impact buffer, plus charge headroom when the window is due or
  closes within 5 s (cap 40 bps). If the submit
  re-quote is worse than the shown minimum received, stop and show the difference before sending. [critic S2]
- Header: "Swap" · quote age as text ("Quote 2 s old", re-quotes every new block while focused) · settings (origin-aware
  popover: slippage Auto / custom, deadline; changing slippage back to Auto shows an undo toast).
- "You pay": amount (tabular, 32 px), token chip (opens token picker: search, recent, balances; morphs via view
  transition), balance with **Max** and **50%** (44 px hit areas via padding), when connected.
- **Flip** (40 px visual, 44 px hit, concentric radius, optically centred arrow; `F`).
- "You receive": quoted amount (exact-in) **or** required input (exact-out, when the user types in this field).
- **Charge row with meter** (shown once, never collapsed): a bullet chart: dead zone (hatched, labelled "LP fee only")
  → band → cap, marker at this trade with value in bps and token amount; zones labelled, never colour alone
  [uupm colour-only]. Exact-in: charge reduces output; exact-out: charge raises input; the row says which.
- Always visible: **Pawtom charge** · **Minimum received** (includes charge and slippage) · **Network cost**.
- Collapsible "Details" summary line (e.g. "1 WETH = 2,256.10 USDC · impact 0.04%"): rate (direction toggle), LP fee,
  price impact, max slippage, route (Pawtom pool, 1 hop).
- **Window state line** (truth, not a countdown) [critic S1]: "Window open 0:23 of 60 s" → past T: "Window due: your swap
  re-measures the price; the charge is re-quoted on submit." The quote is re-fetched at submit and the minimum received
  covers the charge.
- **Primary button**, label = the blocker: Enter an amount → Connect to swap → Switch to Unichain Sepolia → Get test ETH
  and tokens → Approve USDC (step 1 of 2; exact amount by default, "unlimited" toggle) → Swap → Swapping… (tx link) → Swapped (explorer link, "Swap again").
  Submit carries an idempotency key (one in-flight tx per key; double clicks are no-ops). Tactile: scale 0.97 on press,
  100 ms.
- **Escalation** only when price impact ≥ 3% or charge + impact ≥ 1% of output: button becomes "Review high-cost swap"
  → review sheet. Charges below that stay inline. [critic S1: 25 bps would catch nearly every charged trade]
- After a swap: optimistic row in Recent swaps (pending → confirmed, or rolled back with an error toast).

**Mechanism panel** (tabs: Window · Curve · Swaps)
- Window: price line for the last 30 min with μ, dead zone band and w band (the only blurred element: the band's soft
  edge = uncertainty) [critic S1 blur]; a "re-measure" tick on the axis at each collapse.

  > **Built-system note:** this soft band edge is the one sanctioned blur, because it encodes uncertainty (data, not decoration). No other blur.

- Curve: K(x) with the current trade's path shaded (avgK), live parameters listed (σ, T, w, z, cap).
- Swaps: last 20 swaps through the hook, masked scroll edges; charged rows show the charge; the user's own pinned.
- Testnet sparsity: a labelled toggle **"Replay a real hour"** (whole panel tinted + pinned banner; replay data never
  reaches the swap card's quote) (Unichain mainnet ETH/USDC, from our real-flow dataset)
  fills the panel with real data, clearly marked as a replay. [critic S2]
- Skeletons for every async region.

## 4. Dashboard (`/dashboard/:address?`), personal

- Address in the URL (shareable); no address + not connected → a single input "Paste an address or ENS" (ENS resolved
  on Ethereum mainnet) + "or connect". Empty states explain what will appear and link to the action. [critic S2]
- Summary shows the roles the user has: Trader (swaps, volume, charges paid, avg bps) and/or LP (positions, LP fees,
  charges received). Net only when both non-zero. Counts, no prior-period deltas until 30 days of data. [critic S2]
- **Your swaps** table: time, pair, in, out, charge (bps + amount), tx; filters (pair, charged only); clearing filters
  gives an undo toast. Histogram of your charges only above 20 swaps.
- **Your liquidity**: positions in Pawtom pools: range bar vs current price, in-range state, fees + charges received;
  Add / Remove → the wallet list if needed.
- Saved addresses (watchlist) with undo on remove.

## 5. Analytics (`/analytics`), platform

Decision: Analytics is platform-only; personal lives in Dashboard (avoids duplicate surfaces). [critic S2]
- 4 tiles max: Swaps · Charged share · Charges to LPs · Avg charge (bps). Each with data age.
- **Hero chart, the honest one**: charge per dollar for swaps moving **away from μ vs toward μ** over time (computable
  from the hook's own state on testnet). The mainnet real-flow study (displacing vs restoring against Binance) is a
  separate, labelled static chart with its own definition. [critic S2]
- Then: charge distribution (histogram) · σ and window length over time · re-measure frequency.
- Tables: pools · largest charges · recent re-measures.
- Data: indexer (Supabase, with the backend); until then, client `getLogs` over recent blocks with SWR caching and a
  visible "last 24 h" scope.

## 6. Docs (`/docs/*`), pre-rendered MDX

Three columns: left nav (Introduction · Mechanism · Integrating · Contracts · Audit · Deployments · FAQ), centre prose,
right on-page TOC. The **live curve widget** sits inline and sticky within the mechanism section (sliders: σ, T, fee,
cap). Addresses with copy buttons and explorer links. Integrator quickstart: quote with V4Quoter (viem snippet).
Equations with KaTeX (STIX Two Math). The sidebar is an expanded tree (Stripe, Vercel). Safe-triangle aiming lives where
submenus are natural: the top-bar **Docs** menu (sections → pages) and the account menu (Explorer → per-contract links).

## 7. Design system (v3 spec: craft checklist)

> **Superseded by the built system.** The v3 "spectral lines" palette table (sodium amber = measurement, helium teal
> = paid to LPs) and the v3 type paragraph are replaced by the canonical **Colors** and **Typography** sections above,
> written from `app/styles/tokens.css`: survey-sheet paper, sepia contour ink, survey blue (`#1f6a86` / `#62b6d6`) for
> value to LPs in place of teal, benchmark amber for the measured price only. Kept decisions from v3: no cream, violet,
> acid green or Uniswap pink; a charge is never red; Schibsted Grotesk for UI and display (not rounded); STIX for Greek
> and maths (built as a STIX Two **Math** subset via `unicode-range`, not STIX Two Text); JetBrains Mono only for
> addresses, hashes, code; KaTeX for equations in Docs; ⌘ as an SVG `kbd` glyph (the subset also covers U+2318).
> No Inter, Space Grotesk, Orbitron. The figures rule is refined by The Two Figures Rule (`num` for lone readouts,
> `tnum` for columns and amounts in fields).

**Craft rules** (every component): tabular numbers · optical centering (glyphs nudged by measured offsets) ·
concentric radii (inner = outer − padding) · continuous corners (`corner-shape: squircle` as progressive enhancement;
fallback is plain `border-radius`, so shadows and borders are never clipped) · alpha borders · layered shadows (2–3 stacked, low alpha) · balanced headlines (`text-wrap:
balance`) · origin-aware popovers (`transform-origin` from Radix's `--radix-popover-content-transform-origin`) · strong
ease-out `cubic-bezier(.23,1,.32,1)` · masked scroll edges (`mask-image` gradients on scrollers) · tactile buttons
(0.97 scale, 100 ms) · interruptible animations (Motion springs, never CSS keyframes for interaction) · reduced motion
respected · 44 px hit targets · safe-area insets · skeleton loaders · optimistic updates · undo toasts (slippage,
filters, watchlist; never for transactions, which cannot be undone) · SWR everywhere · pre-render landing and
docs · BlurHash for raster images (token logos, OG images) · view transitions between routes and for the token chip · swipe-to-dismiss sheets ·
predictive back · idempotency keys (tx submit, Supabase writes) · safe-triangle submenus.

> **Built status of the checklist (landing):** built: optical centring of the handle glyph, concentric radii, alpha
> borders, layered shadows, balanced headlines, strong ease-out, tactile buttons (built at 120 ms, `--d-fast`, rather
> than 100 ms), interruptible animation (the cat blend restarts from where it is; rAF, not keyframes), reduced motion,
> 44 px targets, safe-area insets, skeleton loaders, SWR (TanStack Query), pre-rendered landing, view transitions
> between routes and for the theme. Defined but not yet applied: continuous corners (`squircle` utility) and masked
> scroll edges (`scroll-mask` utility). Everything else in the list is spec for the unbuilt pages.

## 8. Mascot and illustration: Pawtom

Pawtom is never line art. It is an **implicit surface**: a level set of a sum of Gaussians, the same probability packet
the hook computes. [critic S1; imp "SVG doing geometry"]
- **Glyph**: a paw print made of five Gaussian blobs drawn as contour lines (a topographic map of a probability density).
- **Live**: its spread is w = σ√T. Higher σ loosens the contours into fog; at a re-measure the contours snap to one crisp
  outline (sharpness change only, no luminance flash). [hm floor 7]
- **Heisenberg**: contours keep constant area: squeeze one axis, the other stretches.
- **v4**: the "box" is two hairline brackets, `beforeSwap` and `afterSwap`, the paw steps through.
- **Charged**: amber contours peel off and flow into the teal LP band.
- **The cat is the landing diagram**: a level set blending two poses (curled asleep, sitting alert) is the superposition;
  the scroll-driven "Measure" beat collapses it to one pose (alert). Also on the 404 and empty states.
- **Size ladder**: 16 px favicon = one filled level set; 20–32 px = filled shape + one inner contour; ≥ 48 px = full
  contours, live σ. The wordmark carries identity at small sizes.
- **Performance**: precomputed 64×64 field, marching squares only when σ changes, static under reduced motion.
- Computed in the browser (marching squares on a Gaussian field, SVG paths), so it stays live, themeable and tiny.

> **Built status (landing) and supersessions.** Normative description: Components → Pawtom glyph and illustration.
> - **Glyph:** built, as six Gaussians (pad, a faint pad bridge, four toes) rather than five; outlined level set with
>   inner contours at ≥ 33 px, fill + one knocked-out contour at 21–32 px, one filled level set at ≤ 20 px (the
>   ladder's thresholds as built). It is the top-bar mark (24 px) and the map's trade handle (36 px in a 56 px disc).
> - **Live σ:** the `spread` parameter exists; it is not yet wired to live σ, and the snap-to-crisp re-measure is spec.
> - **Heisenberg constant area** and the **v4 brackets**: spec, not built.
> - **Charged:** superseded colour: charged contours flow in **survey blue** into the LP band, never amber (The
>   Benchmark Rule: amber is the measured price only). "Teal LP band" reads survey-blue LP band.
> - **The cat:** built as the how-it-works figure: two poses as separate outlines while superposed, collapsing to the
>   solid sitting pose on the Measure beat. 404 and empty-state uses are spec.
> - **Performance:** fields are sampled at 40×40 (≤ 32 px) or 72×72 and memoised per size and spread; the cat at 110×110;
>   the map terrain at up to 220×120 and recomputed only when size or w changes. Static under reduced motion.
