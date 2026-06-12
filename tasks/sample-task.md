# Add a rolling average helper

## Summary

Implement a small utility that computes a **rolling average** over a sliding window of numeric samples. This will be used in dashboard sparklines to smooth noisy metric data before rendering.

## Background

Raw event counts can spike between polling intervals. A rolling average reduces visual jitter while still reflecting recent trends. The helper should be pure, deterministic, and easy to unit test.

## Requirements

1. Add `rollingAverage(values: number[], windowSize: number): number[]` to `packages/utils/src/stats.ts`.
2. Return an array with the same length as `values`.
3. For index `i`, average the slice `values[max(0, i - windowSize + 1) .. i]` (inclusive).
4. Throw if `windowSize < 1` or if `values` contains non-finite numbers.
5. Export the function from the package index.

## Formula

For each index `i` (0-based), the rolling average is:

$$
\bar{x}_i = \frac{1}{w_i} \sum_{j=\max(0,\, i - k + 1)}^{i} x_j
$$

where:

- $x_j$ is the sample at index $j$
- $k$ is the window size
- $w_i = i - \max(0,\, i - k + 1) + 1$ is the number of samples in the window at $i$

**Example:** `rollingAverage([1, 2, 3, 4], 2)` → `[1, 1.5, 2.5, 3.5]`

## Flow

```mermaid
flowchart TD
    A["Input: values, windowSize"] --> B{"windowSize >= 1?"}
    B -->|no| C["Throw RangeError"]
    B -->|yes| D{"All values finite?"}
    D -->|no| E["Throw TypeError"]
    D -->|yes| F["For each index i"]
    F --> G["Compute start = max(0, i - k + 1)"]
    G --> H["Sum slice values from start to i"]
    H --> I["Append sum / count"]
    I --> J{"More indices?"}
    J -->|yes| F
    J -->|no| K["Return result array"]
```

## Acceptance criteria

- [ ] `rollingAverage([10, 20, 30], 3)` returns `[10, 15, 20]`
- [ ] Window larger than the array uses all available samples (e.g. window 5 on length-3 input)
- [ ] Empty input returns `[]`
- [ ] Invalid window size throws `RangeError`
- [ ] `NaN` / `Infinity` in input throws `TypeError`
- [ ] Unit tests added in `packages/utils/src/__tests__/stats.test.ts`

## Out of scope

- Weighted or exponential moving averages
- Streaming / incremental updates
- UI changes

## Notes

Keep the implementation O(n × k) for now; optimize later only if profiling shows it matters.
