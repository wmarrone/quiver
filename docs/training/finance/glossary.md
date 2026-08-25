# Finance glossary

Words for imports, invoices, and dashboards. Clinic managers talk about locations and grants. You talk about captures and reconciliation.

**Capture / provenance.** Every import or harvest is recorded: what file or API run created a row, and that the run can be repeated. Overlapping date ranges dedupe. You re-run an import. You do not “edit the EHR from Quiver.”

**Fee mapping.** How a CPT or procedure code maps to a fee Quiver can show and roll up. This is configuration, not a posted journal entry.

**Invoice.** A billed document in the clinical/billing store, usually from Suno. It has line items and can have payments. Org-wide browse is a review surface.

**Line item.** One billed row on an invoice (procedure, device, tax, cost, paid). Line Items CSV from Suno Sales is a common backfill path.

**Payment.** Money applied to billing, including refunds and credits. Payment CSV imports can auto-link to line items by product type and description.

**Practice vs portfolio dashboard.** Practice dashboard is one clinic org. Portfolio dashboard rolls up a network. Neither is Sage. They are performance views fed by billing actuals and reporting hours.

**Reconciliation.** Matching Quiver billing rows back to the source extract or harvest. Provenance is what makes a re-run safe. The general ledger remains Sage (or the clinic’s GL).

**Reporting hours.** Hours you configure per clinic so dashboards can show performance against time. This is not the EHR schedule and not payroll.

**Sage.** The accounting system. Quiver’s direction is export-first. Do not assume a shipped Sage import.

**Suno Line Items / Payments.** Report extracts from the EHR. They create or update invoices, line items, and payments in Quiver. They are not a replacement for month-end in the GL.
