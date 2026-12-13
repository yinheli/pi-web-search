import { describe, expect, it, vi } from "vitest";
import {
	buildSearchBody,
	cleanSnippet,
	formatPage,
	formatSearchResults,
	KeenableError,
	parseRecency,
	resolveEndpoint,
} from "../src/keenable.ts";

describe("resolveEndpoint", () => {
	it("uses the public path and app title without a key", () => {
		const { url, headers } = resolveEndpoint("search", { title: "pi-web-search" });
		expect(url).toBe("https://api.keenable.ai/v1/search/public");
		expect(headers["x-keenable-title"]).toBe("pi-web-search");
		expect(headers["x-api-key"]).toBeUndefined();
	});

	it("uses the authenticated path with a key", () => {
		const { url, headers } = resolveEndpoint("fetch", { title: "ignored", apiKey: "k" });
		expect(url).toBe("https://api.keenable.ai/v1/fetch");
		expect(headers["x-api-key"]).toBe("k");
		expect(headers["x-keenable-title"]).toBeUndefined();
	});
});

describe("buildSearchBody", () => {
	it("clamps the result count and defaults to pro mode", () => {
		expect(buildSearchBody({ query: "q", maxResults: 99 })).toMatchObject({ mode: "pro", max_results: 10 });
		expect(buildSearchBody({ query: "q", maxResults: 0 })).toMatchObject({ max_results: 1 });
		expect(buildSearchBody({ query: "q" })).toMatchObject({ max_results: 5 });
	});

	it("converts a day span into an ISO timestamp", () => {
		expect(parseRecency("7d")).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
		expect(parseRecency("2026-01-01")).toBe("2026-01-01");
	});
});

describe("cleanSnippet", () => {
	it("drops images and unwraps links", () => {
		expect(cleanSnippet("see [the docs](https://a.test) ![shot](https://a.test/x.png) now")).toBe("see the docs now");
	});

	it("collapses whitespace", () => {
		expect(cleanSnippet("  a\n\t b  ")).toBe("a b");
	});
});

describe("formatting", () => {
	it("renders numbered results with a date when known", () => {
		const text = formatSearchResults(
			"node",
			[
				{
					title: "Node.js",
					url: "https://nodejs.org",
					snippet: "  [runtime](https://n.test) \n ![logo](https://n.test/l.png) release ",
					acquired_at: "2026-12-13T18:52:04Z",
				},
			],
			"a summary",
		);
		expect(text).toContain("Summary: a summary");
		expect(text).toContain("1. Node.js (2026-12-13)");
		expect(text).toContain("runtime release");
		expect(text).not.toContain("logo");
	});

	it("reports an empty result set", () => {
		expect(formatSearchResults("nothing", [])).toBe('No results for "nothing".');
	});

	it("renders a page without notes", () => {
		expect(formatPage({ url: "https://a.test", title: "A", content: "body" })).toBe("# A\nhttps://a.test\n\nbody");
		expect(formatPage({ url: "https://a.test", content: "body" })).toBe("https://a.test\n\nbody");
	});

	it("marks cached and truncated content", () => {
		const text = formatPage(
			{ url: "https://a.test", title: "A", content: "x".repeat(10), truncated: true, total_chars: 999 },
			true,
		);
		expect(text).toContain("cached snapshot");
		expect(text).toContain("(truncated at 10 chars of 999)");
	});
});

describe("fetchPage", () => {
	const options = { title: "test" };

	function mockFetch(handlers: Array<{ status: number; body: unknown }>) {
		const calls: Array<{ url: string; body: string }> = [];
		const mock = vi.fn(async (url: string, init: { body: string }) => {
			calls.push({ url: String(url), body: init.body });
			const handler = handlers.shift();
			if (!handler) throw new Error("unexpected request");
			return new Response(JSON.stringify(handler.body), { status: handler.status });
		});
		vi.stubGlobal("fetch", mock);
		return calls;
	}

	it("asks for a live copy and reports no cache use", async () => {
		const calls = mockFetch([
			{ status: 200, body: { results: [{ url: "https://a.test", content: "hello", status: "ok" }] } },
		]);
		const { fetchPage } = await import("../src/keenable.ts");
		const { page, cached } = await fetchPage({ url: "https://a.test" }, options);
		expect(page.content).toBe("hello");
		expect(cached).toBe(false);
		expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ retrieval: { max_age_hours: 0 } });
		vi.unstubAllGlobals();
	});

	it("retries with a cached copy when the site blocks live access", async () => {
		const calls = mockFetch([
			{ status: 403, body: { message: "blocked", code: "target_blocked" } },
			{ status: 200, body: { results: [{ url: "https://a.test", content: "old", status: "ok" }] } },
		]);
		const { fetchPage } = await import("../src/keenable.ts");
		const { page, cached } = await fetchPage({ url: "https://a.test" }, options);
		expect(cached).toBe(true);
		expect(page.content).toBe("old");
		expect(JSON.parse(calls[1]?.body ?? "{}")).toMatchObject({ retrieval: { max_age_hours: -1 } });
		vi.unstubAllGlobals();
	});

	it("clamps the freshness window to the supported range", async () => {
		const calls = mockFetch([
			{ status: 200, body: { results: [{ url: "https://a.test", content: "x", status: "ok" }] } },
		]);
		const { fetchPage } = await import("../src/keenable.ts");
		await fetchPage({ url: "https://a.test", freshnessHours: 99_999 }, options);
		expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ retrieval: { max_age_hours: 720 } });
		vi.unstubAllGlobals();
	});

	it("surfaces other errors without retrying", async () => {
		const calls = mockFetch([{ status: 429, body: { message: "slow down", code: "rate_limited" } }]);
		const { fetchPage } = await import("../src/keenable.ts");
		await expect(fetchPage({ url: "https://a.test" }, options)).rejects.toThrow(KeenableError);
		expect(calls).toHaveLength(1);
		vi.unstubAllGlobals();
	});
});
