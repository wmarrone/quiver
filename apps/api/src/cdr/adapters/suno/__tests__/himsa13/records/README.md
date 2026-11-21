# Synthetic HIMSA 1.3 stand-in test records

The files in this folder (`31` `.xml` and `29` `.bin`, `60` files total) are synthetic, made-up test records under stable ids `HIMSA01`–`HIMSA31`. They contain fake audiogram thresholds created for Quiver unit tests and are not official reference data (no standards tables, norms, calibration tables, or licensed vendor exports).

- `HIMSA05`–`HIMSA31` remain `source: 'synthetic'` in [`../manifest.ts`](../manifest.ts) and read their `.xml` and `.bin` files from this folder.
- `HIMSA01`–`HIMSA04` now point to the licensed HIMSA 1.3 pack under [`../licensed/`](../licensed/). Their original synthetic stand-in files (`HIMSA01.xml`–`HIMSA04.xml`, `1_500_OtometricsMeasure6.4.0.bin`, and `HIMSA03.bin`) stay in this folder unreferenced, with no manifest row.
- No folder mixes synthetic test records and licensed HIMSA reference files.
