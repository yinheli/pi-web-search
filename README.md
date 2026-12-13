# pi-web-search

Free web search and page fetching for [pi](https://pi.dev), without an API key.

Two tools are registered:

| Tool | Purpose |
| --- | --- |
| `web_search` | Ranked web results: title, URL, snippet, publish date |
| `web_fetch` | Readable text of a URL, fetched server-side, with a cache fallback |

Both use [Keenable](https://keenable.ai)'s endpoints. The keyless `public` variants only ask for an app title, so the package works with no setup and no billing account.

## Install

```bash
pi install npm:@yinheli/pi-web-search
# or straight from git
pi install git:github.com/yinheli/pi-web-search
# or from a local checkout
pi install /path/to/pi-web-search
```

Run `/reload` in a running session, or start a new one.

## Usage

The model calls the tools on its own. Ask for something that needs current information, or call them directly through `codemode`:

```js
const { results } = await tools.web_search({ query: "drizzle orm latest version", max_results: 3 });
```

`web_search` parameters:

- `query` — search text
- `max_results` — 1-10, default 5
- `mode` — `pro` (default, broad crawl) or `realtime` (news and feeds)
- `recency` — ISO date, or a span such as `7d`

`web_fetch` parameters:

- `url` — absolute http(s) URL
- `max_chars` — 500-40000, default 8000
- `freshness_hours` — accept a copy at most this many hours old, 0-720, default 0 (live fetch)

Sites that refuse the fetcher (bot checks, paywalls) get one retry against the indexed copy. When that happens the result starts with `(cached snapshot: …)`, so the text is never passed off as live content. Truncated content is marked with `(truncated at N chars of M)`.

## Configuration

| Variable | Effect |
| --- | --- |
| `KEENABLE_TITLE` | App name sent as `x-keenable-title` on keyless requests. Default `pi-web-search` |
| `KEENABLE_API_KEY` | Switches to the authenticated `/v1/search` and `/v1/fetch` endpoints (free tier: 100k requests/month, https://app.keenable.ai/signup) |

## Why not `curl`

`web_fetch` reads pages on the server, so it also works for hosts whose DNS resolves to a non-public address locally (transparent-proxy fake-IP setups) and returns extracted text instead of raw HTML. Snippets from `web_search` are stripped of markdown image/link noise before they reach the model.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
```

Pushing a `v*` tag runs the release workflow, which checks the tag against `package.json`
and publishes to npm through trusted publishing over GitHub OIDC (no token secret).

`@earendil-works/pi-ai` and `@earendil-works/pi-coding-agent` are peer dependencies supplied by pi at runtime; they are installed only for type checking and tests.

## License

MIT
