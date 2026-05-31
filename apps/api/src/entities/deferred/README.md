# Deferred CDR entities (phase 2)

All phase-2 CDR entities are **activated**. This folder is reserved for future deferred slices only.

Previously quarantined here: `cdr_invoice`, `cdr_line_item` — moved to [`../`](../) in phase **2c** (migration [`1745645100014-CdrInvoiceAndLineItem.ts`](../migrations/1745645100014-CdrInvoiceAndLineItem.ts)).

When activating new deferred tables in a future slice: add entity stubs here, DDL under `migrations/deferred/`, then promote via a numbered migration and register in `data-source.ts`.
