# Weekly valuation trend query

Nothing in CI installs or runs DuckDB. Point a local DuckDB session at the `chore/valuation-history` checkout and run:

```sql
SELECT commit_date, metric, scope, value
FROM read_csv('valuation-trend.csv', header = true)
WHERE metric = 'sloc_prod' AND scope = 'all';
```
