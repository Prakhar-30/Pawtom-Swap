# Asset manifest

Every brand asset in `frontend/public/`, where it came from, and whether it is safe to use. All are hand-authored or rendered
from hand-authored SVG: no image model was involved, so there is no third-party licence question.

| Asset | Backend | Model | Date | Licence | Commercial use | Source |
|---|---|---|---|---|---|---|
| `favicon.svg` | none | hand-authored SVG | 2026-11-19 | project | yes | The logo's cat "o" (`app/components/art/Logo.tsx`): ink half, two accent contours, eye; an opposite-tone halo under the ink half so it reads on any tab colour; darker contour (`#0a6d88`) on light schemes |
| `apple-touch-icon.png` (180) | none | rendered from SVG | 2026-11-19 | project | yes | The cat "o" at 66% on a graphite `#1b1f27` tile (light ink half, cyan contours), rendered in headless Chromium |
| `icon-192.png`, `icon-512.png` | none | rendered from SVG | 2026-11-19 | project | yes | Same tile as the touch icon |
| `icon-maskable-512.png` | none | rendered from SVG | 2026-11-19 | project | yes | Same tile with the cat at 52%, inside the 80% maskable safe zone |
| `og.png` (1200×630) | none | rendered HTML | 2026-11-19 | project | yes | The wordmark (cat as the "o"), the headline in Schibsted Grotesk (OFL) and the cat "o" large, on the brand ground |
| `app/assets/fonts/stix-two-math-subset.woff2` | none | subset of STIX Two Math | earlier | OFL 1.1 | yes | Greek and maths glyphs; licence file beside the font |
