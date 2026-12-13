import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { fetchPage, formatPage, formatSearchResults, searchWeb } from "./keenable.ts";

const options = {
	apiKey: process.env.KEENABLE_API_KEY,
	title: process.env.KEENABLE_TITLE ?? "pi-web-search",
};

const webSearchTool = defineTool({
	name: "web_search",
	label: "Web Search",
	description:
		"Search the public web and return ranked results with title, URL and snippet. Use it for information that may be newer than your training data.",
	parameters: Type.Object({
		query: Type.String({ description: "Search query" }),
		max_results: Type.Optional(Type.Number({ description: "Result count, 1-10 (default 5)" })),
		mode: Type.Optional(
			Type.String({ description: "'pro' (default, broad crawl) or 'realtime' (news and feeds)" }),
		),
		recency: Type.Optional(
			Type.String({ description: "Only results published after an ISO date or a span such as '7d'" }),
		),
	}),

	async execute(_toolCallId, params, signal) {
		const { results, answer } = await searchWeb(
			{
				query: params.query,
				maxResults: params.max_results,
				mode: params.mode === "realtime" ? "realtime" : "pro",
				recency: params.recency,
			},
			options,
			signal,
		);
		return {
			content: [{ type: "text", text: formatSearchResults(params.query, results, answer) }],
			details: { query: params.query, results },
		};
	},
});

const webFetchTool = defineTool({
	name: "web_fetch",
	label: "Web Fetch",
	description:
		"Fetch a URL and return its readable text. Prefer it over curl for HTML pages and for hosts whose DNS resolves to a non-public address locally. Falls back to a cached snapshot when the site blocks a live fetch, and says so in the result.",
	parameters: Type.Object({
		url: Type.String({ description: "Absolute http(s) URL" }),
		max_chars: Type.Optional(Type.Number({ description: "Characters to return, 500-40000 (default 8000)" })),
		freshness_hours: Type.Optional(
			Type.Number({ description: "Accept a copy at most this old; 0 (default) forces a live fetch" }),
		),
	}),

	async execute(_toolCallId, params, signal) {
		const { page, cached } = await fetchPage(
			{ url: params.url, maxChars: params.max_chars, freshnessHours: params.freshness_hours },
			options,
			signal,
		);
		return {
			content: [{ type: "text", text: formatPage(page, cached) }],
			details: { url: page.url, title: page.title, chars: page.content?.length ?? 0, truncated: page.truncated, cached },
		};
	},
});

export default function (pi: ExtensionAPI) {
	pi.registerTool(webSearchTool);
	pi.registerTool(webFetchTool);
}
