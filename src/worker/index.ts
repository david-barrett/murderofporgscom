import { Hono } from "hono";
import { callGeminiWithTrace, generateHexId, isLangfuseConfigured, sendLangfuseFeedback } from "../gemini"
import { parseAiFeedback } from "../lib/aiFeedback"
import { buildCoachPrompt, buildSynergyPrompt, COACH_RESPONSE_SCHEMA, SYNERGY_RESPONSE_SCHEMA } from "../lib/aiPrompts"
import { parseCoachAnalysis, parseSynergyAnalysis } from "../lib/aiResponses"
import { analyzeDeck, findCardData } from "../lib/deckGrader"
import { getDeckPreview } from "../lib/deckPreview"
import { readRequestDeck } from "../lib/deckRequest"
import type { CardCache } from "../lib/decks"
import { buildMetaStats, type MetaStats } from "../lib/metaStats"
import { chooseBaseColor, filterLegalSynergyPool, getBaseOptions, type SynergyFormat } from "../lib/synergyFinder"

import { addDeckPreviewTags } from "./deckPage"
import { getDeckKey, readSavedGrade, saveGrade } from "./gradeStore"

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isValidSlug(slug: string): boolean {
	return slug.length > 0 && slug.length <= 160 && SLUG_RE.test(slug);
}

interface WorkerEnv extends Env {
	GEMINI_API_KEY?: string;
	LANGFUSE_SECRET_KEY?: string;
	ENABLE_GEMINI_INTERACTIONS?: string;
	KARABAST_COOKIE?: string;
	KARABAST_COOKE?: string;
}

const app = new Hono<{ Bindings: WorkerEnv }>();

app.get("/api/metrics/:slug", async (c) => {
	const slug = c.req.param("slug");
	if (!isValidSlug(slug)) {
		return c.json({ error: "Invalid slug" }, 400);
	}
	const row = await c.env.DB.prepare(
		"SELECT likes, views FROM post_metrics WHERE slug = ?",
	)
		.bind(slug)
		.first<{ likes: number; views: number }>();
	return c.json({
		likes: row?.likes ?? 0,
		views: row?.views ?? 0,
	});
});

app.post("/api/metrics/:slug/like", async (c) => {
	const slug = c.req.param("slug");
	if (!isValidSlug(slug)) {
		return c.json({ error: "Invalid slug" }, 400);
	}
	await c.env.DB.prepare(
		`INSERT INTO post_metrics (slug, likes, views, updated_at)
		 VALUES (?, 1, 0, unixepoch())
		 ON CONFLICT(slug) DO UPDATE SET
		   likes = likes + 1,
		   updated_at = unixepoch()`,
	)
		.bind(slug)
		.run();
	const row = await c.env.DB.prepare(
		"SELECT likes, views FROM post_metrics WHERE slug = ?",
	)
		.bind(slug)
		.first<{ likes: number; views: number }>();
	return c.json({
		likes: row?.likes ?? 0,
		views: row?.views ?? 0,
	});
});

app.post("/api/metrics/:slug/view", async (c) => {
	const slug = c.req.param("slug");
	if (!isValidSlug(slug)) {
		return c.json({ error: "Invalid slug" }, 400);
	}
	await c.env.DB.prepare(
		`INSERT INTO post_metrics (slug, likes, views, updated_at)
		 VALUES (?, 0, 1, unixepoch())
		 ON CONFLICT(slug) DO UPDATE SET
		   views = views + 1,
		   updated_at = unixepoch()`,
	)
		.bind(slug)
		.run();
	const row = await c.env.DB.prepare(
		"SELECT likes, views FROM post_metrics WHERE slug = ?",
	)
		.bind(slug)
		.first<{ likes: number; views: number }>();
	return c.json({
		likes: row?.likes ?? 0,
		views: row?.views ?? 0,
	});
});

app.get("/api/debug/stats", async (c) => {
	const res = await c.env.DB.prepare(
		"SELECT slug, likes, views, updated_at FROM post_metrics ORDER BY slug ASC",
	).all<{ slug: string; likes: number; views: number; updated_at: number }>();
	return c.json({ rows: res.results ?? [] });
});

// ── Same-Origin Card Image Proxy (avoids CORS canvas tainting) ──────
app.get("/api/card-image/:set/:number", async (c) => {
	const set = c.req.param("set");
	const number = c.req.param("number");
	const face = c.req.query("face");

	if (!/^[a-zA-Z0-9]{1,10}$/.test(set) || !/^[a-zA-Z0-9]{1,10}$/.test(number)) {
		return c.json({ error: "Invalid card identifier" }, 400);
	}

	const upstreamUrl = `https://api.swu-db.com/cards/${set.toLowerCase()}/${number}?format=image${face === "back" ? "&face=back" : ""}`;
	try {
		const upstream = await fetch(upstreamUrl, {
			headers: {
				"User-Agent": "MurderOfPorgs-DeckImage/1.0",
			},
		});
		if (!upstream.ok) {
			return c.body(null, upstream.status === 404 ? 404 : 502);
		}
		const headers = new Headers();
		headers.set("Content-Type", upstream.headers.get("Content-Type") || "image/png");
		headers.set("Cache-Control", "public, max-age=86400");
		return new Response(upstream.body, { status: 200, headers });
	} catch {
		return c.body(null, 502);
	}
});

// ── SWUDB Deck Import Proxy ─────────────────────────────────────────
app.get("/api/swudb/:deckId", async (c) => {
	const deckId = c.req.param("deckId");

	// SWUDB deck IDs can be alphanumeric codes or numbers (e.g. "ABCD1234")
	if (!/^[a-zA-Z0-9_\-]{1,64}$/.test(deckId)) {
		return c.json({ error: "Invalid deck ID format" }, 400);
	}

	try {
		const upstream = await fetch(
			`https://swudb.com/api/getDeckJson/${deckId}`,
			{
				headers: {
					"User-Agent": "MurderOfPorgs-DeckGrader/1.0",
					Accept: "application/json",
				},
			},
		);

		if (!upstream.ok) {
			return c.json(
				{ error: `SWUDB responded with status ${upstream.status}` },
				upstream.status === 404 ? 404 : 502,
			);
		}

		const data = await upstream.json();
		return c.json(data);
	} catch (err: any) {
		return c.json({ error: "Failed to connect to SWUDB", details: err?.message }, 502);
	}
});

import cardCache from '../data/card-cache.json';
import metaDecksCache from '../data/meta-decks-v2.json';

let metaStats: MetaStats | undefined;

/** Built on first use, because most requests don't need it. */
function getMetaStats(): MetaStats {
	metaStats ??= buildMetaStats(metaDecksCache, cardCache as CardCache);
	return metaStats;
}

type ModelCandidate = {
	model: string;
	mode: "interactions" | "generateContent";
	timeoutMs: number;
};

const ALL_CANDIDATE_MODELS: ModelCandidate[] = [
	{ model: "gemini-3.8-flash", mode: "interactions", timeoutMs: 12000 },
	// Tried twice before the slower models, which often time out on these long
	// prompts and can grade a little differently.
	{ model: "gemini-3.1-flash-lite", mode: "generateContent", timeoutMs: 10000 },
	{ model: "gemini-3.1-flash-lite", mode: "generateContent", timeoutMs: 10000 },
	{ model: "gemini-3.5-flash", mode: "generateContent", timeoutMs: 12000 },
	{ model: "gemini-3.8-flash", mode: "generateContent", timeoutMs: 12000 },
];

function getCandidateModels(env: WorkerEnv, forceInteractions = false): ModelCandidate[] {
	const allowInteractions =
		forceInteractions || env.ENABLE_GEMINI_INTERACTIONS?.toLowerCase() === "true";
	return ALL_CANDIDATE_MODELS.filter((m) => allowInteractions || m.mode !== "interactions");
}

function isRetryableGeminiError(errText: string): boolean {
	return /\b(408|429|500|502|503|504)\b|timeout|aborted|service_unavailable|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(
		errText,
	);
}

/** Explain the common failure plainly. The full error text is in Langfuse. */
function describeGeminiError(errText: string): string {
	if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(errText)) {
		return "The AI has reached its usage limit for now. Please try again later.";
	}
	if (/timeout|timed out|aborted|\b50[34]\b|UNAVAILABLE/i.test(errText)) {
		return "The AI is busy and didn't answer in time. Please try again.";
	}
	return `Gemini API error: ${errText}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runGeminiPromptWithFallback(params: {
	c: any;
	apiKey: string;
	namePrefix: string;
	prompt: string;
	responseSchema?: Record<string, unknown>;
	temperature?: number;
	forceInteractions?: boolean;
	maxTotalMs?: number;
	metadata?: Record<string, unknown>;
}): Promise<{ text: string; errorText: string; traceId?: string }> {
	const {
		c,
		apiKey,
		namePrefix,
		prompt,
		responseSchema,
		temperature,
		forceInteractions = false,
		maxTotalMs = 25000,
		metadata,
	} = params;

	const traceId = generateHexId(16);
	const candidateModels = getCandidateModels(c.env, forceInteractions);
	const startedAt = Date.now();
	let text = "";
	let errorText = "";

	for (let i = 0; i < candidateModels.length; i++) {
		if (Date.now() - startedAt >= maxTotalMs) {
			errorText = errorText || "Exceeded total Gemini time budget";
			break;
		}
		if (i > 0) {
			await sleep(350 + Math.floor(Math.random() * 250));
		}

		const step = candidateModels[i];
		const res = await callGeminiWithTrace({
			c,
			traceId,
			name: `${namePrefix}-${step.model}`,
			model: step.model,
			prompt,
			apiKey,
			mode: step.mode,
			timeoutMs: step.timeoutMs,
			responseSchema,
			temperature,
			metadata,
		});

		if (res.text) {
			text = res.text;
			break;
		}

		errorText = res.errorText || "Unknown Gemini error";
		if (!isRetryableGeminiError(errorText)) {
			break;
		}
	}

	// Without Langfuse there is no trace to attach feedback to.
	return { text, errorText, traceId: isLangfuseConfigured(c.env) ? traceId : undefined };
}

// ── AI Coach Endpoint ───────────────────────────────────────────────
app.post("/api/coach", async (c) => {
	const apiKey = c.env.GEMINI_API_KEY;
	if (!apiKey) {
		return c.json(
			{
				success: false,
				configured: false,
				error: "GEMINI_API_KEY is not configured in Worker environment.",
			},
			200,
		);
	}

	try {
		const body = await c.req.json<{ deck?: unknown; builtByAi?: unknown; testInteractions?: boolean }>();
		const cards = cardCache as CardCache;
		const request = readRequestDeck(body?.deck, cards);
		if ("error" in request) {
			return c.json({ success: false, configured: true, error: request.error }, 400);
		}

		const { deck } = request;
		const stats = getMetaStats();
		const aspects = [...new Set([...deck.leader.aspects, ...deck.base.aspects])];
		const deckAnalysis = analyzeDeck(
			deck.main, aspects, cards, {}, deck.base, deck.side, deck.leader, stats,
		);
		if (deckAnalysis.invalidReason) {
			return c.json({ success: false, configured: true, error: deckAnalysis.invalidReason }, 422);
		}

		const deckKey = await getDeckKey(deck);
		const saved = await readSavedGrade(c.env.DB, deckKey);
		if (saved) {
			return c.json({ success: true, configured: true, source: "gemini", ...saved });
		}

		const format: SynergyFormat =
			!deckAnalysis.validForPremier && deckAnalysis.validForEternal ? "eternal" : "premier";
		const prompt = buildCoachPrompt({
			deck, aspects, analysis: deckAnalysis, cardCache: cards, metaStats: stats, format,
		});
		const forceInteractions =
			c.req.query("interactions") === "1" || body.testInteractions === true;
		const { text: rawContent, errorText: lastErrorText, traceId } =
			await runGeminiPromptWithFallback({
				c,
				apiKey,
				namePrefix: "coach",
				prompt,
				responseSchema: COACH_RESPONSE_SCHEMA,
				// Keeps grades as steady as possible
				temperature: 0,
				forceInteractions,
				// Only a label for filtering. It must not change the prompt or the saved grade's key.
				metadata: { builtByAi: String(body.builtByAi === true) },
			});

		if (!rawContent) {
			return c.json(
				{ success: false, configured: true, error: describeGeminiError(lastErrorText) },
				502,
			);
		}

		const legalCards = filterLegalSynergyPool({ cardCache: cards, leader: {}, format });
		const analysis = parseCoachAnalysis(rawContent, { deck, legalCards });
		if (!analysis) {
			return c.json(
				{ success: false, configured: true, error: "Model returned unusable coaching output." },
				502,
			);
		}

		const result = await saveGrade(c.env.DB, deckKey, { traceId, analysis });
		return c.json({ success: true, configured: true, source: "gemini", ...result });
	} catch (e: any) {
		return c.json(
			{ success: false, configured: true, error: e?.message || "Internal error generating coaching" },
			500,
		);
	}
});

// ── AI Leader Synergy Finder Endpoint ───────────────────────────────
app.post("/api/synergy", async (c) => {
	const apiKey = c.env.GEMINI_API_KEY;
	if (!apiKey) {
		return c.json(
			{
				success: false,
				configured: false,
				error: "GEMINI_API_KEY is not configured in Worker environment.",
			},
			200,
		);
	}

	try {
		const body = await c.req.json<{
			leaderId: string;
			baseAspect?: string;
			allowSplash?: boolean;
			baseTrait?: string;
			basePlanet?: string;
			useForce?: boolean;
			format?: SynergyFormat;
			selectedSet?: string;
		}>();

		if (!body?.leaderId) {
			return c.json({ success: false, configured: true, error: "Missing leaderId." }, 400);
		}

		const cards = cardCache as CardCache;
		const leaderRaw = findCardData(body.leaderId, cards);
		if (!leaderRaw) {
			return c.json({ success: false, configured: true, error: `Leader ${body.leaderId} not found.` }, 404);
		}

		const format: SynergyFormat = body.format || "premier";
		const baseAspect = body.baseAspect || "Any";
		const selectedSet = body.selectedSet || leaderRaw.set || "";
		const allowSplash = Boolean(body.allowSplash);
		const baseTrait = body.baseTrait?.trim() || "";
		const basePlanet = body.basePlanet?.trim() || "";
		const useForce = Boolean(body.useForce);

		const stats = getMetaStats();
		const baseOptions = { allowSplash, baseTrait, basePlanet, useForce };
		const getPool = (color: string) =>
			filterLegalSynergyPool({
				cardCache: cards,
				leader: { ...leaderRaw, id: body.leaderId },
				baseAspect: color,
				baseOptions,
				format,
				selectedSet: format === "single_set" ? selectedSet : undefined,
				maxCandidates: color === "Any" ? undefined : 450,
				metaStats: stats,
			});

		// Settle on one base colour first, so that every pick fits in the same deck.
		const baseColor =
			baseAspect === "Any"
				? chooseBaseColor({ pool: getPool("Any"), leader: leaderRaw, metaStats: stats })
				: baseAspect;
		const candidates = getPool(baseColor);
		const bases = getBaseOptions({
			cardCache: cards, baseColor, basePlanet, useForce, format, selectedSet,
			leader: leaderRaw, metaStats: stats, pool: candidates,
		});
		const prompt = buildSynergyPrompt({
			leader: leaderRaw, baseColor, baseOptions, format, selectedSet, candidates, bases, metaStats: stats,
		});

		const { text: rawContent, errorText: lastErrorText, traceId } =
			await runGeminiPromptWithFallback({
				c,
				apiKey,
				namePrefix: "synergy",
				prompt,
				responseSchema: SYNERGY_RESPONSE_SCHEMA,
				forceInteractions: c.req.query("interactions") === "1",
			});

		if (!rawContent) {
			return c.json(
				{ success: false, configured: true, error: describeGeminiError(lastErrorText) },
				502,
			);
		}

		const analysis = parseSynergyAnalysis(rawContent, candidates, bases);
		if (!analysis) {
			return c.json(
				{ success: false, configured: true, error: "Model returned unusable synergy output." },
				502,
			);
		}

		return c.json({
			success: true,
			configured: true,
			source: "gemini",
			traceId,
			analysis: { ...analysis, recommendedBaseColor: baseColor },
		});
	} catch (e: any) {
		return c.json(
			{ success: false, configured: true, error: e?.message || "Internal error finding synergies" },
			500,
		);
	}
});

// ── Feedback on AI Answers ──────────────────────────────────────────
app.post("/api/feedback", async (c) => {
	const feedback = parseAiFeedback(await c.req.json().catch(() => null));
	if (!feedback) {
		return c.json({ success: false, error: "Invalid feedback." }, 400);
	}
	const saved = await sendLangfuseFeedback(c.env, feedback).catch((err) => {
		console.error("Langfuse feedback failed:", err);
		return false;
	});
	return saved
		? c.json({ success: true })
		: c.json({ success: false, error: "Could not save feedback." }, 502);
});

// ── Local Dev Karabast Wrapped Pull ─────────────────────────────────
function isLocalHostRequest(urlStr: string): boolean {
	try {
		const { hostname } = new URL(urlStr);
		return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
	} catch {
		return false;
	}
}

function formatKarabastCookieHeader(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed.includes("=")) {
		return `__Secure-next-auth.session-token=${trimmed}`;
	}
	return trimmed;
}

app.get("/api/dev/karabast-wrapped", async (c) => {
	if (!isLocalHostRequest(c.req.url)) {
		return c.json({ success: false, error: "Karabast local proxy is only available on localhost." }, 403);
	}

	const rawCookie = (c.env.KARABAST_COOKIE ?? c.env.KARABAST_COOKE ?? "").trim();
	if (!rawCookie) {
		return c.json(
			{
				success: false,
				configured: false,
				error: "Missing KARABAST_COOKIE in .dev.vars. Set KARABAST_COOKIE=__Secure-next-auth.session-token=<token> to pull your local Karabast stats.",
			},
			400,
		);
	}

	const cookieHeader = formatKarabastCookieHeader(rawCookie);
	const karabastHeaders = {
		"Content-Type": "application/json",
		Accept: "application/json",
		Origin: "https://karabast.net",
		Referer: "https://karabast.net/",
		Cookie: cookieHeader,
		"User-Agent": "MurderOfPorgs-WrappedDev/1.0",
	};

	try {
		const [decksRes, userRes] = await Promise.all([
			fetch("https://api.karabast.net/api/get-decks", {
				method: "POST",
				headers: karabastHeaders,
				body: JSON.stringify({ decks: [] }),
			}),
			fetch("https://api.karabast.net/api/get-user", {
				method: "POST",
				headers: karabastHeaders,
				body: JSON.stringify({}),
			}).catch(() => null),
		]);

		if (decksRes.status === 401 || decksRes.status === 403) {
			const hasSessionCookie = /(?:__Secure-)?next-auth\.session-token=/.test(cookieHeader);
			return c.json(
				{
					success: false,
					configured: true,
					status: decksRes.status,
					error: hasSessionCookie
						? `Karabast rejected the session cookie (HTTP ${decksRes.status}). It may be expired—refresh your __Secure-next-auth.session-token from karabast.net.`
						: `Karabast returned HTTP ${decksRes.status}. next-auth.csrf-token alone is not authenticated—set KARABAST_COOKIE="__Secure-next-auth.session-token=..." in .dev.vars.`,
				},
				decksRes.status,
			);
		}

		if (!decksRes.ok) {
			return c.json(
				{ success: false, configured: true, error: `Karabast get-decks responded with HTTP ${decksRes.status}` },
				502,
			);
		}

		const rawDecks = (await decksRes.json()) as Array<Record<string, unknown>>;
		const decks = Array.isArray(rawDecks) ? rawDecks : [];

		let userProfile: { id?: string; username?: string } | null = null;
		if (userRes && userRes.ok) {
			try {
				const uJson = (await userRes.json()) as { user?: { id?: string; username?: string } };
				if (uJson?.user) {
					userProfile = {
						id: uJson.user.id,
						username: uJson.user.username,
					};
				}
			} catch {
				// Ignore profile parse errors; decks are sufficient
			}
		}

		// Enrich up to 40 decks with per-deck matchup stats while staying under Workers subrequest/connection limits
		const MAX_ENRICHED_DECKS = 40;
		const CONCURRENCY = 4;
		const targets = decks.slice(0, MAX_ENRICHED_DECKS);
		const matchupsByDeckId = new Map<string, unknown[]>();

		for (let i = 0; i < targets.length; i += CONCURRENCY) {
			const batch = targets.slice(i, i + CONCURRENCY);
			const results = await Promise.all(
				batch.map(async (deck) => {
					const deckId = String(deck?.deckID ?? deck?.id ?? "").trim();
					if (!deckId) return null;
					try {
						const res = await fetch(
							`https://api.karabast.net/api/get-deck/${encodeURIComponent(deckId)}`,
							{
								method: "POST",
								headers: karabastHeaders,
								body: JSON.stringify({}),
							},
						);
						if (!res.ok) return null;
						const payload = (await res.json()) as {
							success?: boolean;
							deck?: { stats?: { statsByMatchup?: unknown[] } };
						};
						const matchups = payload?.deck?.stats?.statsByMatchup;
						return Array.isArray(matchups) ? { deckId, matchups } : null;
					} catch {
						return null;
					}
				}),
			);

			for (const item of results) {
				if (item) {
					matchupsByDeckId.set(item.deckId, item.matchups);
				}
			}
		}

		const enrichedDecks = decks.map((deck) => {
			const deckId = String(deck?.deckID ?? deck?.id ?? "");
			const statsByMatchup = matchupsByDeckId.get(deckId);
			if (!statsByMatchup) return deck;
			const baseStats =
				deck.stats && typeof deck.stats === "object"
					? (deck.stats as Record<string, unknown>)
					: { wins: 0, losses: 0, draws: 0 };
			return {
				...deck,
				stats: {
					...baseStats,
					statsByMatchup,
				},
			};
		});

		return c.json({
			success: true,
			configured: true,
			source: "karabast-local",
			fetchedAt: new Date().toISOString(),
			user: userProfile,
			totalDecks: enrichedDecks.length,
			enrichedMatchupDecks: matchupsByDeckId.size,
			decks: enrichedDecks,
		});
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err);
		return c.json(
			{ success: false, configured: true, error: "Failed to connect to Karabast", details: message },
			502,
		);
	}
});

// ── Shared Deck Page ────────────────────────────────────────────────
// `run_worker_first` in wrangler.json sends /deck here instead of straight to the page.
app.get("/deck", async (c) => {
	const page = await c.env.ASSETS.fetch(new Request(new URL("/", c.req.url)));
	const preview = getDeckPreview(c.req.query("d") ?? "", cardCache as unknown as CardCache);
	return page.ok && preview ? addDeckPreviewTags(page, preview, c.req.url) : page;
});

app.all("*", async (c) => {
	return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
