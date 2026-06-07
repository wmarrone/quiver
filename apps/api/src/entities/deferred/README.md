# Deferred CDR entities

All phase-2 CDR fact tables are **activated** and live under `apps/api/src/entities/`.

This folder is reserved for future deferred slices only. When activating new tables: add entity stubs here, DDL under `migrations/deferred/`, then promote via a numbered migration and register in `data-source.ts`.
