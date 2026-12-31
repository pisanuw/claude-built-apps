# CHANGES

## 2026-08-19 v1.0.0

Initial implementation of Game Palette Inspector (Daily Project Ideas 2026-06-19-1, Weekend tier).

- Palette bench: hex/picker chips, background marker, three presets, screenshot upload with dominant-palette extraction (max 12 colors).
- Vision lab: palette contact sheet plus full-frame simulation through 8 CVD types (Machado 2009 matrices, verified against the colour-science dataset, applied in linear sRGB).
- Contrast: pairwise WCAG matrix with 3:1 / 4.5:1 / 7:1 target selector.
- Confusion report: OKLab-based detection of pairs that collapse under specific deficiencies, with severity tiers.
- Fix studio: hue-preserving OKLCH lightness repairs, per color and apply-all, with honest handling of mathematically impossible targets.
- Exports: canvas-rendered PNG report, print-to-PDF stylesheet, shareable URL hash.
- Engineering: zero runtime deps beyond React; 11-test node --test suite for the color engine; GitHub Pages workflow and netlify.toml; production build 56 kB gzipped.

## 2026-12-10

- Fix studio: "Apply all" checks each fix with the others already in, against the user's own palette, so it applies every fix that leaves no pair worse than in that palette (both fixes of the guide's palette). It says when a pair of fixed colors stays alike, as it already was, and, when a fix cannot go in, says so on the button ("Apply 2 of 3 fixes") and names the fix and the collision. It used to promise every fix, apply fewer and say nothing.
- Screenshot extraction leaves out in-between shades made along shape edges (no area of their own, a color between two others, and pixels on an edge between those two), which raised false confusion pairs. Thin bars, dividers and outlines in a mid tone are kept when they touch only one of the two colors they lie between, or separate them and sample to at least two pixels; a band that samples to a single pixel at 144 px cannot be told from an edge blend and is left out.
- The inline favicon is percent-encoded (HTML validation).
