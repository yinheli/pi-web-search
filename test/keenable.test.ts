import { describe, expect, it } from "vitest";
import {
	buildSearchBody,
	formatPage,
	formatSearchResults,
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

describe("formatting", () => {
	it("renders numbered results with a date when known", () => {
		const text = formatSearchResults(
			"node",
			[{ title: "Node.js", url: "https://nodejs.org", snippet: "  runtime \n release ", acquired_at: "2026-12-13T18:52:04Z" }],
			"a summary",
		);
		expect(text).toContain("Summary: a summary");
		expect(text).toContain("1. Node.js (2026-12-13)");
		expect(text).toContain("https://nodejs.org");
		expect(text).toContain("runtime release");
	});

	it("reports an empty result set", () => {
		expect(formatSearchResults("nothing", [])).toBe('No results for "nothing".');
	});

	it("renders a fetched page with and without a title", () => {
		expect(formatPage({ url: "https://a.test", title: "A", content: "body" })).toBe("# A\nhttps://a.test\n\nbody");
		expect(formatPage({ url: "https://a.test", content: "body" })).toBe("https://a.test\n\nbody");
	});
});
