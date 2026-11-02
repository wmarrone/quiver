# Census ZIP3 population

Product: 2020 Census Demographic and Housing Characteristics File (DHC), Table P1, Total Population. The count is variable `P1_001N` on table `DECENNIALDHC2020.P1`.

Edition: 2020 Census DHC Table P1 (DECENNIALDHC2020.P1). The national DHC package on www2.census.gov (`us2020.dhc.zip`) was published 2023-05-16. This extract was read from data.census.gov on the download date below.

Download date: 2026-10-28.

Source: `https://data.census.gov/api/access/data/table?id=DECENNIALDHC2020.P1&g=0400000US{fips}$8600000` for each of the 50 states, the District of Columbia (11), and Puerto Rico (72). Each row is a summary-level 860 ZCTA. The ZCTA is the five characters of `GEO_ID` after `860Z200US`. Population is `P1_001N`. The same ZCTA did not appear with two different populations. No population was imputed. The extract has 33,774 ZCTAs.

`census/dhc-zcta-p1.csv` is that extract: a header `ZCTA,population`, then one zero-padded ZCTA and its integer population per line.

Roll-up: `census/zip3-population.json` sums the population of every ZCTA that shares the same first three characters. Keys are those three characters, including leading zeros. A ZIP3 with no ZCTA is absent. Values are integers. `census/buildZip3Table.ts` regenerates the JSON from the CSV and is not used when a sanitize run reads the table.

SHA-256 of `dhc-zcta-p1.csv`: `b2898d5f711da8915089f7785340f9b3a1b7716f7757a88640c5582ee211564a`

SHA-256 of `zip3-population.json`: `3ffbbd7b169f0a380375ec369cb82a297b3cf3ad1a9b8c61bbf827003cabdb18`
