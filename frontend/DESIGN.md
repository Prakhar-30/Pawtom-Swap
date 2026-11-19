---
name: Pawtom
description: A Uniswap v4 hook drawn as a survey sheet; the price is terrain, swaps pay for how far they move it.
colors:
  survey-paper: "#eef1ec"
  paper-surface: "#f6f8f4"
  paper-raised: "#fcfdfb"
  ink: "#1b2420"
  ink-secondary: "#3b4641"
  ink-muted: "#5b6660"
  hairline: "rgb(27 36 32 / 0.1)"
  hairline-strong: "rgb(27 36 32 / 0.18)"
  graticule: "rgb(27 36 32 / 0.055)"
  contour-ink: "#9a7652"
  contour-index: "#6e5136"
  contour-faint: "rgb(154 118 82 / 0.38)"
  survey-blue: "#1f6a86"
  survey-blue-wash: "rgb(31 106 134 / 0.12)"
  benchmark-amber: "#d39628"
  benchmark-amber-text: "#855600"
  danger: "#ad3a2e"
  night-paper: "#0d1412"
  night-surface: "#131c19"
  night-raised: "#1a2420"
  night-ink: "#e3eae6"
  night-ink-secondary: "#c3cdc8"
  night-ink-muted: "#8e9a95"
  night-hairline: "rgb(227 234 230 / 0.09)"
  night-hairline-strong: "rgb(227 234 230 / 0.16)"
  night-graticule: "rgb(227 234 230 / 0.045)"
  night-contour-ink: "#b98f68"
  night-contour-index: "#d9b48f"
  night-contour-faint: "rgb(185 143 104 / 0.34)"
  night-survey-blue: "#62b6d6"
  night-survey-blue-wash: "rgb(98 182 214 / 0.14)"
  night-benchmark-amber: "#f2b544"
  night-danger: "#ee7064"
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
    backgroundColor: "{colors.ink}"
    textColor: "{colors.survey-paper}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "color-mix(in oklab, #1b2420 88%, #1f6a86)"
    textColor: "{colors.survey-paper}"
  button-secondary:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "44px"
  button-small:
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  text-link:
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
  nav-link:
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  nav-link-hover:
    backgroundColor: "{colors.hairline}"
    textColor: "{colors.ink}"
  network-pill:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.control}"
    padding: "4px 12px 4px 10px"
  icon-button:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.control}"
    size: "36px"
  top-bar:
    backgroundColor: "{colors.survey-paper}"
    textColor: "{colors.ink}"
    height: "56px"
    padding: "0 24px"
  title-block:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.s-6}"
    width: "min(520px, calc(100% - 48px))"
  legend:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.card}"
    padding: "{spacing.s-5}"
    width: "320px"
  legend-result:
    backgroundColor: "{colors.survey-paper}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.inset}"
    padding: "12px 16px"
  legend-result-charged:
    backgroundColor: "{colors.survey-blue-wash}"
    textColor: "{colors.survey-blue}"
  trade-handle:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.round}"
    size: "56px"
  beats-figure:
    backgroundColor: "{colors.paper-surface}"
    rounded: "{rounded.card}"
  skeleton:
    backgroundColor: "{colors.hairline}"
    rounded: "4px"
    width: "9ch"
    height: "0.9em"
---

# Design System: Pawtom

> **Build status (2026-11-19).** This file merges the v3 pre-build layout and UX spec with the visual system as built.
> **Built:** the landing page (`/`), with the shared shell (top bar, theme, network pill, buttons, footer). The eight
> canonical sections below (Overview to Do's and Don'ts) are written from that built code (`app/styles/tokens.css`,
> `base.css`, `shell.css`, `landing.css`, `app/components/SurveyMap.tsx`, `Beats.tsx`, `PawGlyph.tsx`, `TopBar.tsx`,
> `app/lib/contours.ts`). They are **normative for every page**, built or not; where the v3 spec disagrees on a visual
> matter, the built system wins and the spec carries a "Built" note. **Spec only (not built yet):** Swap, Dashboard,
> Analytics, Docs, the Connect sheet and wallet stack, the command menu, the mobile tab bar and sheets. Their layout and
> UX decisions are preserved unchanged in sections 0 to 8 after the canonical sections.
> Direction contract: `.impeccable/surfaces/app-routes-home-tsx.md`, visual world "Survey contours" (seed:570a580f46bc6cf5).

## Overview

**Creative North Star: "The Survey Sheet"**

The price is terrain, not a ticker. Every Pawtom surface is a sheet from a field survey: soft sage-grey paper by day,
deep slate-green paper under a field lamp by night, with sepia contour ink describing where the price can drift, survey
blue marking value paid to liquidity providers, and a single amber benchmark marking the price the hook last measured.
The geometry is real: the contours on the landing map are the hook's own Gaussian band, computed in the browser by
marching squares from live σ, and the mascot is drawn with the same machinery. Nothing on the sheet is ornament that does
not also measure something.

The component language is cartographic: a title block (cartouche) set into the map at upper left, a legend box at lower
right that reads the live numbers, a two-tone scale bar, a triangle benchmark, dashed boundary lines, hachures where a
move starts to pay, and a hairline graticule that exists only as the map's measuring grid. Panels are paper laid on paper:
a hairline border and one low shadow. Type is a single sharp grotesk (Schibsted Grotesk) with STIX supplying the Greek and
maths it lacks, so σ, μ and √ read as notation, not as fallback glyphs.

Density is calm on the marketing surface and is expected to tighten on Operate surfaces (Swap, Dashboard, Analytics),
where the same tokens apply and the mascot steps back. The system rejects the category's split hero (headline + swap
widget + badge row), Uniswap pink and glass.

**Key Characteristics:**
- Survey-sheet paper in two themes; colour carries meaning, not mood.
- Three semantic inks: sepia contour (probability terrain), survey blue (value to LPs), benchmark amber (the measured price).
- Cartographic components: title block, legend box, scale bar, benchmark, graticule, hachures.
- One sharp grotesk for everything, STIX for maths, JetBrains Mono only for addresses, hashes and code.
- Flat paper with one low elevation per panel; no decorative blur.
- Geometry computed, not drawn: contours, mascot and cat are level sets of Gaussian fields.
- Strong ease-out motion, interruptible, fully disabled under reduced motion.

## Colors

A muted survey palette: near-neutral sage paper and slate ink, with three saturated inks reserved for the three things
the mechanism is about. The light theme is the token default; the night theme redefines every role under
`:root[data-theme="dark"]` (frontmatter keys prefixed `night-`).

### Primary
- **Survey Blue** (`survey-blue`; night `night-survey-blue`): value to LPs. The charged part of a trade's path on the map,
  the hachures beyond the dead zone, the charged legend reading, the "in-range liquidity" band and donation arrow in the
  how-it-works figure, and the Pawtom series in evidence charts. Also used, as the system's interaction colour, for the
  focus ring, text selection and the live dot in the network pill. **Survey Blue Wash** (`survey-blue-wash`) is its
  tinted ground: the charged legend result and the LP band fill.

### Secondary
- **Benchmark Amber** (`benchmark-amber`; night `night-benchmark-amber`): the measured price μ and nothing else. The
  triangle benchmark on the map, the μ marks in the beats figure and the legend key's benchmark swatch. When amber sets
  text (the "μ, the measured price" label) it uses **Benchmark Amber Text** (`benchmark-amber-text`, light theme) for
  contrast; at night the fill and text values are the same.

### Tertiary
- **Contour Ink** (`contour-ink`): ordinary contour lines (0.9 px at 75% opacity) of the probability terrain, and the
  inner contours of the cat.
- **Index Contour** (`contour-index`): every fourth contour, drawn heavier (1.6 px, full opacity), as on a topographic
  sheet; also the cat's fill and outline and the band's bell curve.
- **Faint Contour** (`contour-faint`): the filled area under the bell of normal moves (at a further 35% opacity).

### Neutral
- **Survey Paper** (`survey-paper` / `night-paper`): the page and top bar ground, the inset ground of the legend result,
  the label halo on the map, and the text colour of primary buttons.
- **Paper Surface** (`paper-surface` / `night-surface`): panels laid on the sheet: title block, legend, beats figure,
  network pill, icon buttons.
- **Paper Raised** (`paper-raised` / `night-raised`): the highest paper: secondary buttons and the trade handle disc.
- **Ink** (`ink` / `night-ink`): headings, primary text, primary button ground, the uncharged trade path.
- **Ink Secondary** (`ink-secondary` / `night-ink-secondary`): ledes, body copy in panels, dead-zone lines, the w bar,
  scale bar, axes.
- **Ink Muted** (`ink-muted` / `night-ink-muted`): map labels, legend terms, captions, inactive nav, footer.
- **Hairline / Hairline Strong** (`hairline`, `hairline-strong`): alpha borders and dividers; strong for button borders,
  the window line and underline colours.
- **Graticule** (`graticule`): the 1 bp map grid; every fifth line uses Hairline.
- **Danger** (`danger` / `night-danger`): errors only (route error page). Never a charge.

### Named Rules
**The Benchmark Rule.** Amber means the measured price μ. It never means stale, pending, warning or error; staleness is
shown in muted ink.

**The Paid-Water Rule.** Survey blue marks value that reaches LPs. If a mark is blue on the map or in a chart, it is
money paid to liquidity providers (interaction states borrow it, never data that is not LP value).

**The Never-Red Charge Rule.** A charge is a transfer to LPs, not a loss: it is drawn in survey blue, never in danger red.

## Typography

**Display Font:** Schibsted Grotesk Variable (with "Pawtom Math", then ui-sans-serif, system-ui)
**Maths Font:** "Pawtom Math", a 32 KB subset of STIX Two Math (OFL) loaded by `unicode-range` for ±, Greek, primes,
arrows, mathematical operators and ⌘
**Mono Font:** JetBrains Mono Variable (0.92em), for addresses, hashes and code only

**Character:** A sharp, slightly condensed grotesk at semibold weights with tight tracking reads as an engineered map
title, not a friendly app; STIX gives σ, μ, √ and ≥ the weight of notation. No rounded typefaces.

### Hierarchy
- **Display** (650, clamp(2rem, 1.2rem + 2.6vw, 3.8125rem), 1.02, -0.035em): the hero headline in the title block only.
  2rem flat below 900 px.
- **Headline** (650, 2.4375rem, 1.08, -0.03em): section headings (evidence, close; max 22ch) and the how-it-works beat
  headings.
- **Title** (700, 1.5625rem, -0.02em): single live readouts and facts: the legend charge reading, evidence figures, the
  closing links (at 650).
- **Lede** (400, 1.25rem, 1.4): the hero subhead and beat sentences (max 46ch), in Ink Secondary. 1rem below 900 px.
- **Body** (400, 1rem, 1.5): default text; `text-wrap: pretty` on paragraphs, `balance` on headings.
- **Label** (550, 0.875rem): nav links, legend body, figure captions, footer, small buttons.
- **Caption** (400, 0.8125rem, 1.25): network pill, legend key.
- **Map label** (400, 12px; 13px at 650 for the benchmark label): every label set on the map or in a chart, with a 4 px
  paint-order halo in the paper colour so lines never run through text.

The scale is a 1.25 ratio (0.8125, 0.875, 1, 1.25, 1.5625, 2.4375, 3.8125 rem). Headings h1 to h4 share 650 weight,
-0.025em base tracking and 1.08 line height; the wordmark is 700 at 1.25rem, -0.03em.

### Named Rules
**The Two Figures Rule.** Single live readouts use lining proportional figures (`num`); tabular figures (`tnum`) are only
for numbers that align in columns: tables, feeds and amounts in input fields. Schibsted's tabular digits are wide around
"." and ",", so a lone tabular readout looks gappy.

**The Notation Rule.** Greek and maths always come from the STIX subset in the same font stack, never from a system face
and never from a separate font switch in markup.

## Layout

The landing hero is a full-bleed sheet: the map fills the viewport below the 56 px top bar (height
max(620px, min(100dvh − 56px, 920px))), and the text panels are set into it like a survey sheet's cartouche and key: the
title block at upper left (32 px from the top, on the page gutter, up to 520 px wide) and the legend box at lower right
(320 px, 32 px from the bottom). The map's own coordinates are meaningful: across is price distance from μ in bps,
centred on μ; down is seconds since the measurement (1.6 windows tall, 92 px top margin for the benchmark, 40 px bottom).

Below the hero, content sits in a 1180 px column with a gutter of max(24 px, safe-area inset) and 112 px vertical section
padding, sections divided by a hairline rule rather than background bands. How it works is a two-column split (72 px gap)
with a sticky square figure on the left and scroll-driven steps on the right (32vh between steps). Evidence is a
1.1fr / 1fr grid: chart beside facts, so the caveat sits beside the claims.

Spacing follows a 4 px base: 4, 8, 12, 16, 24, 32, 48, 72, 112 px (`s-1` to `s-9`). Panel padding is 32 px (title block)
or 24 px (legend); stacks inside panels use 16 px.

**Responsive.** Below 900 px the hero becomes a stack: title block, then the map at 380 px tall, then the legend, each
inset 24 px; the title block's footnote and the legend's title and key are dropped; how-it-works becomes one column with a
sticky 360 px figure; evidence becomes one column. Below 860 px the top nav hides and the network pill shows only its
second line. Below 600 px secondary map labels (the now line, sub-labels) hide. Below 480 px the network pill collapses to
a 36 px dot button and the top bar gutter drops to 16 px. Safe-area insets pad the top bar and footer.

### Named Rules
**The Cartouche Rule.** Text panels are set into the map; the map is never boxed beside the copy.

**The Graticule Rule.** A grid appears only as the map's measuring graticule (1 bp lines, every 5 bp stronger), never as
a decorative background pattern.

## Elevation & Depth

Paper laid on paper. Depth comes first from tone (paper, surface, raised) and a hairline border; shadows are layered,
low-alpha stacks that only say "this sheet sits on that one". Panels sit at one level; controls rise one step on hover and
settle on press. The night theme uses the same three steps with black at higher alpha.

### Shadow Vocabulary
- **Panel** (`shadow-1`: `0 1px 1px rgb(27 36 32 / 0.04), 0 2px 4px rgb(27 36 32 / 0.04)`): every panel at rest (title
  block, legend, beats figure) and buttons at rest.
- **Lift** (`shadow-2`: `0 1px 1px rgb(27 36 32 / 0.04), 0 4px 10px rgb(27 36 32 / 0.06), 0 16px 32px rgb(27 36 32 / 0.06)`):
  buttons on hover; the trade handle at rest.
- **Grab** (`shadow-3`: `0 2px 2px rgb(27 36 32 / 0.05), 0 8px 18px rgb(27 36 32 / 0.08), 0 28px 56px rgb(27 36 32 / 0.1)`):
  the trade handle on hover only, the one object on the sheet you pick up.

### Named Rules
**The One Elevation Rule.** A panel has one elevation. Anything nested inside a panel (the legend result) is inset by tone
(paper ground + hairline), never by a second shadow.

**The No Decorative Blur Rule.** No backdrop-filter, glass or blurred glows. Softness is allowed only where it encodes
uncertainty in data (the map's top and bottom fade of the hachures; the spec's soft band edge in the Window chart).

## Shapes

Gently rounded rectangles with concentric radii: panels 16 px (`card`), controls 10 px (`control`), and anything inset
in a panel is the outer radius minus the panel's inner gap (8 px, `inset`). Circles are reserved for the trade handle,
the live dot and the "here" mark on the map. Borders are 1 px alpha hairlines. Continuous corners
(`corner-shape: squircle`) are available as a progressive enhancement through the `squircle` utility; the fallback is a
plain radius so borders and shadows are never clipped.

The map has its own mark vocabulary: a triangle benchmark with a paper-coloured pip (μ), the dead zone as dotted
verticals (2 / 5 dash), the window as a dashed horizontal (6 / 6), the w bar as a solid 2 px rule, the trade path as a
round-capped 3 px ink line that becomes a 5 px survey-blue line where the move leaves the dead zone (marked by a 2 px
edge tick), and a two-tone survey scale bar (0 to 5 bps). Skeletons are 4 px rounded; the focus ring is a 2 px survey-blue
outline offset 2 px with a 6 px radius.

### Named Rules
**The Concentric Rule.** Inner radius = outer radius − padding. A 10 px control in a 16 px panel is wrong; a nested
surface in a panel with an 8 px gap is 8 px.

## Components

### Buttons
Tactile and quiet: paper or ink slabs with layered depth and a press you can feel.
- **Shape:** gently rounded (10 px), 44 px minimum height (36 px small), 20 px side padding (14 px small), 1 px
  hairline-strong border.
- **Primary:** ink ground, paper text, no border (`button-primary`). One per view; on the landing it is "Try a swap, no
  wallet needed", in the top bar the small "Launch app".
- **Secondary:** raised paper ground, ink text, hairline-strong border (`button-secondary`).
- **Hover / Focus / Active:** hover lifts to `shadow-2` (primary also mixes 12% survey blue into its ink); press scales to
  0.97 and drops to `shadow-1`; focus is the global survey-blue ring. Transforms run at 120 ms, shadows at 220 ms, strong
  ease-out.
- **Icon button:** 36 px square, surface ground, hairline border, Ink Secondary glyph; press scales to 0.94.
- **Text link:** Ink Secondary at 550 weight, underlined in hairline-strong that darkens to currentColor on hover.

### Navigation
- **Top bar:** 56 px, sticky, solid paper ground with a 1 px hairline below; Pawtom glyph (24 px) + wordmark, then nav
  links, then (right) network pill, theme toggle, small primary button.
- **Nav links:** Label type in Ink Muted, 8 / 12 px padding, 10 px radius; hover turns ink on a hairline wash; the active
  link is ink with a 2 px ink underline bar inset 12 px.
- **Network pill:** surface ground, hairline border, 10 px radius; a 7 px survey-blue live dot with a 3 px wash ring, then
  two caption lines ("Unichain Sepolia" / "block N"). Stale data (older than 20 s or a read error) turns the dot muted,
  drops the ring and reads "data N s old". Never amber.
- **Footer:** hairline above, Label type in Ink Muted, plain links.

### Cards / Containers (panels)
- **Corner Style:** 16 px.
- **Background:** Paper Surface on the Survey Paper sheet.
- **Shadow Strategy:** Panel (`shadow-1`) only; see the One Elevation Rule.
- **Border:** 1 px hairline.
- **Internal Padding:** 32 px (title block) or 24 px (legend), 16 px between parts.
- **Title block:** Display headline, Lede subhead, actions row (primary button + text link, 24 px apart), and a footnote
  in Label / Ink Muted under a hairline rule.

### Legend box (signature)
The survey key, made live. A small Label title ("Legend, live"), a definition list of terms (Ink Muted) and values
(550, right-aligned, `num`), then the **result**: an inset 8 px tile on paper ground with the charge as a Title-size
number. When the move pays, the tile washes survey blue and the number turns survey blue. Below, the key: 22 × 10 px
swatches for contour (index line over ordinary line), hachure (1 px blue stripes every 4 px) and the amber benchmark
triangle. Loading values are skeletons. It is an `aria-live` region.

### Survey map (signature)
The live pool as a survey sheet, drawn as SVG from live pool state:
- **Graticule** at 1 bp, every 5 bp in Hairline.
- **Terrain:** 18 geometric contour levels of the density p(x, t), hanging from μ like teardrops, every fourth an index
  contour.
- **Hachures:** survey-blue verticals beyond the dead zone, opacity proportional to the charge share a move to that point
  would pay (capped by `hachure-max`: 0.38 light, 0.24 night), fading at the top and bottom of the sheet.
- **Dead zone** dotted lines labelled "dead zone ±z bps / equal to the LP fee"; **window** dashed line and the w bar
  "w = σ√T"; **benchmark** triangle and label at the top; **now** line at the time since measurement.
- **The trade:** ink path from the current price, survey blue past the dead-zone edge, ending in the **trade handle**: a
  56 px raised disc (`shadow-2`, hover scale 1.06 and `shadow-3`, grabbing 0.96) holding the 36 px Pawtom glyph. It is a
  keyboard slider (arrows 0.5 bp, Shift 2 bp) with a value text that states the charge.
- **Scale bar:** two-tone, 5 px tall, 0 to 5 bps.

### How-it-works figure
A square Paper Surface panel, sticky beside three steps. One SVG re-composed per beat, cross-fading over 420 ms: the cat
(Schrödinger), the band (Heisenberg: μ, dead zone, bell, w), the flow (v4: the charged part of a swap donated to the LP
band). Inactive step headings are Ink Muted and turn Ink when active.

### Evidence chart and facts
Inline SVG charts on the page's own tokens: hairline grid, map-label type, the Pawtom series as a 3 px survey-blue line
with a survey-blue label, comparison series as a 2 px dashed Ink Secondary line. Facts are a Title-size number over Ink
Secondary text, each under a hairline rule; the caveat is a fact like the others, same size, same ink.

### Skeleton
Inline 9ch × 0.9em, 4 px radius, a hairline-to-hairline-strong shimmer (1.4 s, ease-in-out). Used for every async value.

### Pawtom glyph and illustration (signature)
Pawtom is never line art. The glyph is a level set of six anisotropic Gaussians (pad, a faint pad bridge, four toes)
computed by marching squares and drawn in currentColor. **Size ladder:** up to 20 px, one filled level set; 21 to 32 px,
the fill with one inner contour knocked out in `--glyph-inner` (set to the ground it sits on); larger, an outlined level
set with four inner contours at rising opacity. A `spread` parameter loosens the contours (more uncertainty). The cat in
How it works uses the same engine: two poses (curled, sitting) superposed as outlines, collapsing to the solid sitting
pose when the "measured" beat is reached (a 900 ms interruptible quartic ease-out).

### Motion
Strong ease-out `cubic-bezier(0.23, 1, 0.32, 1)` for everything interactive; ease-in-out
`cubic-bezier(0.77, 0, 0.175, 1)` only for the skeleton shimmer. Durations: 120 ms (press, colour), 220 ms (shadows,
legend wash, view transitions), 420 ms (beat cross-fades, heading colour). Route changes and the theme toggle use view
transitions. Under `prefers-reduced-motion` every animation and transition collapses to 1 ms and the cat blend jumps.

## Do's and Don'ts

### Do:
- **Do** use benchmark amber only for the measured price μ and its label.
- **Do** draw any value that reaches LPs (charges, donations, Pawtom's own series) in survey blue, with its wash for grounds.
- **Do** show staleness in muted ink with text ("data 40 s old").
- **Do** use `num` (lining, proportional) for single live readouts and `tnum` (tabular) only where numbers align in columns.
- **Do** set panels into the map as title block and legend, with a 1 px hairline and the Panel shadow (`shadow-1`).
- **Do** keep radii concentric: 16 px panels, 10 px controls, 8 px insets.
- **Do** compute contour geometry (terrain, glyph, cat) from Gaussian fields so it stays live and themeable.
- **Do** halo every map label in the paper colour so lines never cross text.
- **Do** keep the caveat beside the claims, in the same type size and ink.
- **Do** give every animation a reduced-motion path and every async value a skeleton.

### Don't:
- **Don't** use amber for stale, warning, pending or error states.
- **Don't** colour a charge red; it is a payment to LPs.
- **Don't** use tabular figures for a lone readout.
- **Don't** stack a second shadow inside an elevated panel; inset by tone instead.
- **Don't** use backdrop blur, glass or blurred glows.
- **Don't** draw a grid as decoration; the only grid is the map graticule.
- **Don't** draw the mascot as line art or a static illustration; it is a level set.
- **Don't** set Greek or maths in a system face; it comes from the STIX subset.
- **Don't** use rounded typefaces, Uniswap pink, or the split hero of headline + swap widget + badge row.

## Spec v3: provenance, stack and chain

> Preserved from the v3 pre-build spec ("Pawtom frontend: layouts and design system (v3, final)"). Sections 0 to 8
> below are that spec; visual decisions in them are superseded by the canonical sections above where noted.

v1 was drafted from market research, then argued against by a separate critic that applied the installed design skills
(impeccable, hallmark, design-taste-frontend, frontend-design, landing-page-design, ui-ux-pro-max, web-design-guidelines,
bencium, uizze-ui, shadcn-ui). v2 adopted its fixes except where marked; v3 adopts its second and third rounds; the third round found no S1 and one S2 (faucet abuse), now fixed. Tags show which rule drove a decision.

Stack: Vite 8 + React 19 + TypeScript; React Router 7 **framework mode** with `prerender` for `/` and `/docs/*`;
wallet providers (wagmi, Privy, solariskit) render client-only to avoid hydration mismatch; spike result: `@privy-io/wagmi`'s
sync replaces every wagmi connector with Privy's own (`connectors.setState`), which would wipe solariskit's wallets, so
it is **not used**; a small Pawtom bridge appends the Privy embedded wallet's EIP-1193 provider as one extra `injected`
connector (`id: "privy"`) and connects it after social login, leaving solariskit's connectors intact; email OTP uses Privy headless `useLoginWithEmail` so the input can
carry `autocomplete="one-time-code"`; solariskit (wagmi 3) for wallets + Privy for X / Google / email; TanStack Query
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

- **Connect** opens one sheet: social row first (X, Google, email via Privy, email OTP with `autocomplete="one-time-code"`),
  then external wallets (solariskit list). Privy's embedded wallet is bridged into the same wagmi 3 config, so every
  hook downstream sees one account. Connected: avatar (polycon) + short address; menu: copy, explorer, dashboard,
  disconnect.
- **No wallet gate anywhere.** Every page renders from public RPC + indexer. A write action opens the Connect sheet in
  place and resumes the exact action after connecting (amount, tokens preserved).
- **Gas for social wallets** [critic S1]: "Get test ETH and tokens" is one action backed by a rate-limited serverless
  drip (Vercel function, funded burner): 0.001 ETH + test USDC/WETH once per address, idempotency key = address.
  Abuse limits [critic round 3]: only requests carrying a Privy auth token verified server-side, max 3 per IP per day,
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
  Add / Remove → Connect sheet if needed.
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
docs · BlurHash for raster images (Privy/X avatars, token logos, OG images) · view transitions between routes and for the token chip · swipe-to-dismiss sheets ·
predictive back · one-time-code autofill · idempotency keys (tx submit, Supabase writes) · safe-triangle submenus.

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
