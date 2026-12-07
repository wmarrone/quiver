# Antigravity workspace customizations

This directory wires [Google Antigravity](https://antigravity.google) into Quiver's existing Cursor and Claude Code standards **without forking a second copy of the contract**.

## Single source of truth

- [`AGENTS.md`](../AGENTS.md) is loaded automatically by both Cursor and Antigravity and remains the entry point and pointer layer.
- [`.cursor/rules/*.mdc`](../.cursor/rules/) holds all eight canonical always-on and path-scoped rules. Each file under [`.agents/rules/`](./rules/) carries only its Antigravity frontmatter (`trigger: always_on` or `trigger: glob`) plus an `@[label](path)` include that inlines the canonical `.cursor/rules/*.mdc` body verbatim (YAML frontmatter stripped automatically). Update rules in `.cursor/rules/`, not here.
- Glob-triggered adapters intentionally prefix directory paths with `**/` because Antigravity evaluates `globs` against full resolved file paths rather than repo-root-relative paths.
- [`.agents/skills.json`](./skills.json) registers [`.cursor/skills/`](../.cursor/skills/) and [`.claude/skills/`](../.claude/skills/) in place with zero duplication.
- [`.agents/skills/load-card/SKILL.md`](./skills/load-card/SKILL.md) exposes [`.cursor/commands/load-card.md`](../.cursor/commands/load-card.md) as an Antigravity skill.

## Linear MCP in Antigravity

Cursor reads [`.cursor/mcp.json`](../.cursor/mcp.json) (Streamable HTTP URL only, per-user OAuth). In Antigravity, connect Linear by installing the official **Linear** partner plugin (`linear@antigravity-plugins-partners`, Marketplace catalog ID `antigravity-plugins-partners/plugin/linear`) and signing in with your own Linear account — no secrets or tokens are committed to the repo.

Use only the plugin's Linear MCP server; [`quiver-delivery.mdc`](../.cursor/rules/quiver-delivery.mdc) overrides any rule or skill bundled by the plugin (and you may optionally choose read-only consent for `/load-card` use). Any new MCP server, command entry, header, or workspace plugin requires security review before it is committed.

## Repo-only boundary

Like `.cursor/` and `AGENTS.md`, `.agents/` is repo-only and must not be added to the `/admin/docs` operator-docs manifest or linked from allowlisted operator docs.
