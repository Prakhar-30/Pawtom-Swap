# Asset manifest

Every brand asset in `frontend/public/`, where it came from, and whether it is safe to use. All are hand-authored or rendered
from hand-authored SVG: no image model was involved, so there is no third-party licence question.

| Asset | Backend | Model | Date | Licence | Commercial use | Source |
|---|---|---|---|---|---|---|
| `favicon.svg` | none | hand-authored SVG | 2026-11-19 | project | yes | Generated from the mascot geometry (`app/components/art/geometry.ts`: head, eye, axis); masked eyes; an opposite-tone halo under the ink half so it reads on any tab colour |
| `apple-touch-icon.png` (180) | none | rendered from SVG | 2026-11-19 | project | yes | The head mark at 64% on a `#f0f2f5` tile, rendered in headless Chromium |
| `icon-192.png`, `icon-512.png` | none | rendered from SVG | 2026-11-19 | project | yes | Same tile as the touch icon |
| `icon-maskable-512.png` | none | rendered from SVG | 2026-11-19 | project | yes | Same tile; the mark sits inside the 80% maskable safe zone (checked with a circle crop) |
| `og.png` (1200×630) | none | rendered HTML | 2026-11-19 | project | yes | Wordmark, head mark and headline in Schibsted Grotesk (OFL) on the brand ground |
| `app/assets/fonts/stix-two-math-subset.woff2` | none | subset of STIX Two Math | earlier | OFL 1.1 | yes | Greek and maths glyphs; licence file beside the font |
