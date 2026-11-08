# KPI history — operations

The KPI history page lists each metric by month for a scope you can already open on the financial dashboards.

## Scopes

The scope list is Organization, then practice group, practice, operating unit, and location. An operating unit appears only when that practice has an active unit. Unattributed appears for a caller who is not limited to specific units. A closed location stays in the list so its earlier months remain readable.

“Total of N practices you can access” is the number of practices inside the total you are viewing. It does not say how many practices exist outside your access.

## Blank cells

An em dash means one of three things.

- Practices in this total are on different calculation versions. The cell fills in after the next nightly update.
- The metric is a live queue, and the month is already complete.
- Nothing was stored for that month.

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
