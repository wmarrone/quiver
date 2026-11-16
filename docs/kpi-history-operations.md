# KPI history — operations

The KPI history page lists each metric by month for a scope you can already open on the financial dashboards.

## Scopes

The scope control is a tree: the organization, then networks, practices, operating units, and locations. You can select more than one item. Each KPI that matches the indicator class and domain is a heading with its own table. The first row of that table is the pooled total. A network includes every practice under it, including practices under a nested network. Selecting a practice already covers its locations, so those locations are not added again. One selected item also lists every level under it down to the locations. Each row is indented one step under the row it belongs to, and the first row, in bold, is the rollup. Use the arrow beside a row to show or hide the rows under it. The choice applies to every KPI on the page. Practices start collapsed, so their operating units and locations stay hidden until you open the practice. If you select a single practice, its locations show. Several selected items each get a row under the total, followed by everything under that item.

A node id that is not in the tree grammar is rejected before Quiver checks whether the organization can open a portfolio. The response is 400 with the title Invalid scope. A well-formed id for a node the caller cannot see is the same not-found response as every other history miss.

The history request also accepts `kpiId` as one id or a comma-separated list, plus `domain` and `kpiClass`. `pageSize` and `cursor` page a browser call. An assistant does not send `pageSize`. A later page is refused when the caller, the organization, or the resolved breakdown list no longer matches the first page. Start again without the cursor.

An operating unit appears only when that practice has one, and only when the unit still has an open location. Unattributed appears for a caller who is not limited to specific units. A closed location stays in the tree, marked inactive, so its earlier months remain readable. A caller limited to specific units sees only Your locations.

“Total of N practices you can access” is the number of practices inside the total you are viewing. It does not say how many practices exist outside your access.

## What is not listed

Revenue is one card, in cents. There is no separate whole-dollar revenue card.

## Blank cells

An em dash means one of four things.

- Practices in this total are on different calculation versions. The cell fills in after the next nightly update.
- The metric is a live queue, and the month is already complete.
- Nothing was stored for that month.
- Concession types changed and the month is waiting to be recomputed.

## Release check

After a production deploy that changes the calculation version or the definition version, count the rows that differ from the versions the server writes now. Those constants are calculation version 1 and definition version 2. A row counts when either version differs, including a stored version that is newer than the server.

```sql
SELECT org_id, COUNT(*) AS rows_off_current
FROM rpt_org_location_monthly_kpi_snapshot
WHERE computation_version <> 1
   OR definition_version <> 2
GROUP BY org_id;
```

`rows_off_current` should fall to zero for each organization after the nightly job has walked the organizations that have history. An organization with no row in this result is already on the current versions. The job does not delete rows.
