---
name: Audiogram chart modal
overview: Add a reusable @quiver/core-ui audiogram control (chart + dialog), then wire a "View audiogram" action on AUDG measure rows in Clinical Data Review using existing measure.data PHI—no API changes.
todos:
  - id: core-ui-audg-data
    content: Add packages/core-ui audiogram module (audg-data.ts zod parse, chart series helpers) + vitest
    status: completed
  - id: core-ui-chart-dialog
    content: Build AudiogramChart + AudiogramDialog in core-ui; export via package.json
    status: completed
  - id: web-wire
    content: Thin AudiogramTrigger in apps/web + wire MeasuresCard Source column for eligible AUDG rows
    status: completed
isProject: false
---

# Audiogram chart modal in Clinical Data Review

## Context

- Measures table: [`apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx`](apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx) — already summarizes `AUDG` rows as “N threshold points” from `data.ears[].tonePoints`.
- Payload shape is **AUDG v1** (matches your sample and API projection):

```27:51:apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts
export const audgEarV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  // ...
  tonePoints: z.array(
    z.object({
      frequencyHz: z.number(),
      levelDb: z.number(),
      status: z.string(),
      masked: z.boolean(),
    }),
  ),
})

export const audgDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  audiometer: z.object({ makeModel?, serialNumber?, lastCalibration? }).optional(),
  ears: z.array(audgEarV1Schema),
})
```

- `measure.data` is already returned when `rawPayloadAccess === 'granted'` ([`cdrPatientController.ts`](apps/api/src/controllers/cdrPatientController.ts) ~351). **No backend work.**
- Chart primitives already live in core-ui: Recharts + [`ChartContainer`](packages/core-ui/src/components/ui/chart.tsx).
- Follow the [`json-code-block`](packages/core-ui/src/components/json-code-block.tsx) pattern: self-contained component module, dedicated `package.json` export, consumed by apps via `@quiver/core-ui/components/audiogram`.

```mermaid
flowchart LR
  MeasuresCard --> AudiogramTrigger
  AudiogramTrigger --> AudiogramDialog
  AudiogramDialog --> parseAudgData
  parseAudgData --> AudiogramChart
  subgraph coreUi ["@quiver/core-ui"]
    parseAudgData
    AudiogramChart
    AudiogramDialog
  end
  measureData["measure.data AUDG v1"] --> parseAudgData
```

## Architecture: core-ui control + thin web wiring

### `@quiver/core-ui` module (`packages/core-ui/src/components/audiogram/`)

| Export | Role |
|--------|------|
| `audg-data.ts` | Zod schema mirroring API `audgDataV1Schema`; `parseAudgData`, `hasPlottableAudiogram`, `earDisplayLabel`, `toChartSeries` |
| `audiogram-chart.tsx` | Presentational clinical chart (`AudiogramChart`) |
| `audiogram-dialog.tsx` | Dialog shell (`AudiogramDialog`) — title, description, chart, audiometer metadata, Close footer |
| `index.ts` | Re-exports public API + prop types |

**`package.json` export** (alongside existing `./components/*`):

```json
"./components/audiogram": "./src/components/audiogram/index.ts"
```

**Dependencies:** add `zod` to [`packages/core-ui/package.json`](packages/core-ui/package.json) (types package already uses it; keeps parse logic colocated with the control).

**Tests:** add `vitest` + `test` script to core-ui; [`audg-data.test.ts`](packages/core-ui/src/components/audiogram/audg-data.test.ts) with inline synthetic fixture (structure from user sample, fake serial — no `_sandbox/`).

### `apps/web` (clinical review only)

| File | Role |
|------|------|
| [`AudiogramTrigger.tsx`](apps/web/src/components/clinicalReview/PatientDetail/AudiogramTrigger.tsx) | Thin wrapper: button + `useState(open)`; passes `measure.data` + labels into `AudiogramDialog` from core-ui |
| [`MeasuresCard.tsx`](apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx) | Render trigger when AUDG + PHI + plottable |

Clinical-review-specific copy (measure slug, observed date) stays in the web trigger props; the chart/dialog UI is reusable.

### Optional later: ztheme demo

Add a small example on [`apps/ztheme`](apps/ztheme) Charts or Components page using the same fixture — not required for v1.

## UI behavior (unchanged)

| Condition | Behavior |
|-----------|----------|
| `typeCode !== 'AUDG'` | No button |
| `rawPayloadAccess === 'denied'` | No button |
| AUDG but zero plottable `tonePoints` | No button |
| AUDG with points + PHI | **View audiogram** outline button |

**Placement:** Source column next to **View JSON** (flex row, gap-2).

## `AudiogramChart` (core-ui)

**Clinical layout:**

- **X-axis:** frequency Hz, **log scale**; ticks at standard audiometric frequencies present in data.
- **Y-axis:** dB HL, **inverted** (`domain={[120, -10]}`).
- **Series:** one line per ear; points sorted by `frequencyHz`.
- **Symbols/colors:** left = blue circles; right = red triangles; `unknown` = neutral + **Ear 1** / **Ear 2** by index.
- **Legend** + tooltip (`frequencyHz`, `levelDb`, `status`, `masked`).

Implementation: Recharts `LineChart` in `ChartContainer`; custom `dot` per series.

**Out of scope v1:** `NoResponse` glyphs; aided/unaided visual distinction.

## `AudiogramDialog` props (core-ui)

```ts
type AudiogramDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: unknown              // parsed inside; empty state if invalid
  title?: string             // default "Audiogram"
  description?: React.ReactNode
  className?: string
}
```

Dialog uses existing [`Dialog`](packages/core-ui/src/components/ui/dialog.tsx) components. Invalid/unplottable data shows a short empty message inside the dialog (trigger in web should not open in that case, but dialog stays defensive).

## Files to add / change

| Location | Action |
|----------|--------|
| `packages/core-ui/src/components/audiogram/*` | **Add** module (data, chart, dialog, index, tests) |
| `packages/core-ui/package.json` | **Edit** — `zod` dep, `./components/audiogram` export, `vitest` test script |
| `apps/web/.../AudiogramTrigger.tsx` | **Add** — thin trigger |
| `apps/web/.../MeasuresCard.tsx` | **Edit** — wire trigger for eligible AUDG rows |

## Manual test plan

1. Clinical Data Review → patient with `AUDG` + PHI.
2. **View audiogram** only on rows with threshold points.
3. Modal: log freq, inverted dB, left/right or Ear 1/2 legend.
4. PHI denied: no button.
5. **View JSON** still works on same row.
