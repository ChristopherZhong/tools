# Agent Guide

This repository uses the **agents** harness for shared agent conventions.

## Syncing

To create or update this repository's agent assets, load the `sync-agents`
skill from the upstream harness and follow it.

- Upstream location: `.agents/config.yaml` → `agents.upstream`
- Last synced commit: `.agents/config.yaml` → `agents.commit`

Do not hand-edit `.agents/rules/`, `.agents/references/`, `.agents/skills/`,
`.agents/prompts/`, `.agents/agents/`, or `.agents/scripts/` unless you intend
to diverge from the harness. Local changes are preserved by three-way merge,
but upstream edits to the same lines require a decision.

## Where things live

| Path                  | Contents                                  |
| --------------------- | ----------------------------------------- |
| `.agents/rules/`      | Repository conventions, one file per rule |
| `.agents/skills/`     | Reusable procedures                       |
| `.agents/prompts/`    | Short user-facing invocations             |
| `.agents/agents/`     | Agent definitions                         |
| `.agents/references/` | Durable standards loaded on demand        |
| `.agents/context/`    | Durable notes, created on demand          |
| `.agents/docs/`       | Plans, created on demand                  |
| `.agents/sessions/`   | Active session notes, ignored by git      |
| `.agents/scripts/`    | Helper scripts                            |

## Core rules

Read every file in `.agents/rules/` before acting. Those files are the source
of truth for repository behavior. Do not duplicate them here. Load a file from
`.agents/references/` only when a workflow asks for it.

## Uncertainty

If a request is ambiguous, stop and ask. Ask at most three direct questions.
Do not guess, and do not take initiative on ambiguous work.

## Conflict handling

If a requested change would break existing tests, violate a rule in
`.agents/rules/`, or alter existing behavior without approval, stop and explain
the conflict in two or three sentences, then ask one question.

## Repository specifics

Append repository-specific guidance below this heading: purpose, technologies,
layout, and workflows. Upstream has no counterpart for these sections, so sync
will not modify them.

This document establishes development rules and technical guidelines for AI agents working on this Nx monorepo. Applications live under `apps/*`; reusable libraries belong under `packages/*`.

---

## 🎯 Core Principles

**CLI-First Workflow**: Use the relevant CLI first for repository changes. In this Nx monorepo, use Nx for workspace and project operations, and npm for package and dependency management. Edit files directly only when no suitable CLI supports the requested change.

1. **Strict TypeScript Typing**: All code must be strictly typed (`noImplicitAny`, strict null checks). Do not use `any` unless absolutely necessary (e.g. dynamic JSON parser output) and properly narrowed.
1. **Web Components with Lit**: Build UI elements using [Lit](https://lit.dev/). Do not introduce heavy frontend frameworks like React, Vue, or Angular.
1. **Vanilla CSS & Design Tokens**: Do not use CSS frameworks (Tailwind, Bootstrap, etc.). Use vanilla CSS with custom properties (`var(--bg-main)`, `var(--text-main)`, `var(--border)`) defined in `index.html` for theming.
1. **CodeMirror 6 Editor Standard**: Use CodeMirror 6 for all code editing and diffing interfaces.
   - When instantiating `EditorView` or `MergeView` inside Shadow DOM, explicitly set `root: this.renderRoot` to ensure proper cursor positioning and selection handling.
   - Re-initialize or update CodeMirror views cleanly when themes or languages change.
1. **State Persistence**: Persist user inputs, selected language mode (`json` | `yaml`), and theme preference (`light` | `dark` | `system`) in browser `localStorage`.
1. **Accessibility & Micro-UX**:
   - Interactive elements must use semantic markup (`<button>`, `<select>`).
   - Icon-only controls require explicit `aria-label` and visible `:focus-visible` outlines.
   - Theme toggle controls must use standard `role="radiogroup"` and `role="radio"` attributes.
1. **Package Manager & Environment**: Always use `npm` for dependency management and script execution. Target Node.js LTS (`>=24`).
1. **Proactive Testing**:
   - Write unit tests using `Vitest` for validation/parsing functions (`src/utils/validation.ts`).
   - Write E2E tests using `Playwright` for UI interactions and layout integrity.
1. **Documentation Integrity**: Keep `README.md`, `PLAN.md`, and `AGENTS.md` updated as features evolve or project rules change.
1. **Interview Flow Requirement**: When entering deep planning mode to clarify user expectations, agents MUST follow an interview flow, asking questions one at a time to ensure absolute clarity on requirements before forming the final plan.

---

## 📂 Project Architecture Quick Reference

```
├── .github/workflows/          # Repository CI and GitHub Pages deployment
├── apps/
│   └── config-lens/             # ConfigLens application and Nx project targets
├── packages/                    # Shared libraries for future tools
├── index.html                   # Public tools directory
├── nx.json
└── package.json                 # Nx workspace and npm workspaces
```

---

## 🛠️ Verification & Quality Check Commands

Before committing or submitting changes, always execute:

```bash
# 1. Typecheck and Production Build
npm run build

# 2. Run Unit Tests
npm run test

# 3. Run E2E Tests
npm run test:e2e
```
