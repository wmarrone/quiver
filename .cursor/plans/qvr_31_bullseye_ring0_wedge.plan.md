---
name: QVR-31 Bullseye ring-0 wedge
overview: "Highlight the selected Bullseye band wedge in the center zone when the score is ring 0. Chart-only change. ringForError, ring count, breakpoints, and equal-radius geometry stay as they are. Plan only until this file is approved."
todos:
  - id: chart-wedge
    content: "Draw the selected band wedge in ring 0 and keep ring 1+ rendering and radii unchanged."
    status: pending
  - id: chart-test
    content: "Add a core-ui component test for ring 0 with a selected band, exact-zero (no band), and ring 1+."
    status: pending
  - id: docs
    content: "Remove the known-gap row, update the engineering spec sentences that describe the old gate, and run pnpm updocs."
    status: pending
isProject: false
---

# QVR-31 — Bullseye ring-0 wedge highlight

**Status:** Awaiting approval. This commit is the plan only. No application code until a follow-up says the plan is approved.

**Work item:** QVR-31 (legacy FIX-58).

**Anchor:** `master` at `1d4adffabfd68a80f43d4afc0984330373828d63`. Rechecked after `git fetch origin master`. The gate is still line 96 of `packages/core-ui/src/components/bullseye/bullseye-chart.tsx` (the same condition the ticket described around `f92fd76`).

**PHI:** None. The chart is a presentational SVG. No patient payload, no audit `details`, no `_sandbox/` or `_localdata/`.

## Root cause

A ring-0 score with a selected band is dropped before any wedge is drawn.

`ringForError` (`apps/api/src/services/bullseye/bullseyeEngine.ts`, lines 54–60) returns `0` when `totalError <= breakpoints[0]` (5 dB on the catalog fallback). For a positive total at or under that breakpoint the engine keeps `highlight.bandId` and `highlight.sign` and sets `highlight.ring` to `0`. `BullseyeChartsPanel` forwards that object (`apps/web/src/components/bullseye/BullseyeChartsPanel.tsx`, lines 32–39).

The chart then throws it away:

```96:96:packages/core-ui/src/components/bullseye/bullseye-chart.tsx
  const activeHighlight = highlight != null && highlight.ring > 0 ? highlight : null
```

Ring 0 is also not a wedge layer. Lines 122–136 always draw one center `circle`. The `isActive` forest fill on that circle compares `activeHighlight?.ring === 0`, which the line 96 gate makes unreachable. Outer rings (the `ring === 0` branch is skipped) draw six band wedges and call `isHighlightCell`. A small non-zero center score therefore paints the same plain disk as no selection.

`describeWedge` already has a center-sector path when `innerR === 0` (lines 71–72). Ring 0 never calls it.

## Exact change

One file: `packages/core-ui/src/components/bullseye/bullseye-chart.tsx`.

1. Treat a provided highlight as active at every ring, including 0. Replace the line 96 gate with `const activeHighlight = highlight`. `BullseyeHighlight` is already `null` or `{ bandId, sign, ring }`. `isHighlightCell` already accepts `null`.

2. Keep the center disk. In the `ring === 0` branch, always draw the circle with the unselected center fill and stroke: `fill={ringFillColor(0, rings)}` (`var(--card)`), `stroke="var(--night-steel)"`, `strokeWidth={2}`, `r={outerR}`. Delete the unreachable whole-disk `isActive` fill. Painting the entire center forest would not identify the band.

3. When `activeHighlight?.ring === 0`, draw one sector on top of that circle. Use the existing `BAND_SECTORS` entry: `top` for `over`, `bottom` for `under`. Call `describeWedge(cx, cy, 0, outerR, start, end)` and style it like the other highlighted cells: `fill={highlightFillColor(0, rings)}` (`var(--forest)`), `stroke="var(--forest-deep)"`, `strokeWidth={2.5}`.

Sketch of the center branch (radii and sector tables stay the ones already in the file):

```tsx
const activeHighlight = highlight

// ring === 0 branch
const sector = activeHighlight?.ring === 0 ? BAND_SECTORS[activeHighlight.bandId] : null
const angles =
  sector == null || activeHighlight == null
    ? null
    : activeHighlight.sign === 'over'
      ? sector.top
      : sector.bottom

return (
  <g key="center" filter="url(#bullseye-shadow)">
    <circle
      cx={cx}
      cy={cy}
      r={outerR}
      fill={fill}
      stroke="var(--night-steel)"
      strokeWidth={2}
    />
    {angles != null ? (
      <path
        d={describeWedge(cx, cy, 0, outerR, angles[0], angles[1])}
        fill={highlightFillColor(0, rings)}
        stroke="var(--forest-deep)"
        strokeWidth={2.5}
      />
    ) : null}
  </g>
)
```

Ring 1 and above stay on the existing `isHighlightCell(activeHighlight, bandId, sign, ring)` path. Those highlights already passed `ring > 0`, so assigning `activeHighlight = highlight` does not change which outer wedge lights up.

Do not edit `describeWedge`, `BAND_SECTORS`, `radiusStep`, `innerR`, `outerR`, `ringFillColor`, or `highlightFillColor`. Do not slice the unselected center into six wedges. The equal-radius step stays `maxR / (rings + 1)` with `maxR = width / 2 - 40` and `width = 400`.

## Behavior this locks in

| Score | What the chart receives | What it draws |
| --- | --- | --- |
| `0 < totalError <= breakpoints[0]` (default 4 dB → ring 0) | `{ bandId, sign, ring: 0 }` from the panel | Center disk plus that band's over or under wedge in forest |
| `totalError === 0` | `highlight={null}` | Unselected center disk, no forest wedge |
| Ring 1 or above | `{ bandId, sign, ring }` with `ring >= 1` | Same outer wedge as today; center disk stays `var(--card)` |

Exact zero is the engine contract, unchanged. `computeBullseye` sets `bandId` and `sign` to `null` when `totalError === 0` (engine lines 139–164). Both `over` and `under` are 0, so `selectedError` is null and there is no sector to paint. The panel already turns that into `highlight={null}`. The chart has no error prop; it highlights a ring-0 wedge only when a band and a sign are present. A perfect fit stays a plain center. A small non-zero ring-0 fit lights the selected wedge, which is the gap in the known-gaps table.

`ringForError` is not modified. Ring count and breakpoint configuration stay on FEAT-24 Inc-002.

## Tests

New file: `packages/core-ui/src/components/bullseye/__tests__/bullseye-chart.test.tsx`.

`@quiver/core-ui` already runs Vitest in jsdom with Testing Library (`packages/core-ui/vitest.config.ts`). Render `BullseyeChart` directly. No Viewer session, no PHI, no network.

Shared fixture: `rings={3}`, `breakpoints={[5, 10, 15]}`. For that chart, `radiusStep` is 40, the center is `cx = 200`, `cy = 200`, and the center radius is 40. `highlightFillColor(0, …)` is the only `fill="var(--forest)"`. Outer highlighted rings use a `color-mix` of `--forest-tint` into `--forest` (ring 1 is `18%`).

**Ring 0 with error above 0.** `highlight={{ bandId: 'mid', sign: 'over', ring: 0 }}` (the panel payload for a positive total in bucket 0).

- Exactly one `fill="var(--forest)"` element, and it is a `path`.
- That path's `d` starts at the center (`M 200 200`) and its arc is `A 40 40` (the center zone, not an outer ring).
- The center `circle` stays `fill="var(--card)"`, `stroke="var(--night-steel)"`, `r="40"`.
- A second render with `{ bandId: 'high', sign: 'under', ring: 0 }` produces a different path `d`. The wedge follows the selected sector (`BAND_SECTORS`: mid over is 240°–300°, high under is 0°–60°), including the existing 0.5° gap inside `describeWedge`.

This test fails on current master: the gate emits no forest path.

**Exact 0.** `highlight={null}`, which is what the panel passes when the engine clears the band.

- No element with `fill="var(--forest)"`.
- Center `circle` is `r="40"` and `fill="var(--card)"`.
- Path count is 18 (3 outer rings × 6 wedges). No path `d` starts at `M 200 200`.

**Ring 1 and above, unchanged.**

- `highlight={{ bandId: 'low', sign: 'under', ring: 1 }}`: exactly one path whose fill is `color-mix(in oklch, var(--forest-tint) 18%, var(--forest))`. No `fill="var(--forest)"`. No path starts at `M 200 200`. Center `circle` is still `r="40"` and `fill="var(--card)"`. Path count stays 18.
- `highlight={{ bandId: 'high', sign: 'over', ring: 3 }}`: the highlighted path uses the ring-3 mix (`var(--forest-tint) 80%`). Center radius and unselected center fill stay the same.

**Equal radii.** One render with `rings={4}` and four positive breakpoints. Center `r` is `160 / 5` (`32`). The ring-0 wedge, when `highlight.ring === 0`, uses `A 32 32`. This locks `maxR / (rings + 1)` without editing the formula.

Per engineering-standards **R10.1**, the ring-0 forest-path assertion has to fail against the current gate. Per **R10.2**, assert the visible wedge (forest path in the center zone, sector changes with band and sign), not the helper's source text. Per **R10.5**, `highlight={null}` and a ring-1 highlight are the cases that must not paint a center wedge.

Run `pnpm --filter @quiver/core-ui test`.

## Doc edits

Source of truth: `docs/bullseye-engineering.md`. `bullseye-engineering` is in `apps/api/src/operatorDocs/manifest.ts`. `pnpm updocs` copies that file onto `apps/api/content/operator-docs/bullseye-engineering.md`. Edit the source, then run `pnpm updocs`. Do not hand-edit the copy.

1. **Known gaps.** Delete only this row (line 465 on the anchor):

   `| `ring === 0` with small non-zero error | Engine assigns bucket 0; chart may not highlight wedges |`

   Leave the other known-gap rows and the section heading.

2. **UI paragraph** (line 295). It currently documents the bug. Replace it with the fixed contract: the panel passes a highlight when `bandId` and `sign` are set; the chart lights that band's wedge in the matching ring, including ring 0; an exact-zero total clears `bandId` and `sign`, so the center disk stays unselected.

3. **Proprietary summary** (line 451). The ring-breakpoints note says "wedge highlight when `ring > 0`". Change that clause so the selected-band wedge includes ring 0. Leave the catalog fallback `5, 10, 15` alone.

4. **Code map tests line** (line 36). Add the new chart test next to the existing Bullseye test links, in the same style as the other entries already on that line.

Do not add links to `AGENTS.md`, `planning/`, or `.cursor/`. Do not change the `ringForError` pseudocode or the total-error examples table (0 → no highlight, 4 → ring 0, 7 → ring 1, 20 → ring 3).

## Out of scope

- `ringForError`, highlight-band tie break, and the exact-zero nulling of `bandId` / `sign`.
- Ring count and breakpoint configuration (FEAT-24 Inc-002).
- Proportional ring geometry. Radii stay equal.
- `BullseyeChartsPanel`, routes, `@quiver/types`, and `packages/api-client`. The panel already forwards a ring-0 highlight. No new public slug. No PHI read, so no `req.audit.log` change.

## Done bar after approval

The chart fix, the component test above, the engineering-doc edit, and `pnpm updocs` are the whole change. Completeness items that do not apply: new `@quiver/types` handle, new route, new api-client method, new screen states, PHI audit.
