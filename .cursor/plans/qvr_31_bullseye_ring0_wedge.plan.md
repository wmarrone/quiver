---
name: QVR-31 Bullseye ring-0 wedge
overview: "Highlight the selected Bullseye band wedge in the center zone for every ring-0 score, including a total error of exactly 0. computeBullseye keeps the band and its side. The chart paints that cell through one helper. ringForError and equal-radius geometry stay as they are."
todos:
  - id: engine-highlight
    content: "Keep the winning band and the over side on an equal-sides tie, including a total of exactly 0. Leave ringForError unchanged."
    status: completed
  - id: chart-wedge
    content: "Draw the ring-0 wedge through isHighlightCell and an Object.hasOwn sector lookup. Keep equal radii."
    status: completed
  - id: engine-tests
    content: "Cover total 4, total 0, and each catalog breakpoint edge in bullseyeEngine.test.ts."
    status: completed
  - id: chart-tests
    content: "Cover a ring-0 wedge, a null highlight, and ring 1 and above."
    status: completed
  - id: coverage
    content: "Add a 90% per-file coverage floor for bullseye-chart.tsx in the core-ui Vitest config."
    status: completed
  - id: docs
    content: "Update the engineering and clinical specs, remove the known-gap row, and run pnpm updocs."
    status: completed
isProject: false
---

# QVR-31 — Bullseye ring-0 wedge highlight

**Status:** Mark approved this plan on 2026-10-14 at 11:44 AM CT, tip `aebe9f79`. Implemented on `fix/qvr-31-bullseye-ring0-wedge`. Mark deletes this file before merging.

**Work item:** QVR-31 (legacy FIX-58).

**Anchor:** `master` at `1d4adffabfd68a80f43d4afc0984330373828d63`. The chart gate is still line 96 of `packages/core-ui/src/components/bullseye/bullseye-chart.tsx`.

**Product decision (Mark, 2026-10-14):** an exact-zero error highlights the selected band’s wedge in the center. `computeBullseye` keeps that band and its over/under side when the total is exactly 0.

**PHI:** None. The chart is a presentational SVG. Engine fixtures are the existing prototype measurements with synthetic deltas. No patient payload, no audit `details`, no `_sandbox/` or `_localdata/`.

## Review fold

| Source | What changed in this plan |
| --- | --- |
| Mark | Exact zero keeps the selected band and a deterministic side. The engine changes with the chart. |
| Bob 1 | 90% per-file coverage floor for `bullseye-chart.tsx` in the core-ui Vitest config. |
| Bob 2 | Ring 0 and the outer rings share `isHighlightCell` and one sector helper. |
| Bob 3 | Engine tests for a total of 4, a total of 0, the first breakpoint versus just above it, and each catalog breakpoint edge. |
| Bob 4 | `computeBullseye` is the only place that decides exact-zero behavior. |
| BH-31P-1 | Sector lookup uses `Object.hasOwn`. |
| BH-31P-2 | 4 dB is an interior example. The catalog first breakpoint is 5 dB. |
| Bob, implementation | The center wedge is asserted to paint after the center disk. A positive tie (`over == under > 0`) selects over. Delta −4 at 1000 Hz is mid / under / ring 0. |
| BH-31P-3 | The clinical and engineering docs say the perfect-fit low / over highlight is only the tie-break default. |
| BH-31P-4 | `@vitest/coverage-v8` is committed with `pnpm-lock.yaml`. |

Bob’s card items 5 and 6 were not on PR 21, in this repo, in Slack, or in mail. They are not folded.

## Root cause

Two layers hide a center-zone band.

`ringForError` (`apps/api/src/services/bullseye/bullseyeEngine.ts`, lines 54–60) is unchanged and already returns `0` when `totalError <= 0` and when `totalError` is at or under the first breakpoint. On the catalog fallback that first breakpoint is **5 dB** (`breakpoints = [5, 10, 15]`). A total of **4 dB** is inside that bucket (`4 <= 5`), so it is also ring 0. 4 dB is not the breakpoint.

For a positive total in that bucket the engine already keeps `highlight.bandId` and `highlight.sign`. `BullseyeChartsPanel` forwards them (`apps/web/src/components/bullseye/BullseyeChartsPanel.tsx`, lines 32–39). The chart then drops the highlight:

```96:96:packages/core-ui/src/components/bullseye/bullseye-chart.tsx
  const activeHighlight = highlight != null && highlight.ring > 0 ? highlight : null
```

Ring 0 is also a single center `circle` (lines 122–136). The forest fill on that circle checks `activeHighlight?.ring === 0`, which the gate makes unreachable. Outer rings call `isHighlightCell`. A 4 dB score therefore paints the same plain disk as a highlight of `null`.

At a total of exactly 0 the engine clears the band before the chart runs (lines 139–160): `highlightSign` and `bandId` become `null` when `totalError === 0`. The per-band tie also leaves `selectedError` null when `over === under === 0`, because the tie prefers `over` only when `over > 0` (line 119). Mark’s decision removes that clear.

`describeWedge` already builds a center-sector path when `innerR === 0` (lines 71–72). Ring 0 never calls it.

## Exact-zero rule

`computeBullseye` is the only place that decides this. The chart, the panel, and `previewToDisplayResult` do not inspect `totalError`.

### Side when the total is exactly 0

Replace the per-band tie so equal sides select `over`, including both sides at 0:

```text
selectedError = over  if band.over > band.under
                under if band.under > band.over
                over  if band.over == band.under
```

In the loop, the last clause replaces `else if (accum.over > 0) selectedError = 'over'`. Every visited band then has a side.

This matches the rule already in the engineering spec for a positive tie (`over` when the sides are equal and `over > 0`). Exact zero is the same comparison: neither side is larger. The `over > 0` guard existed so a zero total could be discarded. `over` is the upper sector, it does not depend on visit order, and the highlight type stays `'over' | 'under'`. A positive tie (`over === under > 0`) still selects `over`.

The rule runs for every band, so `bands[id].selectedError` and `highlight.sign` stay the same value. On a perfect fit every band’s `selectedError` is `over`. The highlighted band is still chosen by the existing total tie-break.

### Which band

Unchanged: bands are visited low → mid → high, and the winner updates only when `total > bestTotal` (strict). `bestTotal` starts at `-1`. An all-zero score selects **low**, because low’s 0 is greater than `-1` and mid and high are not greater than 0. The side on that band is **over**.

Then stop clearing the highlight:

```text
highlightBandId = winner of the total tie-break
                  null only when the band loop never selects
highlightSign   = that band's selectedError, including when totalError == 0
                  null only when highlightBandId is null
ring            = 0 when highlightBandId is null
                  else ringForError(totalError, breakpoints)
bandId          = highlightBandId
```

Delete the `totalError === 0` branches that set `highlightSign` to null, skip `ringForError`, and set `bandId` to null (lines 139–141 and 160). `ringForError(0, breakpoints)` already returns 0. The function body stays as it is.

With the three catalog bands, a scored `computeBullseye` always selects a band. `bandId` and `sign` stay null only when the loop never selects. That is an empty band list, which this change does not introduce.

### No band selected

That state stays unhighlighted.

- A scored perfect fit is a selected band (`low` / `over` / ring 0). It is not this state.
- `previewToDisplayResult` (`apps/web/src/components/bullseye/bullseyeDisplayUtils.ts`) still returns `bandId: null`, `sign: null` for a preview that has not been scored. Leave that helper alone.
- The panel already passes `highlight={null}` when `bandId` or `sign` is null. The chart draws the center disk and no forest wedge.
- A direct `BullseyeChart` call with `highlight={null}` does the same.
- If `Object.hasOwn` fails for the highlight’s `bandId`, that cell is skipped and the center stays the unselected disk.

## Chart change

File: `packages/core-ui/src/components/bullseye/bullseye-chart.tsx`.

1. `const activeHighlight = highlight`. A ring of 0 stays active. `isHighlightCell` already accepts `null`.

2. One sector lookup, BH-31P-1:

```tsx
function bandSector(bandId: string) {
  if (!Object.hasOwn(BAND_SECTORS, bandId)) return null
  return BAND_SECTORS[bandId as BullseyeBandId]
}

function sectorHalves(bandId: BullseyeBandId) {
  const sector = bandSector(bandId)
  if (sector == null) return []
  return [
    { angles: sector.top, sign: 'over' as const },
    { angles: sector.bottom, sign: 'under' as const },
  ]
}
```

Use `Object.hasOwn`. Do not use `in`, and do not index `BAND_SECTORS` before the check. A missing key returns no halves.

3. Ring 0 and every outer ring use `sectorHalves` and `isHighlightCell`. Ring 0 does not choose `top` versus `bottom` on its own.

The center branch always draws the unselected disk: `fill={ringFillColor(0, rings)}` (`var(--card)`), `stroke="var(--night-steel)"`, `strokeWidth={2}`, `r={outerR}`. Remove the whole-disk `isActive` forest fill. For each half, when `isHighlightCell(activeHighlight, bandId, sign, 0)` is true, draw one path with `describeWedge(cx, cy, 0, outerR, angles[0], angles[1])`, `fill={highlightFillColor(0, rings)}` (`var(--forest)`), `stroke="var(--forest-deep)"`, `strokeWidth={2.5}`.

Outer rings keep a path for every half. Fill and stroke still come from `isHighlightCell(activeHighlight, bandId, sign, ring)` and the same `sectorHalves` list. Pull the current inline halves array onto that helper so there is one list.

Do not edit `describeWedge`, `BAND_SECTORS`, `radiusStep`, `innerR`, `outerR`, `ringFillColor`, or `highlightFillColor`. Do not slice the unselected center into six wedges. The equal-radius step stays `maxR / (rings + 1)` with `maxR = width / 2 - 40` and `width = 400`.

## Callers and consumers

| Piece | What this change does |
| --- | --- |
| `computeBullseye` | Decides exact zero. Keeps the winning band and the tie side. Calls `ringForError` for a zero total. |
| `ringForError` | Unchanged. Returns 0 when `totalError <= 0`. |
| `bullseyeEngine.test.ts` | The test `returns center ring when all errors are zero` expects `bandId` null. Update it, and add the cases in Tests. |
| `BullseyeChartsPanel` | No code change. It forwards a highlight when `bandId` and `sign` are set, which a scored zero now is. |
| `BullseyeChart` | Paints the cell it is given, including ring 0. It does not read `totalError`. |
| `BullseyeCalculationsTable` | No code change. A perfect fit highlights the low row (`highlight.bandId === bandId`) and the Selected error column shows `over` for each tied band, because `selectedError` is set. Today those cells are an em dash. |
| `BullseyeView`, `BullseyeSimulatorView` | No code change. Both render the panel and the table. |
| `previewToDisplayResult` | No change. An unscored preview stays `bandId: null`, `sign: null`, and the chart stays unhighlighted. |
| `@quiver/types` `highlight` | No change. `bandId` and `sign` stay nullable for the preview payload and the empty-loop branch. |
| `bullseyeController.test.ts` | No assertion that a zero score has a null band. No change. |
| Routes, guards, `packages/api-client` | No change. Compute and simulate return the same `highlight` object; a perfect fit’s JSON gains `bandId: 'low'` and `sign: 'over'`. |
| `docs/bullseye-engineering.md` | Spec text below. |
| `docs/bullseye-clinical.md` | Lines 113–115 say a zero total clears the highlight and wedges light only when `ring > 0`. Update both sentences. |
| Operator-docs copies | `pnpm updocs`. Both slugs are in `apps/api/src/operatorDocs/manifest.ts`. |

## Behavior this locks in

Catalog fallback breakpoints are `[5, 10, 15]`. The first breakpoint is 5 dB. A total of 4 dB sits inside the first bucket.

| Score | Highlight `computeBullseye` returns | What the chart draws |
| --- | --- | --- |
| Total 0, all bands tied | `low`, `over`, ring 0 | Low over wedge in the center zone |
| Total 4 dB on mid, over | `mid`, `over`, ring 0 | Mid over wedge in the center zone |
| Total 5 dB (equal to the first breakpoint) | winning band and its side, ring 0 | That wedge in the center zone |
| Total just above 5 dB | same band and side, ring 1 | The ring-1 wedge; center disk stays `var(--card)` |
| Ring 2 and above | unchanged | The matching outer wedge |
| `bandId` or `sign` null (unscored preview) | the panel passes `highlight={null}` | Center disk, no forest wedge |

`ringForError` is not modified. Ring count and breakpoint configuration stay on FEAT-24 Inc-002.

## Tests

### Engine

File: `apps/api/src/services/bullseye/__tests__/bullseyeEngine.test.ts`.

Build totals with the prototype measurements: set every `actualRem` entry equal to its `targetRem` entry, then apply one delta. `configOverrides.weights` is `0` for every frequency except `1000: 1` (mid band, 1000–2000 Hz). Normalized weight is 1, so the highlighted total equals the absolute delta on that one ear. `over` means `actual = target + delta`. `under` means `actual = target - delta`. Rings stay 3 and breakpoints stay `[5, 10, 15]` unless a case says otherwise.

- **Total 4.** Delta `+4` at 1000 Hz. `bandId` is `mid`, `sign` is `over`, `ring` is 0, `totalError` is 4, `bands.mid.selectedError` is `over`.
- **Total exactly 0.** No delta. `bandId` is `low`, `sign` is `over`, `ring` is 0, `totalError` is 0, `bands.low.selectedError` is `over`. Replace the current assertion that `bandId` is null.
- **First breakpoint and just above it.** Delta `5` → ring 0. Delta `5 + 1e-6` → ring 1. Same band and sign on both.
- **Each catalog breakpoint edge.** Same fixture:

  | `totalError` | `ring` |
  | --- | --- |
  | 5 | 0 |
  | 5 + 1e-6 | 1 |
  | 10 | 1 |
  | 10 + 1e-6 | 2 |
  | 15 | 2 |
  | 15 + 1e-6 | 3 |

  5 dB is the edge of bucket 0. 4 dB is the interior case above, not this edge.

Leave the prototype fixture assertions (high / under, total about 20.26881, ring 3) and the existing custom-breakpoint rows in place.

Run `pnpm --filter @quiver/api exec vitest run src/services/bullseye/__tests__/bullseyeEngine.test.ts`.

### Chart

New file: `packages/core-ui/src/components/bullseye/__tests__/bullseye-chart.test.tsx`.

`@quiver/core-ui` runs Vitest in jsdom with Testing Library. Render `BullseyeChart` directly. No Viewer session and no network.

Shared fixture: `rings={3}`, `breakpoints={[5, 10, 15]}`. `radiusStep` is 40, center is `(200, 200)`, center radius is 40. `highlightFillColor(0, …)` is the only `fill="var(--forest)"`. A highlighted ring 1 uses `color-mix(in oklch, var(--forest-tint) 18%, var(--forest))`. Ring 3 uses `80%`.

- **Ring 0, error above 0.** `highlight={{ bandId: 'mid', sign: 'over', ring: 0 }}`, the panel payload for the 4 dB case. Exactly one `fill="var(--forest)"` element, and it is a `path`. Its `d` starts at `M 200 200` and its arc is `A 40 40`. The center `circle` stays `fill="var(--card)"`, `stroke="var(--night-steel)"`, `r="40"`. A second render with `{ bandId: 'high', sign: 'under', ring: 0 }` produces a different `d` (mid over is 240°–300°, high under is 0°–60°, including the 0.5° gap inside `describeWedge`). This fails on current master.
- **Exact zero, band kept.** `highlight={{ bandId: 'low', sign: 'over', ring: 0 }}`. One forest path in the center zone. Its `d` differs from the mid-over path.
- **No band.** `highlight={null}`. No `fill="var(--forest)"`. Center `circle` is `r="40"` and `fill="var(--card)"`. Path count is 18. No path `d` starts at `M 200 200`.
- **Unknown band.** `highlight={{ bandId: 'not-a-band' as BullseyeBandId, sign: 'over', ring: 0 }}`. `Object.hasOwn` fails. No forest path. Center disk stays `var(--card)`.
- **Ring 1 and above.** `{ bandId: 'low', sign: 'under', ring: 1 }`: one path at the 18% forest mix, no `fill="var(--forest)"`, no path starting at `M 200 200`, center `r="40"` and `fill="var(--card)"`, 18 paths. `{ bandId: 'high', sign: 'over', ring: 3 }`: the 80% mix. Center radius and fill stay the same.
- **Equal radii.** `rings={4}` and four positive breakpoints. Center `r` is `160 / 5` (`32`). A ring-0 wedge uses `A 32 32`.

Per **R10.1**, the ring-0 forest path fails against the current gate, and the engine zero test fails against the current null `bandId`. Per **R10.2**, assert the band, the sign, the ring, and the visible wedge. Per **R10.5**, `highlight={null}`, an unknown band, and a ring-1 highlight must not paint a center wedge.

### Coverage floor

`packages/core-ui/vitest.config.ts` has no coverage block, and `@vitest/coverage-v8` is not installed. Add that devDependency at the same major as `vitest` (`^3`). Set:

```ts
coverage: {
  enabled: true,
  provider: 'v8',
  include: ['src/components/bullseye/bullseye-chart.tsx'],
  thresholds: {
    perFile: true,
    statements: 90,
    branches: 90,
    functions: 90,
    lines: 90,
  },
}
```

`include` is that file, so the 90% floor is per file for the chart and `pnpm --filter @quiver/core-ui test` enforces it. The rest of core-ui stays off this gate. **R10.3** still wants a package threshold to start at the measured baseline and ratchet; this change does not set a package-wide 90.

The chart cases above have to cover the `Object.hasOwn` miss, both signs, ring 0 and an outer highlighted ring, a null highlight, and both `describeWedge` branches (`innerR === 0` and `innerR > 0`).

## Doc edits

Edit the sources, then run `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`.

`docs/bullseye-engineering.md`:

1. Delete only the known-gaps row for `` `ring === 0` with small non-zero error `` (line 465 on the anchor). Leave the other rows and the heading.
2. Highlight pseudocode (lines 263–269). The tie line becomes `over` when `band.over == band.under`, including both sides 0. Delete `highlightSign = null if totalError == 0` and `highlightBandId = null when totalError == 0`. `highlightSign` is the winning band’s `selectedError`. `ring` comes from `ringForError`, including when the total is 0.
3. Examples table (line 288). The `0` row is ring 0 with the selected band kept (all-zero tie → `low` / `over`). The `4` row stays ring 0 and means a total inside the first bucket, whose edge is 5 dB. Leave 7 → ring 1 and 20 → ring 3.
4. UI paragraph (line 295). The panel passes a highlight when `bandId` and `sign` are set. The chart lights that band’s wedge in the matching ring, including ring 0. A scored zero keeps the band. An unscored preview still has a null band and an unselected center.
5. Perfect-fit row (line 345). `highlight.bandId` is `low`, `sign` is `over`, `ring` is 0, `totalError` is 0.
6. Proprietary summary (line 451). The wedge clause includes ring 0. Leave the catalog fallback `5, 10, 15`.
7. Code-map tests line (line 36). Add the chart test and mention the new engine cases, in the same link style as the other entries.

`docs/bullseye-clinical.md`:

8. Line 113. A total of 0 stays on the selected band (all-zero tie → low, side over) in ring 0. A small positive total at or under the first breakpoint (5 dB on the catalog fallback) is also ring 0.
9. Delete the chart UI caveat on line 115. The wedge lights for the selected band in ring 0, including a total of exactly 0. An unscored preview, with no band, stays an unselected center.

Do not add links to `AGENTS.md`, `planning/`, or `.cursor/`. Do not change the `ringForError` pseudocode.

## Out of scope

- The body of `ringForError`.
- Ring count and breakpoint configuration (FEAT-24 Inc-002).
- Proportional ring geometry. Radii stay equal.
- New routes, guards, feature keys, or api-client methods.
- Changing `previewToDisplayResult` so an unscored preview invents a band.

## Done bar after approval

Engine highlight rule, chart wedge, both test files, the core-ui coverage floor, the engineering and clinical doc edits, and `pnpm updocs`. Completeness items that do not apply: a new `@quiver/types` handle, a new route, a new api-client method, new screen states, and a PHI audit line.
