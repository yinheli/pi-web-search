const BASE_URL = "https://api.keenable.ai/v1";
const TIMEOUT_MS = 45_000;
const MAX_CHARS_LIMIT = 40_000;
const MAX_CHARS_FLOOR = 500;
const INDEXED_COPY_ONLY = -1;
const MAX_FRESHNESS_HOURS = 720;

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

export interface FetchParams {
	url: string;
	maxChars?: number;
	freshnessHours?: number;
}

export interface FetchedPage {
	url: string;
	title?: string;
	content?: string;
	description?: string;
	status?: string;
	truncated?: boolean;
	total_chars?: number;
}

export class KeenableError extends Error {
	readonly status: number;
	readonly code?: string;

	constructor(message: string, status: number, code?: string) {
		super(message);
		this.name = "KeenableError";
		this.status = status;
		this.code = code;
	}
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

export function cleanSnippet(text: string): string {
	return text
		.replace(/!\[[^\]]*\]\([^)]*\)/gu, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
		.replace(/\s+/gu, " ")
		.trim();
}

export function formatSearchResults(query: string, results: SearchResult[], answer?: string): string {
	if (results.length === 0) return `No results for "${query}".`;
	const entries = results.map((result, index) => {
		const snippet = cleanSnippet(result.snippet ?? "");
		const date = result.acquired_at ? ` (${result.acquired_at.slice(0, 10)})` : "";
		return `${index + 1}. ${result.title}${date}\n   ${result.url}\n   ${snippet}`;
	});
	const summary = answer ? `Summary: ${answer}\n\n` : "";
	return `${summary}Results for "${query}":\n\n${entries.join("\n\n")}`;
}

export function formatPage(page: FetchedPage, cached = false): string {
	const header = page.title ? `# ${page.title}\n${page.url}` : page.url;
	const notes = [header];
	const chars = page.content?.length ?? 0;
	if (cached) notes.push("(cached snapshot: the site refused a live fetch and this copy may be outdated)");
	if (page.truncated) notes.push(`(truncated at ${chars} chars${page.total_chars ? ` of ${page.total_chars}` : ""})`);
	return `${notes.join("\n")}\n\n${page.content ?? ""}`;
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
		throw new KeenableError(`Keenable returned HTTP ${response.status}: ${text.slice(0, 300)}`, response.status);
	}
	if (!response.ok) {
		const error = payload as { message?: string; code?: string };
		throw new KeenableError(
			`Keenable HTTP ${response.status} ${error.code ?? ""}: ${error.message ?? text.slice(0, 300)}`,
			response.status,
			error.code,
		);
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

async function requestPage(
	url: string,
	maxChars: number,
	freshnessHours: number,
	options: KeenableOptions,
	signal?: AbortSignal,
): Promise<FetchedPage> {
	const payload = await post<{ results?: FetchedPage[] }>(
		"fetch",
		{ urls: [url], content: { max_chars: maxChars }, retrieval: { max_age_hours: freshnessHours } },
		options,
		signal,
	);
	const page = payload.results?.[0];
	if (!page?.content) throw new Error(`No content returned for ${url} (status: ${page?.status ?? "unknown"})`);
	return page;
}

export async function fetchPage(
	params: FetchParams,
	options: KeenableOptions,
	signal?: AbortSignal,
): Promise<{ page: FetchedPage; cached: boolean }> {
	const maxChars = Math.min(Math.max(params.maxChars ?? 8000, MAX_CHARS_FLOOR), MAX_CHARS_LIMIT);
	const freshnessHours = Math.min(Math.max(params.freshnessHours ?? 0, 0), MAX_FRESHNESS_HOURS);
	try {
		return { page: await requestPage(params.url, maxChars, freshnessHours, options, signal), cached: false };
	} catch (error) {
		const blocked = error instanceof KeenableError && error.code === "target_blocked";
		if (!blocked) throw error;
		const page = await requestPage(params.url, maxChars, INDEXED_COPY_ONLY, options, signal);
		return { page, cached: true };
	}
}
