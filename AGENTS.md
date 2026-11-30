# TrackItBetter — Agent Guide & Documentation Index

Start here when working on this repository. All coding conventions, release rules, verification workflows, and architectural constraints are documented in the files below.

## Documentation Index

| Document | Purpose |
| --- | --- |
| [`docs/FEATURES.md`](./docs/FEATURES.md) | **Canonical feature reference** — all current features, screens, behavioral invariants, and primary source files. Keep it up to date whenever behavior changes. |
| [`CLAUDE.md`](./CLAUDE.md) | **Engineering & operational rules** — release flow, CI checks, Android/web verification, React Compiler & lint rules, UI audit, and codebase conventions. |
| [`docs/LANGUAGE.md`](./docs/LANGUAGE.md) | **Ubiquitous language** — exact EN/IT terminology (`prescribed workout` vs `workout`, `apparatus`, `assistance`, `net load`, etc.) and domain rules. |
| [`PRODUCT.md`](./PRODUCT.md) | **Product brief** — target users, platform, offline-first positioning, and product principles. |
| [`DESIGN.md`](./DESIGN.md) | **Visual design system** — "Chalk, steel, birch" palette, typography, spacing, and layout standards. |
| [`docs/IMPORT_JSON.md`](./docs/IMPORT_JSON.md) | **JSON import format** — schema and examples for importing exercises, programs, mobility routines, and progression chains. |
| [`AUDIT.md`](./AUDIT.md) | **Open improvements & audit log**. |

## Quick Rules

- **Checks before finishing**: `npm run typecheck`, `npx -y node@22 node_modules/.bin/eslint ...`, and `npx -y node@22 node_modules/.bin/jest --ci` (shell Node is 20; `node:sqlite` and ESLint need Node 22).
- **Never bump version or release** unless the user explicitly asks.
- **Update [`docs/FEATURES.md`](./docs/FEATURES.md)** whenever you add, change, or remove user-facing behavior.
- See [`CLAUDE.md`](./CLAUDE.md) for full details.
