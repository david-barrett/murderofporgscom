import type { AiFeedback } from "./lib/aiFeedback";

type LangfuseEnv = {
	LANGFUSE_PUBLIC_KEY?: string;
	LANGFUSE_SECRET_KEY?: string;
	LANGFUSE_BASE_URL?: string;
};

/**
 * Label on every trace and score, so that local test runs can be told apart.
 * Set by the build, so a deployed Worker always sends "production".
 */
const LANGFUSE_ENVIRONMENT = import.meta.env.DEV ? "development" : "production";

/** Base URL and login for Langfuse, or null if its keys aren't set. */
function getLangfuseConfig(env: LangfuseEnv): { baseUrl: string; authorization: string } | null {
	if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return null;
	return {
		baseUrl: (env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com").replace(/\/+$/, ""),
		authorization: `Basic ${btoa(`${env.LANGFUSE_PUBLIC_KEY}:${env.LANGFUSE_SECRET_KEY}`)}`,
	};
}

export function isLangfuseConfigured(env: LangfuseEnv): boolean {
	return getLangfuseConfig(env) !== null;
}

/** Attach a user's rating to the trace of the AI answer. Returns whether it was saved. */
export async function sendLangfuseFeedback(env: LangfuseEnv, feedback: AiFeedback): Promise<boolean> {
	const langfuse = getLangfuseConfig(env);
	if (!langfuse) return false;

	const name = feedback.builtDeck ? "built-deck-feedback" : "user-feedback";
	const res = await fetch(`${langfuse.baseUrl}/api/public/scores`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: langfuse.authorization,
		},
		signal: AbortSignal.timeout(8000),
		body: JSON.stringify([
			{
				// The same visitor's later rating or comment replaces their earlier one.
				id: `${name}-${feedback.traceId}-${feedback.visitorId}`,
				traceId: feedback.traceId,
				name,
				value: feedback.rating === "good" ? 1 : 0,
				dataType: "BOOLEAN",
				environment: LANGFUSE_ENVIRONMENT,
				...(feedback.comment ? { comment: feedback.comment } : {}),
				...(feedback.builtDeck ? { metadata: { deck: feedback.builtDeck } } : {}),
			},
		]),
	});
	// Langfuse answers 207 when it rejects a score.
	const saved = res.ok && res.status !== 207;
	if (!saved) {
		const errBody = await res.text().catch(() => "");
		console.warn(`Langfuse feedback failed (${res.status}): ${errBody}`);
	}
	return saved;
}

export function generateHexId(bytes: number): string {
	const arr = new Uint8Array(bytes);
	crypto.getRandomValues(arr);
	return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

type OtlpAnyValue =
	| { stringValue: string }
	| { intValue: string | number }
	| { boolValue: boolean };

function toOtlpAttribute(key: string, value: unknown): { key: string; value: OtlpAnyValue } | null {
	if (value === undefined || value === null) return null;
	if (typeof value === "boolean") {
		return { key, value: { boolValue: value } };
	}
	if (typeof value === "number" && Number.isFinite(value)) {
		return Number.isInteger(value)
			? { key, value: { intValue: String(value) } }
			: { key, value: { stringValue: String(value) } };
	}
	const str = typeof value === "string" ? value : JSON.stringify(value);
	return { key, value: { stringValue: str } };
}

function isoToUnixNanoString(iso: string): string {
	const ms = Date.parse(iso);
	const safeMs = Number.isFinite(ms) ? ms : Date.now();
	return (BigInt(safeMs) * 1_000_000n).toString();
}

async function sendLangfuseGeneration(
	env: LangfuseEnv,
	payload: {
		traceId: string; // 32-char hex string (16 bytes)
		name: string;
		model: string;
		input: unknown;
		output: unknown;
		startTime: string;
		endTime: string;
		level?: "DEFAULT" | "WARNING" | "ERROR";
		statusMessage?: string;
		usage?: { input?: number; output?: number };
		metadata?: Record<string, unknown>;
	},
): Promise<void> {
	const langfuse = getLangfuseConfig(env);
	if (!langfuse) return;

	const spanId = generateHexId(8);

	const rawAttributes: Array<{ key: string; value: OtlpAnyValue } | null> = [
		toOtlpAttribute("langfuse.environment", LANGFUSE_ENVIRONMENT),
		toOtlpAttribute("langfuse.trace.name", payload.name),
		toOtlpAttribute("langfuse.observation.type", "generation"),
		toOtlpAttribute("gen_ai.request.model", payload.model),
		toOtlpAttribute("langfuse.observation.input", payload.input),
		toOtlpAttribute("langfuse.observation.output", payload.output),
		toOtlpAttribute("gen_ai.usage.input_tokens", payload.usage?.input),
		toOtlpAttribute("gen_ai.usage.output_tokens", payload.usage?.output),
		toOtlpAttribute("langfuse.observation.level", payload.level ?? "DEFAULT"),
	];

	if (payload.statusMessage) {
		rawAttributes.push(toOtlpAttribute("langfuse.observation.status_message", payload.statusMessage));
	}

	if (payload.metadata) {
		for (const [k, v] of Object.entries(payload.metadata)) {
			rawAttributes.push(toOtlpAttribute(`langfuse.trace.metadata.${k}`, v));
		}
	}

	const attributes = rawAttributes.filter(
		(attr): attr is { key: string; value: OtlpAnyValue } => attr !== null,
	);

	const otlpBody = {
		resourceSpans: [
			{
				resource: {
					attributes: [
						{ key: "service.name", value: { stringValue: "murderofporgs-worker" } },
					],
				},
				scopeSpans: [
					{
						scope: { name: "coach-worker-tracer", version: "1.0.0" },
						spans: [
							{
								traceId: payload.traceId,
								spanId,
								name: payload.name,
								kind: 3, // SPAN_KIND_CLIENT
								startTimeUnixNano: isoToUnixNanoString(payload.startTime),
								endTimeUnixNano: isoToUnixNanoString(payload.endTime),
								attributes,
								status:
									payload.level === "ERROR"
										? { code: 2, message: payload.statusMessage || "Error" }
										: { code: 1 },
							},
						],
					},
				],
			},
		],
	};

	const res = await fetch(`${langfuse.baseUrl}/api/public/otel/v1/traces`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: langfuse.authorization,
			"x-langfuse-ingestion-version": "4",
		},
		body: JSON.stringify(otlpBody),
	});

	if (!res.ok) {
		const errBody = await res.text().catch(() => "");
		console.warn(`Langfuse OTLP ingest failed (${res.status}): ${errBody}`);
	}
}

export type GeminiAttemptResult = {
	text: string;
	errorText: string;
	status?: number;
};

function extractInteractionText(data: any): string {
	if (typeof data?.text === "string" && data.text) return data.text;

	if (Array.isArray(data?.outputs)) {
		for (const out of data.outputs) {
			if (typeof out?.text === "string" && out.text) return out.text;
		}
	}

	const step = Array.isArray(data?.steps)
		? data.steps.find((s: any) => s?.type === "model_output")
		: undefined;
	const textPart = Array.isArray(step?.content)
		? step.content.find((part: any) => part?.type === "text" || typeof part?.text === "string")
		: undefined;

	return typeof textPart?.text === "string" ? textPart.text : "";
}

export async function callGeminiWithTrace(opts: {
	c: any;
	traceId: string;
	name: string;
	model: string;
	prompt: string;
	apiKey: string;
	mode: "interactions" | "generateContent";
	timeoutMs?: number;
	/** The reply structure to enforce. Only generateContent uses it. */
	responseSchema?: Record<string, unknown>;
	temperature?: number;
	metadata?: Record<string, unknown>;
}): Promise<GeminiAttemptResult> {
	const { c, traceId, name, model, prompt, apiKey, mode, timeoutMs = 15000, responseSchema, temperature = 0.3, metadata } = opts;
	const startTime = new Date().toISOString();

	let text = "";
	let errorText = "";
	let status: number | undefined;
	let level: "DEFAULT" | "WARNING" | "ERROR" = "DEFAULT";
	let statusMessage: string | undefined;
	let usage: { input?: number; output?: number } | undefined;
	let rawOutput: unknown = null;

	try {
		if (mode === "interactions") {
			const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-goog-api-key": apiKey,
				},
				signal: AbortSignal.timeout(timeoutMs),
				body: JSON.stringify({ model, input: prompt }),
			});
			status = res.status;

			if (res.ok) {
				const data = (await res.json()) as any;
				rawOutput = data;
				text = extractInteractionText(data);
				usage = {
					input: data.usage?.inputTokens ?? data.usageMetadata?.promptTokenCount,
					output: data.usage?.outputTokens ?? data.usageMetadata?.candidatesTokenCount,
				};
			} else {
				errorText = await res.text();
				level = "ERROR";
				statusMessage = `HTTP ${res.status}: ${errorText}`;
				rawOutput = errorText;
			}
		} else {
			const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

			const res = await fetch(geminiUrl, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-goog-api-key": apiKey,
				},
				signal: AbortSignal.timeout(timeoutMs),
				body: JSON.stringify({
					contents: [{ role: "user", parts: [{ text: prompt }] }],
					generationConfig: {
						temperature,
						responseMimeType: "application/json",
						...(responseSchema ? { responseSchema } : {}),
					},
				}),
			});
			status = res.status;

			if (res.ok) {
				const data = (await res.json()) as any;
				rawOutput = data;
				const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
				if (typeof candidateText === "string") text = candidateText;
				usage = {
					input: data.usageMetadata?.promptTokenCount,
					output: data.usageMetadata?.candidatesTokenCount,
				};
			} else {
				errorText = await res.text();
				level = "ERROR";
				statusMessage = `HTTP ${res.status}: ${errorText}`;
				rawOutput = errorText;
			}
		}
	} catch (err: any) {
		errorText = err?.message || `Gemini ${mode} request failed`;
		level = "ERROR";
		statusMessage = errorText;
		rawOutput = errorText;
	}

	const endTime = new Date().toISOString();
	const traceTask = sendLangfuseGeneration(c.env, {
		traceId,
		name,
		model,
		input: prompt,
		output: text || rawOutput,
		startTime,
		endTime,
		level,
		statusMessage,
		usage,
		metadata: { mode, ...(metadata ?? {}) },
	}).catch((err) => console.error("Langfuse background task failed:", err));

	if (c.executionCtx?.waitUntil) {
		c.executionCtx.waitUntil(traceTask);
	} else {
		await traceTask;
	}

	return { text, errorText, status };
}