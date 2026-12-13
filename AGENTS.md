# AGENTS.md

Repository-specific instructions for agents. User-facing documentation lives in
[README.md](README.md); this file covers what an agent needs in order to change the code
without breaking it.

## Project shape

A [pi](https://pi.dev) extension package that registers two tools, `web_search` and
`web_fetch`, on top of [Keenable](https://keenable.ai)'s HTTP API. It is published to npm as
`@yinheli/pi-web-search` and installed with `pi install npm:@yinheli/pi-web-search`.

The package has no runtime dependencies and no build step: `src/extension.ts` is loaded by
pi directly as TypeScript, so it must stay runnable under the Node version pi requires.
`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, and `typebox` are peer
dependencies supplied by the host — they are `devDependencies` here only for type checking
and tests. Never move them into `dependencies` and never bundle them.

Keep the extension thin. `src/extension.ts` owns the tool surface (names, descriptions,
parameter schemas, result formatting); `src/keenable.ts` owns HTTP, parsing, clamping, and
fallback policy. Logic that can be tested without a live network belongs in `keenable.ts`.

## Commands

```sh
pnpm install
pnpm typecheck     # strict tsc --noEmit, noUncheckedIndexedAccess
pnpm test          # vitest run
```

- There is no lint/format tool; match the surrounding style (tabs, double quotes, trailing
  commas, ~110-column lines).
- The full check before a commit is `pnpm typecheck && pnpm test`.
- Tests must not hit the network. `test/keenable.test.ts` stubs `fetch` with `vi` and
  asserts request shape, clamping, formatting, and error mapping.

## Layout

```text
src/
  extension.ts   pi tool definitions: web_search + web_fetch, registerTool entry point
  keenable.ts    Keenable client: endpoints, bodies, clamping, error mapping, fallback
test/
  keenable.test.ts  unit tests for every exported helper in keenable.ts
```

## Keenable contract

Both tools talk to `https://api.keenable.ai/v1`; `resolveEndpoint` picks the route:

- no `KEENABLE_API_KEY` -> `/v1/<path>/public` with the `x-keenable-title` header
  (`KEENABLE_TITLE`, default `pi-web-search`). This keyless path is why the package needs no
  setup, so keep it working.
- `KEENABLE_API_KEY` set -> `/v1/<path>` with `x-api-key`.

Invariants worth preserving:

- Requests are `POST` with a JSON body and a 45 s `AbortSignal.timeout`, combined with the
  caller's `signal` through `AbortSignal.any`. Do not drop the timeout or the caller's
  cancellation.
- Clamp in one place, at the client boundary: `max_results` 1-10, `max_chars` 500-40000,
  `max_age_hours` 0-720. Tool schemas describe the ranges; the client enforces them.
- `recency` accepts an ISO date or a `Nd` span; `parseRecency` converts spans to
  `published_after`.
- Non-JSON or non-2xx responses become `KeenableError` with the HTTP status and the API's
  `code`, so `fetchPage` can react to `target_blocked` specifically.
- When a live fetch is blocked (`target_blocked`), retry once against the indexed copy
  (`max_age_hours: -1`) and return the result flagged as cached. `formatPage` then prefixes
  `(cached snapshot: …)`; never present that text as live content. Any other error is
  rethrown.
- Snippets are cleaned (`cleanSnippet` strips markdown images and link targets) before they
  reach the model. Truncation is reported with the total length when the API provides it.

## Tool surface

Tool names, `description` strings, and parameter descriptions are prompt text: the model
chooses and calls tools from that text alone. Treat edits there as behavior changes and
keep them accurate to what the client actually does. `details` payloads are structured
output for consumers such as `codemode`; keep them stable.

## Tests

- Add a unit test in `test/keenable.test.ts` for any change to clamping, request bodies,
  formatting, snippet cleaning, or the cached-retry path.
- Formatting tests assert the exact strings the model sees, including the cached and
  truncated markers — they are the contract described in the README.
- Use `vi.stubGlobal("fetch", …)`-style fakes; no live calls, no recorded fixtures.

## Release and CI

- `.github/workflows/ci.yml` runs typecheck and tests on push to `main` and on pull
  requests, on the Node versions in its matrix.
- `.github/workflows/release.yml` runs on a `v*` tag, verifies the tag matches
  `package.json`, re-runs the checks, then publishes with
  `npm publish --access public` through npm trusted publishing over GitHub OIDC
  (`id-token: write`, no `NPM_TOKEN`). Provenance is generated automatically.
- The trusted publisher is configured on npmjs.com for `yinheli/pi-web-search`,
  workflow `release.yml`, no environment, direct publishing. Trusted publishing needs the
  package to exist already, so the first version was published manually. A new
  configuration expires if its first publish does not succeed within two days.
- Releasing: bump `version` in `package.json`, commit, then
  `git tag v0.2.0 && git push origin v0.2.0`.
- `files` in `package.json` ships `src`, `README.md`, and `LICENSE` only. Do not add a
  build step without a reason; pi loads the TypeScript source.
- `.github/dependabot.yml` groups npm minor/patch bumps into one weekly PR, keeps npm
  majors separate, and groups the GitHub Actions bumps. Vulnerability alerts and Dependabot
  security updates are enabled on the repository, so a new advisory also opens a PR on its
  own. Run `pnpm audit` before releasing; it must report nothing.

## Dependencies

Everything here is a `devDependency`: the runtime behaves like a pi extension with no
installed packages. Because of that, dependency PRs are cheap to take and worth keeping
current.

- `vitest` must stay at `>=4.1.12`. Older majors are unpatched for GHSA-82fw-gwwq-j7x9 and
  GHSA-qxg6-89mg-rqv8 (dev-server path traversal / mock injection), and vitest 3 also drags
  in a vulnerable `tinypool`.
- `pnpm-workspace.yaml` carries the `overrides` block, which is where pnpm 11 wants them.
  The current entry exists only because `@earendil-works/pi-coding-agent` pulls
  `minimatch@11.0.9` (GHSA-3924-r96c-gp9w); drop it once the pi peer ships a newer
  minimatch. Do not add overrides for packages we control.
- `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, and `typebox` are pinned to
  exact versions on purpose: they mirror the host that loads the extension. Bump them
  together and re-run the tests, and keep the `peerDependencies` ranges at `*`.

## Commits

Conventional Commits, imperative mood, lowercase after the colon, no trailing period:

```text
type(scope): summary under 72 characters

Why the change is needed and what it trades off, wrapped at 72 columns. Mention the
observable symptom (wrong clamping, uncached fallback, noisy snippets) and the endpoint
behavior that forced the approach. No file-by-file recap.
```

- Types: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `chore`, `ci`. Scopes:
  `search`, `fetch`, `extension`, `ci`, `deps`, or omit for repo-wide changes.
- Body explains the *why*; the diff already shows the *what*. Keep it short — a paragraph,
  not a changelog entry.
- One topic per commit, and every commit must pass `pnpm typecheck && pnpm test` on its
  own.
- Rewriting history is the normal way to fix a summary, split an overstuffed commit, or
  fold `fixup!`/`squash!` commits: `git commit --amend`, `git rebase -i`. Before a release
  the history exists to be readable, not immutable, so `main` may be force-pushed with
  `git push --force-with-lease` while no tagged version depends on it.
- After the first release tag, treat `main` as append-only: changes land as new commits,
  and tags are never moved.
