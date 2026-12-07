# Antigravity workspace customizations

This directory wires [Google Antigravity](https://antigravity.google) into Quiver's existing Cursor and Claude Code standards **without forking a second copy of the contract**.

## Single source of truth

- [`AGENTS.md`](../AGENTS.md) is loaded automatically by both Cursor and Antigravity and remains the entry point and pointer layer.
- [`.cursor/rules/*.mdc`](../.cursor/rules/) holds the canonical always-on and path-scoped rules. Each file under [`.agents/rules/`](./rules/) is a thin Antigravity trigger adapter (`trigger: always_on` or `trigger: glob`) pointing back to its canonical `.cursor/rules/*.mdc` file and the architecture pages it names. Update rules in `.cursor/rules/`, not here.
- [`.agents/skills.json`](./skills.json) registers [`.cursor/skills/`](../.cursor/skills/) and [`.claude/skills/`](../.claude/skills/) in place with zero duplication.
- [`.agents/skills/load-card/SKILL.md`](./skills/load-card/SKILL.md) exposes [`.cursor/commands/load-card.md`](../.cursor/commands/load-card.md) as an Antigravity skill.

## Linear MCP in Antigravity

Cursor reads [`.cursor/mcp.json`](../.cursor/mcp.json) (Streamable HTTP URL only, per-user OAuth). In Antigravity, connect Linear by installing the official **Linear** Marketplace plugin (`antigravity-plugins-partners/plugin/linear`) and signing in with your own Linear account — no secrets or tokens are committed to the repo.

## Repo-only boundary

Like `.cursor/` and `AGENTS.md`, `.agents/` is repo-only and must not be added to the `/admin/docs` operator-docs manifest or linked from allowlisted operator docs.
