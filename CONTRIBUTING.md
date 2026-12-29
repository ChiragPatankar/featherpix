# Contributing to Featherpix

Thanks for helping! Featherpix aims to stay **small, fast, private and
understandable**, so please read this short guide first.

## Ground rules

- **Privacy is non-negotiable.** No feature may upload user images or add
  tracking without explicit consent.
- **Measure, don't assume.** Performance or quality claims need numbers
  (see `npm run bench` and `docs/decisions/` for examples).
- **Keep dependencies few.** Explain why a new one is worth it in the PR.

## Setup

See "Local development" in the [README](README.md). In short:

```bash
cd web && npm ci && npm run build:wasm && npm run dev
```

## Before you open a pull request

Run the same checks as CI:

```bash
# from the repo root
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# from web/
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Code style

- **Rust:** `cargo fmt`; no `unsafe` (the crate forbids it); every public item
  has a doc comment; never panic on user input. Return `Error` with a
  friendly message instead.
- **TypeScript:** strict mode; no `any`; prefer small pure functions in
  `web/src/lib/` with unit tests; DOM code in `web/src/ui/`.
- **Accessibility:** every control has an accessible name; check with the
  axe tests (`tests/e2e/a11y.spec.ts`).
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat:`, `fix:`, `docs:`, `test:`, `perf:`, `chore:`, `ci:`).

## Project layout

```
core/                 Rust engine (featherpix-core), compiled to WASM
web/src/workers/      Web Worker, worker pool, message protocol
web/src/lib/          Pure, unit-tested logic (settings, ZIP, filenames…)
web/src/ui/           DOM helpers (file rows, compare dialog)
web/tests/            Vitest unit tests, Playwright e2e tests, fixtures
docs/                 Architecture, decision records, benchmarks
```

## Reporting bugs

Please include the browser and version, the file type and size, and the
settings used. **Never attach private photos.** A synthetic image that
reproduces the problem is ideal.
