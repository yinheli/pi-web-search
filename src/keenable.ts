const BASE_URL = "https://api.keenable.ai/v1";
const TIMEOUT_MS = 45_000;

export type SearchMode = "pro" | "realtime";

export interface KeenableOptions {
	apiKey?: string;
	title: string;
}

export interface SearchParams {
	query: string;
	maxResults?: number;
	mode?: SearchMode;
	recency?: string;
}

export interface SearchResult {
	title: string;
	url: string;
	snippet?: string;
	description?: string;
	acquired_at?: string;
}

export interface FetchedPage {
	url: string;
	title?: string;
	content?: string;
	description?: string;
	status?: string;
}

export function resolveEndpoint(
	path: string,
	options: KeenableOptions,
): { url: string; headers: Record<string, string> } {
	const headers: Record<string, string> = { "content-type": "application/json" };
	if (options.apiKey) {
		headers["x-api-key"] = options.apiKey;
		return { url: `${BASE_URL}/${path}`, headers };
	}
	headers["x-keenable-title"] = options.title;
	return { url: `${BASE_URL}/${path}/public`, headers };
}

export function parseRecency(recency: string): string {
	const days = /^(\d+)d$/u.exec(recency.trim());
	if (!days?.[1]) return recency.trim();
	return new Date(Date.now() - Number(days[1]) * 86_400_000).toISOString();
}

export function buildSearchBody(params: SearchParams): Record<string, unknown> {
	const body: Record<string, unknown> = {
		query: params.query,
		mode: params.mode ?? "pro",
		max_results: Math.min(Math.max(params.maxResults ?? 5, 1), 10),
		snippet_max_length: 800,
	};
	if (params.recency) body.published_after = parseRecency(params.recency);
	return body;
}

export function formatSearchResults(query: string, results: SearchResult[], answer?: string): string {
	if (results.length === 0) return `No results for "${query}".`;
	const entries = results.map((result, index) => {
		const snippet = (result.snippet ?? "").replace(/\s+/gu, " ").trim();
		const date = result.acquired_at ? ` (${result.acquired_at.slice(0, 10)})` : "";
		return `${index + 1}. ${result.title}${date}\n   ${result.url}\n   ${snippet}`;
	});
	const summary = answer ? `Summary: ${answer}\n\n` : "";
	return `${summary}Results for "${query}":\n\n${entries.join("\n\n")}`;
}

export function formatPage(page: FetchedPage): string {
	const header = page.title ? `# ${page.title}\n${page.url}\n\n` : `${page.url}\n\n`;
	return `${header}${page.content ?? ""}`;
}

async function post<T>(path: string, body: unknown, options: KeenableOptions, signal?: AbortSignal): Promise<T> {
	const { url, headers } = resolveEndpoint(path, options);
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const response = await fetch(url, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const text = await response.text();
	let payload: unknown;
	try {
		payload = JSON.parse(text);
	} catch {
		throw new Error(`Keenable returned HTTP ${response.status}: ${text.slice(0, 300)}`);
	}
	if (!response.ok) {
		const error = payload as { message?: string; code?: string };
		throw new Error(`Keenable HTTP ${response.status} ${error.code ?? ""}: ${error.message ?? text.slice(0, 300)}`);
	}
	return payload as T;
}

export async function searchWeb(
	params: SearchParams,
	options: KeenableOptions,
	signal?: AbortSignal,
): Promise<{ results: SearchResult[]; answer?: string }> {
	const payload = await post<{ results?: SearchResult[]; answer?: string }>(
		"search",
		buildSearchBody(params),
		options,
		signal,
	);
	return { results: payload.results ?? [], answer: payload.answer };
}

export async function fetchPage(
	url: string,
	maxChars: number,
	options: KeenableOptions,
	signal?: AbortSignal,
): Promise<FetchedPage> {
	const payload = await post<{ results?: FetchedPage[] }>(
		"fetch",
		{ urls: [url], content: { max_chars: Math.min(Math.max(maxChars, 500), 40_000) } },
		options,
		signal,
	);
	const page = payload.results?.[0];
	if (!page?.content) throw new Error(`No content returned for ${url} (status: ${page?.status ?? "unknown"})`);
	return page;
}
