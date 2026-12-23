# Repository instructions

## Purpose and boundaries

- Keep the browser laboratory deterministic and suitable for GitHub Pages.
- Keep real operating-system and network behavior in the native Rust experiments.
- Do not present browser simulations as infrastructure benchmarks.
- Do not present CI or localhost timing as stable hardware/network performance evidence; gate semantic outcomes and directional effects instead.
- Keep reusable production networking primitives outside this repository until an experiment demonstrates a concrete extraction boundary.

## Validation

Run the checks that match the changed surface before opening a pull request.

### Rust

- `cargo fmt --all --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `cargo run --quiet -p server-lab-native --bin experiment -- 10 5 5 1 1000`

### Web

`scripts/build-wasm.sh` first, because the site imports the generated `web/wasm/`. Then from `web/`:

- `bun install --frozen-lockfile`
- `bun run check`
- `bun run test:browser` for changes that a visitor can see
- `bun test ../authoritative/web-tests`

Property tests in `web/test/properties/` and `two-region-list/` use fixed seeds. `web/test/journeys/` holds a state machine of the site, from which Playwright journeys are planned. Write its expectations by hand; it must not import from the site.

`web/lib/workloads.ts` defines the deterministic cost workloads and `.performance/results.json` holds their committed counts, which `bun run check` compares exactly. The benchmarks page charts that file. After an intended change, run `bun run performance update` in `web/` and explain the difference in the pull request. Never add a wall-clock time to the results.

## Website

`web/` uses the stack shared by all labs: Next.js static export, React, TypeScript, Tailwind 4 and `@moritzbrantner/ui`, with Bun for installs, scripts and unit tests and Playwright for browser tests. `web/lib/pages.ts` lists every page. The models in `web/lib/` do not import React. The two-writer page runs `two-region-list/`, a Rust crate that takes its replication rules from `crdt-lab`; change those rules there.

Preserve the explicit distinction between deterministic model evidence and measured native evidence in tests, documentation, and user-facing claims.
