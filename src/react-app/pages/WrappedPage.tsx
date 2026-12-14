import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
	Award,
	BarChart3,
	Bookmark,
	// Calendar,
	ChevronLeft,
	ChevronRight,
	// Clock,
	Copy,
	Download,
	ExternalLink,
	Flame,
	Layers,
	Loader2,
	Pause,
	Play,
	// RefreshCw,
	Skull,
	Sparkles,
	Swords,
	Trophy,
	Upload,
} from "lucide-react";
// import {
// 	Bar,
// 	BarChart,
// 	CartesianGrid,
// 	Cell,
// 	ResponsiveContainer,
// 	Tooltip,
// 	XAxis,
// 	YAxis,
// } from "recharts";
import cardCache from "../../data/card-cache.json";
import type { CardCache } from "../../lib/decks";
import {
	ALLOWED_KARABAST_ORIGINS,
	buildKarabastBookmarklet,
	computeWrappedSummary,
	DEMO_WRAPPED_PAYLOAD,
	type IWrappedInputPayload,
	KARABAST_CONSOLE_SNIPPET,
	type LeaderBaseSortMode,
	parseWrappedInput,
	type ResolvedCardRef,
	sortLeaderBasePairings,
} from "../../lib/wrapped";
import { PageViewMetrics } from "../components/PageViewMetrics";
import { Seo } from "../components/Seo";
import { ASPECT_CONFIG } from "../lib/consts";
import { exportWrappedPosterPng } from "../lib/wrappedExport";

type ViewMode = "stories" | "dashboard";

const SLIDE_META = [
	{ id: "overview", label: "Overview" },
	{ id: "decks", label: "Top Decks" },
	{ id: "pairings", label: "Leaders & Bases" },
	{ id: "matchups", label: "Rivalries" },
	// { id: "clock", label: "Time of Day" },
	// { id: "months", label: "By Month" },
	{ id: "poster", label: "Share Card" },
] as const;

function AspectPill({ aspect }: { aspect: string }) {
	const cfg = ASPECT_CONFIG[aspect];
	return (
		<span
			className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
				cfg?.badge ?? "border-slate-700 bg-slate-900 text-slate-300"
			}`}
		>
			<span className={`h-1.5 w-1.5 rounded-full ${cfg?.dot ?? "bg-slate-400"}`} />
			{cfg?.label ?? aspect}
		</span>
	);
}

function CardThumb({ card, size = "md" }: { card: ResolvedCardRef; size?: "sm" | "md" }) {
	const dims = size === "sm" ? "h-10 w-10" : "h-12 w-12";
	if (!card.imageUrl) {
		return (
			<div
				className={`${dims} flex shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/80 text-[10px] font-bold text-slate-400`}
			>
				{card.name.slice(0, 3).toUpperCase()}
			</div>
		);
	}
	return (
		<img
			src={card.imageUrl}
			alt={card.displayName}
			loading="lazy"
			className={`${dims} shrink-0 rounded-lg border border-slate-700/80 bg-slate-900 object-cover object-top`}
		/>
	);
}

function WinRateBar({ winRate }: { winRate: number }) {
	const colorClass =
		winRate >= 55 ? "bg-emerald-400" : winRate >= 48 ? "bg-cyan-400" : "bg-rose-400";
	return (
		<div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
			<div
				className={`h-full rounded-full transition-all duration-500 ${colorClass}`}
				style={{ width: `${Math.min(100, Math.max(0, winRate))}%` }}
			/>
		</div>
	);
}

export default function WrappedPage() {
	const [payload, setPayload] = useState<IWrappedInputPayload>(DEMO_WRAPPED_PAYLOAD);
	const [viewMode, setViewMode] = useState<ViewMode>("stories");
	const [slideIndex, setSlideIndex] = useState(0);
	const [autoplay, setAutoplay] = useState(false);

	const [pairingSort, setPairingSort] = useState<LeaderBaseSortMode>("played");
	const [minGames, setMinGames] = useState<number>(1);

	const [showImportPanel, setShowImportPanel] = useState(false);
	const [jsonDraft, setJsonDraft] = useState("");
	const [importError, setImportError] = useState<string | null>(null);
	const [localStatus, setLocalStatus] = useState<{ loading: boolean; message: string | null; isError: boolean }>(() => {
		const isBookmarkletFlow =
			typeof window !== "undefined" &&
			new URLSearchParams(window.location.search).get("import") === "bookmarklet";
		return isBookmarkletFlow
			? {
					loading: true,
					message: "Loading your decks from Karabast...",
					isError: false,
				}
			: {
					loading: false,
					message: null,
					isError: false,
				};
	});
	const [copiedSnippet, setCopiedSnippet] = useState(false);
	const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
	const bookmarkletRef = useRef<HTMLAnchorElement | null>(null);

	const bookmarkletUrl = useMemo(() => {
		const origin =
			typeof window !== "undefined" ? window.location.origin : "https://murderofporgs.com";
		return buildKarabastBookmarklet(origin);
	}, []);

	useEffect(() => {
		if (!showImportPanel || !bookmarkletRef.current) return;
		bookmarkletRef.current.setAttribute("href", bookmarkletUrl);
	}, [showImportPanel, bookmarkletUrl]);

	useEffect(() => {
		const isBookmarkletFlow =
			new URLSearchParams(window.location.search).get("import") === "bookmarklet";

		let receivedBookmarkletData = false;
		let timeoutId: number | undefined;

		if (isBookmarkletFlow) {
			timeoutId = window.setTimeout(() => {
				if (!receivedBookmarkletData) {
					setLocalStatus({
						loading: false,
						message:
							"Still waiting for Karabast data. Make sure you are logged into karabast.net and click the 'Karabast -> MoP Wrapped' bookmarklet.",
						isError: true,
					});
				}
			}, 150000);
		}

		const onMessage = (event: MessageEvent) => {
			if (!ALLOWED_KARABAST_ORIGINS.includes(event.origin as (typeof ALLOWED_KARABAST_ORIGINS)[number])) {
				return;
			}
			const data = event.data as { type?: string; payload?: unknown } | null;
			if (!data || data.type !== "MOP_WRAPPED_DATA" || !data.payload) {
				return;
			}
			receivedBookmarkletData = true;
			if (timeoutId !== undefined) {
				window.clearTimeout(timeoutId);
			}
			try {
				const normalized = parseWrappedInput(data.payload);
				setPayload(normalized);
				setSlideIndex(0);
				setShowImportPanel(false);
				setLocalStatus({
					loading: false,
					message: `Imported ${normalized.decks.length} decks directly from Karabast via bookmarklet.`,
					isError: false,
				});
				if (event.source && "postMessage" in event.source) {
					(event.source as Window).postMessage({ type: "MOP_WRAPPED_ACK" }, event.origin);
				}
			} catch (err) {
				setLocalStatus({
					loading: false,
					message: err instanceof Error ? err.message : "Failed to parse bookmarklet payload.",
					isError: true,
				});
			}
		};

		window.addEventListener("message", onMessage);
		if (isBookmarkletFlow && window.opener) {
			try {
				(window.opener as Window).postMessage({ type: "MOP_WRAPPED_READY" }, "*");
			} catch {
				// Ignore cross-window ping errors
			}
		}
		return () => {
			window.removeEventListener("message", onMessage);
			if (timeoutId !== undefined) {
				window.clearTimeout(timeoutId);
			}
		};
	}, []);

	const summary = useMemo(
		() => computeWrappedSummary(payload, (cardCache ?? {}) as CardCache),
		[payload],
	);

	const sortedPairings = useMemo(
		() => sortLeaderBasePairings(summary.leaderBasePairings, pairingSort, minGames),
		[summary.leaderBasePairings, pairingSort, minGames],
	);

	// Autoplay advance in Stories mode
	useEffect(() => {
		if (!autoplay || viewMode !== "stories") return;
		const timer = window.setInterval(() => {
			setSlideIndex((prev) => (prev + 1) % SLIDE_META.length);
		}, 6500);
		return () => window.clearInterval(timer);
	}, [autoplay, viewMode]);

	// Keyboard navigation in Stories mode
	useEffect(() => {
		if (viewMode !== "stories") return;
		const onKeyDown = (e: KeyboardEvent) => {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "TEXTAREA" || tag === "INPUT") return;
			if (e.key === "ArrowRight") {
				setSlideIndex((prev) => Math.min(SLIDE_META.length - 1, prev + 1));
			} else if (e.key === "ArrowLeft") {
				setSlideIndex((prev) => Math.max(0, prev - 1));
			} else if (e.key === " ") {
				e.preventDefault();
				setAutoplay((prev) => !prev);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [viewMode]);

	// async function handlePullLocalKarabast() {
	// 	setLocalStatus({ loading: true, message: "Pulling decks & matchups from local Karabast proxy...", isError: false });
	// 	try {
	// 		const res = await fetch("/api/dev/karabast-wrapped");
	// 		const data = (await res.json()) as {
	// 			success?: boolean;
	// 			error?: string;
	// 			totalDecks?: number;
	// 			enrichedMatchupDecks?: number;
	// 		} & Partial<IWrappedInputPayload>;

	// 		if (!res.ok || !data.success || !Array.isArray(data.decks)) {
	// 			setLocalStatus({
	// 				loading: false,
	// 				message: data.error || `Local proxy returned HTTP ${res.status}`,
	// 				isError: true,
	// 			});
	// 			return;
	// 		}

	// 		setPayload({
	// 			source: data.source || "karabast-local",
	// 			fetchedAt: data.fetchedAt,
	// 			user: data.user ?? null,
	// 			decks: data.decks,
	// 		});
	// 		setSlideIndex(0);
	// 		setShowImportPanel(false);
	// 		setLocalStatus({
	// 			loading: false,
	// 			message: `Loaded ${data.totalDecks ?? data.decks.length} decks (${data.enrichedMatchupDecks ?? 0} with matchup stats) from Karabast.`,
	// 			isError: false,
	// 		});
	// 	} catch (err) {
	// 		setLocalStatus({
	// 			loading: false,
	// 			message: err instanceof Error ? err.message : "Failed to reach /api/dev/karabast-wrapped",
	// 			isError: true,
	// 		});
	// 	}
	// }

	function handleParseJsonInput(rawText: string) {
		setImportError(null);
		try {
			const parsed = JSON.parse(rawText);
			const normalized = parseWrappedInput(parsed);
			setPayload(normalized);
			setSlideIndex(0);
			setShowImportPanel(false);
			setLocalStatus({
				loading: false,
				message: `Loaded ${normalized.decks.length} decks from JSON.`,
				isError: false,
			});
		} catch (err) {
			setImportError(err instanceof Error ? err.message : "Invalid JSON payload.");
		}
	}

	function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
		const file = e.target.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === "string") {
				setJsonDraft(reader.result);
				handleParseJsonInput(reader.result);
			}
		};
		reader.readAsText(file);
	}

	async function handleCopyConsoleSnippet() {
		try {
			await navigator.clipboard.writeText(KARABAST_CONSOLE_SNIPPET);
			setCopiedSnippet(true);
			window.setTimeout(() => setCopiedSnippet(false), 2000);
		} catch {
			// Clipboard API blocked
		}
	}

	async function handleCopyBookmarklet() {
		try {
			await navigator.clipboard.writeText(bookmarkletUrl);
			setCopiedBookmarklet(true);
			window.setTimeout(() => setCopiedBookmarklet(false), 2000);
		} catch {
			// Clipboard API blocked
		}
	}

		// const hourlyPreviewData = useMemo(() => {
		// 	if (summary.hasTimestamps) return summary.hourlyActivity;
		// 	return computeWrappedSummary(DEMO_WRAPPED_PAYLOAD, (cardCache ?? {}) as CardCache).hourlyActivity;
		// }, [summary]);

	// const monthlyPreviewData = useMemo(() => {
	// 	if (summary.hasTimestamps) return summary.monthlyDecks;
	// 	return computeWrappedSummary(DEMO_WRAPPED_PAYLOAD, (cardCache ?? {}) as CardCache).monthlyDecks;
	// }, [summary]);

	const renderSlide = (idx: number) => {
		const slideId = SLIDE_META[idx]?.id;
		switch (slideId) {
			case "overview":
				return (
					<div className="space-y-6 text-left">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div>
								<p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
									Karabast Year in Review
								</p>
								<h3 className="mt-1 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
									{summary.username}
								</h3>
							</div>
							<span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-950/50 px-3 py-1 text-xs font-semibold text-cyan-200">
								<Sparkles className="h-3.5 w-3.5" />
								{summary.sourceLabel === "demo-preview" ? "Sample Preview" : summary.sourceLabel}
							</span>
						</div>

						<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
							<div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
								<div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
									Total Games
								</div>
								<div className="mt-2 text-3xl font-extrabold text-white">{summary.totalGames}</div>
								<div className="mt-1 text-xs text-slate-400">
									across {summary.activeDecks} active decks
								</div>
							</div>

							<div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
								<div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
									Win Ratio
								</div>
								<div className="mt-2 text-3xl font-extrabold text-emerald-400">
									{summary.overallWinRate}%
								</div>
								<div className="mt-1 text-xs text-slate-400">
									{summary.totalWins}W – {summary.totalLosses}L
									{summary.totalDraws > 0 ? ` – ${summary.totalDraws}D` : ""}
								</div>
							</div>

							<div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
								<div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
									Leaders Piloted
								</div>
								<div className="mt-2 text-3xl font-extrabold text-amber-300">
									{summary.uniqueLeaders}
								</div>
								<div className="mt-1 text-xs text-slate-400">
									{summary.uniquePairings} leader+base combos
								</div>
							</div>

							<div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
								<div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
									{summary.longestWinStreak !== null ? "Best Streak" : "Saved Lists"}
								</div>
								<div className="mt-2 flex items-center gap-2 text-3xl font-extrabold text-cyan-300">
									{summary.longestWinStreak !== null ? (
										<>
											<Flame className="h-6 w-6 text-amber-400" />
											{summary.longestWinStreak}
										</>
									) : (
										summary.totalDecks
									)}
								</div>
								<div className="mt-1 text-xs text-slate-400">
									{summary.longestWinStreak !== null
										? "consecutive wins"
										: `${summary.uniqueBases} distinct bases`}
								</div>
							</div>
						</div>

						{summary.aspectStats.length > 0 && (
							<div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-4">
								<div className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
									<span>Aspect Signature</span>
									<span>Games &amp; Win Rate</span>
								</div>
								<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
									{summary.aspectStats.slice(0, 6).map((a) => (
										<div
											key={a.aspect}
											className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2"
										>
											<AspectPill aspect={a.aspect} />
											<div className="text-right text-xs">
												<div className="font-bold text-slate-100">{a.winRate}%</div>
												<div className="text-[11px] text-slate-400">{a.games}g</div>
											</div>
										</div>
									))}
								</div>
							</div>
						)}
					</div>
				);

			case "decks":
				return (
					<div className="space-y-4 text-left">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
									Decks Played Most
								</p>
								<h3 className="mt-1 text-2xl font-extrabold text-white">
									Your Cantina Workhorses
								</h3>
							</div>
							<Layers className="h-6 w-6 text-amber-300" />
						</div>

						{summary.topDecks.length === 0 ? (
							<p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
								No decks with recorded games found in this payload.
							</p>
						) : (
							<div className="space-y-2.5">
								{summary.topDecks.slice(0, 6).map((deck, i) => (
									<div
										key={deck.deckID}
										className="rounded-xl border border-slate-800 bg-slate-900/75 p-3 transition hover:border-slate-700"
									>
										<div className="flex items-center justify-between gap-3">
											<div className="flex min-w-0 items-center gap-3">
												<span className="w-6 shrink-0 text-center text-sm font-black text-slate-500">
													#{i + 1}
												</span>
												<CardThumb card={deck.leader} size="sm" />
												<CardThumb card={deck.base} size="sm" />
												<div className="min-w-0">
													<div className="flex items-center gap-2">
														<span className="truncate font-bold text-white">{deck.name}</span>
														{deck.deckLink && (
															<a
																href={deck.deckLink}
																target="_blank"
																rel="noopener noreferrer"
																className="shrink-0 text-slate-400 hover:text-cyan-300"
																aria-label={`Open ${deck.name} decklist`}
															>
																<ExternalLink className="h-3.5 w-3.5" />
															</a>
														)}
													</div>
													<div className="truncate text-xs text-slate-400">
														{deck.leader.name} &bull; {deck.base.name}
													</div>
												</div>
											</div>
											<div className="shrink-0 text-right">
												<div className="text-sm font-extrabold text-emerald-400">
													{deck.winRate}%
												</div>
												<div className="text-xs text-slate-400">
													{deck.wins}W–{deck.losses}L ({deck.games})
												</div>
											</div>
										</div>
										<div className="mt-2">
											<WinRateBar winRate={deck.winRate} />
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				);

			case "pairings":
				return (
					<div className="space-y-4 text-left">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div>
								<p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
									Leader &amp; Base Matrix
								</p>
								<h3 className="mt-1 text-2xl font-extrabold text-white">
									{pairingSort === "played"
										? "Most Played Pairings"
										: pairingSort === "wins"
											? "Most Total Wins"
											: "Highest Win Rate Pairings"}
								</h3>
							</div>

							<div className="flex flex-wrap items-center gap-2">
								<div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1 text-xs">
									{(
										[
											{ key: "played", label: "Most Played" },
											{ key: "wins", label: "Most Wins" },
											{ key: "winRate", label: "Win %" },
										] as const
									).map((opt) => (
										<button
											key={opt.key}
											type="button"
											onClick={() => setPairingSort(opt.key)}
											className={`rounded-lg px-2.5 py-1 font-semibold transition ${
												pairingSort === opt.key
													? "bg-cyan-500/20 text-cyan-200"
													: "text-slate-400 hover:text-white"
											}`}
										>
											{opt.label}
										</button>
									))}
								</div>

								<select
									aria-label="Minimum games filter"
									value={minGames}
									onChange={(e) => setMinGames(Number(e.target.value))}
									className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200"
								>
									<option value={1}>1+ games</option>
									<option value={5}>5+ games</option>
									<option value={10}>10+ games</option>
									<option value={25}>25+ games</option>
								</select>
							</div>
						</div>

						{sortedPairings.length === 0 ? (
							<p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
								No leader+base pairings match the {minGames}+ games threshold.
							</p>
						) : (
							<div className="space-y-2.5">
								{sortedPairings.slice(0, 6).map((p, i) => (
									<div
										key={p.key}
										className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/75 p-3"
									>
										<div className="flex min-w-0 items-center gap-3">
											<span className="w-6 shrink-0 text-center text-sm font-black text-slate-500">
												#{i + 1}
											</span>
											<CardThumb card={p.leader} size="sm" />
											<CardThumb card={p.base} size="sm" />
											<div className="min-w-0">
												<div className="truncate font-bold text-white">
													{p.leader.name} / {p.base.name}
												</div>
												<div className="mt-1 flex flex-wrap items-center gap-1.5">
													<span className="text-xs text-slate-400">
														{p.deckCount} {p.deckCount === 1 ? "list" : "lists"}
													</span>
													{p.aspects.slice(0, 3).map((asp) => (
														<AspectPill key={asp} aspect={asp} />
													))}
												</div>
											</div>
										</div>
										<div className="shrink-0 text-right">
											<div className="text-sm font-extrabold text-white">
												{p.wins}W – {p.losses}L
												<span className="ml-2 text-emerald-400">({p.winRate}%)</span>
											</div>
											<div className="text-xs text-slate-400">{p.games} total games</div>
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				);

			case "matchups":
				return (
					<div className="space-y-4 text-left">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-xs font-bold uppercase tracking-[0.2em] text-purple-300">
									Opposing Leaders
								</p>
								<h3 className="mt-1 text-2xl font-extrabold text-white">
									Your Best Matchups &amp; Arch-Nemesis
								</h3>
							</div>
							<Swords className="h-6 w-6 text-purple-300" />
						</div>

						{!summary.hasMatchups ? (
							<div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 text-sm text-slate-300">
								<p className="font-semibold text-white">No per-deck matchup breakdown in this JSON yet.</p>
								<p className="mt-1 text-slate-400">
									Karabast&apos;s <code className="text-cyan-300">/api/get-decks</code> strips opponent matchups,
									while <code className="text-cyan-300">/api/get-deck/:deckId</code> includes{" "}
									<code className="text-cyan-300">statsByMatchup</code>. Both the local{" "}
									<code className="text-cyan-300">.dev.vars</code> pull and the browser console snippet fetch{" "}
									<code className="text-cyan-300">get-deck/:deckId</code> automatically.
								</p>
							</div>
						) : (
							<>
								<div className="grid gap-3 sm:grid-cols-2">
									{summary.bestMatchup && (
										<div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/25 p-4">
											<div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
												<Trophy className="h-4 w-4" /> Favorite Prey
											</div>
											<div className="mt-3 flex items-center gap-3">
												<CardThumb card={summary.bestMatchup.opponentLeader} />
												<div>
													<div className="font-bold text-white">
														vs. {summary.bestMatchup.opponentLeader.name}
													</div>
													<div className="text-xs text-slate-300">
														{summary.bestMatchup.opponentBase.name}
													</div>
													<div className="mt-1 text-sm font-extrabold text-emerald-400">
														{summary.bestMatchup.winRate}% ({summary.bestMatchup.wins}W–
														{summary.bestMatchup.losses}L)
													</div>
												</div>
											</div>
										</div>
									)}

									{summary.nemesisMatchup && (
										<div className="rounded-2xl border border-rose-500/30 bg-rose-950/25 p-4">
											<div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-300">
												<Skull className="h-4 w-4" /> Arch-Nemesis
											</div>
											<div className="mt-3 flex items-center gap-3">
												<CardThumb card={summary.nemesisMatchup.opponentLeader} />
												<div>
													<div className="font-bold text-white">
														vs. {summary.nemesisMatchup.opponentLeader.name}
													</div>
													<div className="text-xs text-slate-300">
														{summary.nemesisMatchup.opponentBase.name}
													</div>
													<div className="mt-1 text-sm font-extrabold text-rose-400">
														{summary.nemesisMatchup.winRate}% ({summary.nemesisMatchup.wins}W–
														{summary.nemesisMatchup.losses}L)
													</div>
												</div>
											</div>
										</div>
									)}
								</div>

								<div className="space-y-2">
									{summary.matchups.slice(0, 5).map((m) => (
										<div
											key={m.key}
											className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2"
										>
											<div className="flex min-w-0 items-center gap-2.5">
												<CardThumb card={m.opponentLeader} size="sm" />
												<div className="min-w-0">
													<div className="truncate text-sm font-semibold text-white">
														vs. {m.opponentLeader.name}
													</div>
													<div className="truncate text-xs text-slate-400">
														{m.opponentBase.name}
													</div>
												</div>
											</div>
											<div className="shrink-0 text-right text-xs">
												<span className="font-bold text-slate-100">{m.winRate}%</span>
												<span className="ml-2 text-slate-400">
													{m.wins}–{m.losses} ({m.games}g)
												</span>
											</div>
										</div>
									))}
								</div>
							</>
						)}
					</div>
				);

			// case 4:
			// 	return (
			// 		<div className="space-y-4 text-left">
			// 			<div className="flex flex-wrap items-center justify-between gap-2">
			// 				<div>
			// 					<p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
			// 						The Cantina Clock
			// 					</p>
			// 					<h3 className="mt-1 text-2xl font-extrabold text-white">
			// 						{summary.hasTimestamps && summary.timePersona
			// 							? summary.timePersona.title
			// 							: "Time of Day Played"}
			// 					</h3>
			// 				</div>
			// 				<span
			// 					className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
			// 						summary.hasTimestamps
			// 							? "border-emerald-500/30 bg-emerald-950/40 text-emerald-300"
			// 							: "border-amber-500/30 bg-amber-950/40 text-amber-200"
			// 					}`}
			// 				>
			// 					<Clock className="h-3.5 w-3.5" />
			// 					{summary.hasTimestamps
			// 						? `Peak: ${summary.peakHour?.label}`
			// 						: "Preview (Karabast omits timestamps)"}
			// 				</span>
			// 			</div>

			// 			{summary.hasTimestamps && summary.timePersona ? (
			// 				<p className="text-sm text-slate-300">{summary.timePersona.subtitle}</p>
			// 			) : (
			// 				<p className="text-xs text-amber-200/80">
			// 					Karabast&apos;s database only stores cumulative deck totals without per-match timestamps.
			// 					Showing sample clock data below — connecting SWUStats/SWUBase or a browser extension will light this up with your real hours.
			// 				</p>
			// 			)}

			// 			<div className="h-64 w-full rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
			// 				<ResponsiveContainer width="100%" height="100%">
			// 					<BarChart data={hourlyPreviewData}>
			// 						<CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
			// 						<XAxis
			// 							dataKey="hour"
			// 							stroke="#94a3b8"
			// 							fontSize={11}
			// 							tickFormatter={(h) => `${h}h`}
			// 							interval={2}
			// 						/>
			// 						<YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} width={28} />
			// 						<Tooltip
			// 							contentStyle={{
			// 								backgroundColor: "#0f172a",
			// 								borderColor: "#334155",
			// 								borderRadius: "0.75rem",
			// 								fontSize: "12px",
			// 							}}
			// 							labelFormatter={(h) => `${String(h).padStart(2, "0")}:00`}
			// 						/>
			// 						<Bar dataKey="games" name="Games" radius={[4, 4, 0, 0]}>
			// 							{hourlyPreviewData.map((entry) => (
			// 								<Cell
			// 									key={entry.hour}
			// 									fill={entry.games > 0 ? "#22d3ee" : "#1e293b"}
			// 								/>
			// 							))}
			// 						</Bar>
			// 					</BarChart>
			// 				</ResponsiveContainer>
			// 			</div>
			// 		</div>
			// 	);

			// case 5:
			// 	return (
			// 		<div className="space-y-4 text-left">
			// 			<div className="flex flex-wrap items-center justify-between gap-2">
			// 				<div>
			// 					<p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
			// 						Meta Journey
			// 					</p>
			// 					<h3 className="mt-1 text-2xl font-extrabold text-white">Decks by Month</h3>
			// 				</div>
			// 				<span
			// 					className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
			// 						summary.hasTimestamps
			// 							? "border-emerald-500/30 bg-emerald-950/40 text-emerald-300"
			// 							: "border-amber-500/30 bg-amber-950/40 text-amber-200"
			// 					}`}
			// 				>
			// 					<Calendar className="h-3.5 w-3.5" />
			// 					{summary.hasTimestamps
			// 						? `${summary.monthlyDecks.length} active months`
			// 						: "Preview (needs timestamped logs)"}
			// 				</span>
			// 			</div>

			// 			<div className="grid gap-2.5 sm:grid-cols-2">
			// 				{monthlyPreviewData.map((m) => (
			// 					<div
			// 						key={m.month}
			// 						className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/75 p-3"
			// 					>
			// 						<div className="flex min-w-0 items-center gap-2.5">
			// 							<CardThumb card={m.topLeader} size="sm" />
			// 							<div className="min-w-0">
			// 								<div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
			// 									{m.label}
			// 								</div>
			// 								<div className="truncate text-sm font-bold text-white">
			// 									{m.topDeckName}
			// 								</div>
			// 								<div className="truncate text-xs text-slate-400">
			// 									{m.topLeader.name} / {m.topBase.name}
			// 								</div>
			// 							</div>
			// 						</div>
			// 						<div className="shrink-0 text-right text-xs">
			// 							<div className="font-bold text-emerald-400">{m.winRate}%</div>
			// 							<div className="text-slate-400">{m.games}g</div>
			// 						</div>
			// 					</div>
			// 				))}
			// 			</div>
			// 		</div>
			// 	);

			default:
				return (
					<div className="space-y-5 text-left">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div>
								<p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-400">
									Share Your Recap
								</p>
								<h3 className="mt-1 text-2xl font-extrabold text-white">
									Exportable Wrapped Poster
								</h3>
							</div>
							<Award className="h-6 w-6 text-amber-300" />
						</div>

						<div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-slate-900 via-slate-950 to-purple-950/50 p-5">
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<div className="text-xl font-extrabold text-white">{summary.username}</div>
								<div className="text-xs font-bold uppercase tracking-widest text-cyan-300">
									murderofporgs.com/wrapped
								</div>
							</div>

							<div className="mt-4 grid grid-cols-3 gap-3 text-center">
								<div className="rounded-xl bg-slate-900/80 p-3">
									<div className="text-2xl font-black text-white">{summary.totalGames}</div>
									<div className="text-[11px] uppercase tracking-wider text-slate-400">Games</div>
								</div>
								<div className="rounded-xl bg-slate-900/80 p-3">
									<div className="text-2xl font-black text-emerald-400">
										{summary.overallWinRate}%
									</div>
									<div className="text-[11px] uppercase tracking-wider text-slate-400">Win Rate</div>
								</div>
								<div className="rounded-xl bg-slate-900/80 p-3">
									<div className="text-2xl font-black text-amber-300">
										{summary.uniqueLeaders}
									</div>
									<div className="text-[11px] uppercase tracking-wider text-slate-400">Leaders</div>
								</div>
							</div>

							{summary.leaderBasePairings[0] && (
								<div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm">
									<div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
										#1 Leader + Base Combo
									</div>
									<div className="mt-1 font-bold text-white">
										{summary.leaderBasePairings[0].leader.name} /{" "}
										{summary.leaderBasePairings[0].base.name}{" "}
										<span className="text-emerald-400">
											({summary.leaderBasePairings[0].wins}W–
											{summary.leaderBasePairings[0].losses}L,{" "}
											{summary.leaderBasePairings[0].winRate}%)
										</span>
									</div>
								</div>
							)}
						</div>

						<div className="flex flex-wrap gap-3">
							<button
								type="button"
								onClick={() => exportWrappedPosterPng(summary, "portrait")}
								className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
							>
								<Download className="h-4 w-4" />
								Download Portrait PNG (9:16)
							</button>
							<button
								type="button"
								onClick={() => exportWrappedPosterPng(summary, "landscape")}
								className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition hover:border-slate-500"
							>
								<Download className="h-4 w-4" />
								Download Discord PNG (16:9)
							</button>
						</div>
					</div>
				);
		}
	};

	return (
		<>
			<Seo
				title="Karabast Wrapped"
				description="Spotify Wrapped-style recap for your Star Wars: Unlimited games on Karabast — most played decks, leader+base win ratios, matchups, and shareable cards."
				path="/wrapped"
			/>

			<div className="mx-auto w-full max-w-5xl px-3 pb-12 pt-4 text-left sm:px-6">
				{/* Control Toolbar */}
				<div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<h2 className="flex items-center gap-2 text-xl font-extrabold text-white">
								<BarChart3 className="h-5 w-5 text-cyan-400" />
								Karabast Wrapped
								<span className="rounded-md border border-amber-500/30 bg-amber-950/50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
									Prototype
								</span>
							</h2>
							<p className="mt-0.5 text-xs text-slate-400">
								Load your Karabast decks locally, paste/upload JSON, or browse the sample recap.
							</p>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{/* <button
								type="button"
								onClick={handlePullLocalKarabast}
								disabled={localStatus.loading}
								className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 px-3 py-2 text-xs font-bold text-cyan-200 ring-1 ring-cyan-500/40 transition hover:bg-cyan-500/30 disabled:opacity-50"
							>
								<RefreshCw className={`h-3.5 w-3.5 ${localStatus.loading ? "animate-spin" : ""}`} />
								Pull Local Karabast
							</button> */}

							<button
								type="button"
								onClick={() => setShowImportPanel((v) => !v)}
								className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-slate-500"
							>
								<Upload className="h-3.5 w-3.5" />
								Import JSON
							</button>

							<button
								type="button"
								onClick={() => {
									setPayload(DEMO_WRAPPED_PAYLOAD);
									setSlideIndex(0);
									setLocalStatus({ loading: false, message: null, isError: false });
								}}
								className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:text-white"
							>
								Demo Data
							</button>

							<div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-0.5 text-xs">
								<button
									type="button"
									onClick={() => setViewMode("stories")}
									className={`rounded-lg px-2.5 py-1.5 font-semibold ${
										viewMode === "stories" ? "bg-slate-700 text-white" : "text-slate-400"
									}`}
								>
									Stories
								</button>
								<button
									type="button"
									onClick={() => setViewMode("dashboard")}
									className={`rounded-lg px-2.5 py-1.5 font-semibold ${
										viewMode === "dashboard" ? "bg-slate-700 text-white" : "text-slate-400"
									}`}
								>
									All Cards
								</button>
							</div>
						</div>
					</div>

					{(localStatus.loading || localStatus.message) && (
						<div
							role="status"
							aria-live="polite"
							className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
								localStatus.isError
									? "border-rose-500/40 bg-rose-950/40 text-rose-200"
									: localStatus.loading
										? "border-cyan-500/40 bg-cyan-950/40 text-cyan-200"
										: "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
							}`}
						>
							{localStatus.loading && (
								<Loader2 className="h-4 w-4 shrink-0 animate-spin text-cyan-300" />
							)}
							<span>{localStatus.message ?? "Loading decks from Karabast..."}</span>
						</div>
					)}

					{showImportPanel && (
						<div className="mt-4 space-y-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
							<div className="space-y-2 rounded-xl border border-cyan-500/30 bg-slate-950/70 p-3">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<div>
										<div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
											Option A: 1-Click Bookmarklet (Recommended)
										</div>
										<p className="mt-0.5 text-xs text-slate-400">
											Drag this button to your bookmarks bar, open <code className="text-slate-200">karabast.net</code> while logged in, and click it to pull your decks &amp; matchups automatically.
										</p>
									</div>
									<div className="flex flex-wrap items-center gap-2">
										<a
											ref={bookmarkletRef}
											onClick={(e) => {
												e.preventDefault();
												setLocalStatus({
													loading: false,
													message: "Drag the 'Karabast -> MoP Wrapped' link to your bookmarks bar (or click Copy URL), then click it while on karabast.net.",
													isError: false,
												});
											}}
											draggable
											className="inline-flex cursor-grab items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow transition hover:bg-cyan-400 active:cursor-grabbing"
										>
											<Bookmark className="h-3.5 w-3.5" />
											Karabast &rarr; MoP Wrapped
										</a>
										<button
											type="button"
											onClick={handleCopyBookmarklet}
											className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-cyan-500/50"
										>
											<Copy className="h-3.5 w-3.5" />
											{copiedBookmarklet ? "Copied URL!" : "Copy Bookmarklet URL"}
										</button>
									</div>
								</div>
							</div>

							<div className="flex flex-wrap items-center justify-between gap-2">
								<div className="text-xs font-bold uppercase tracking-wider text-slate-300">
									Option B: Run on karabast.net DevTools Console
								</div>
								<button
									type="button"
									onClick={handleCopyConsoleSnippet}
									className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-cyan-300 hover:border-cyan-500/50"
								>
									<Copy className="h-3.5 w-3.5" />
									{copiedSnippet ? "Copied!" : "Copy Console Snippet"}
								</button>
							</div>

							<div className="text-xs font-bold uppercase tracking-wider text-slate-300">
								Paste Karabast JSON or upload a .json file
							</div>
							<textarea
								value={jsonDraft}
								onChange={(e) => setJsonDraft(e.target.value)}
								rows={4}
								placeholder='Paste output from the console snippet or raw /api/get-decks JSON array [...]'
								className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
							/>
							{importError && <p className="text-xs text-rose-400">{importError}</p>}
							<div className="flex flex-wrap items-center gap-3">
								<button
									type="button"
									onClick={() => handleParseJsonInput(jsonDraft)}
									className="rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
								>
									Load Pasted JSON
								</button>
								<label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500">
									<Upload className="h-3.5 w-3.5" />
									Choose .json File
									<input
										type="file"
										accept=".json,application/json"
										onChange={handleFileUpload}
										className="hidden"
									/>
								</label>
							</div>
						</div>
					)}
				</div>

				{/* Stories Slideshow Mode */}
				{viewMode === "stories" ? (
					<div className="rounded-3xl border border-slate-800 bg-gradient-to-b from-slate-900/95 to-slate-950 p-4 shadow-2xl sm:p-6">
						{/* Rewind-style Story Progress Segments */}
						<div
							className="mb-4 grid gap-1.5"
							style={{ gridTemplateColumns: `repeat(${SLIDE_META.length}, minmax(0, 1fr))` }}
						>
							{SLIDE_META.map((s, idx) => (
								<button
									key={s.id}
									type="button"
									onClick={() => setSlideIndex(idx)}
									aria-label={`Jump to ${s.label}`}
									className="group flex flex-col gap-1 text-left"
								>
									<div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
										<div
											className={`h-full rounded-full transition-all duration-300 ${
												idx < slideIndex
													? "w-full bg-cyan-400"
													: idx === slideIndex
														? "w-full bg-amber-300"
														: "w-0 bg-slate-700"
											}`}
										/>
									</div>
									<span
										className={`hidden truncate text-[10px] font-semibold sm:block ${
											idx === slideIndex ? "text-amber-300" : "text-slate-500 group-hover:text-slate-300"
										}`}
									>
										{s.label}
									</span>
								</button>
							))}
						</div>

						<div className="min-h-[380px] py-2">
							{localStatus.loading ? (
								<div className="flex min-h-[360px] flex-col items-center justify-center gap-3 text-center">
									<Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
									<p className="text-sm font-semibold text-white">
										{localStatus.message ?? "Loading your decks from Karabast..."}
									</p>
									<p className="max-w-sm text-xs text-slate-400">
										Fetching your deck stats and matchups before building your Wrapped recap.
									</p>
								</div>
							) : (
								renderSlide(slideIndex)
							)}
						</div>

						{/* Stories Footer Navigation */}
						<div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
							<div className="flex items-center gap-2">
								<button
									type="button"
									onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
									disabled={slideIndex === 0}
									className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-40"
								>
									<ChevronLeft className="h-4 w-4" /> Prev
								</button>
								<button
									type="button"
									onClick={() =>
										setSlideIndex((i) => Math.min(SLIDE_META.length - 1, i + 1))
									}
									disabled={slideIndex === SLIDE_META.length - 1}
									className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-40"
								>
									Next <ChevronRight className="h-4 w-4" />
								</button>
								<button
									type="button"
									onClick={() => setAutoplay((a) => !a)}
									className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
								>
									{autoplay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
									{autoplay ? "Pause" : "Auto"}
								</button>
							</div>

							<div className="flex items-center gap-3">
								<span className="text-xs font-semibold text-slate-500">
									{slideIndex + 1} / {SLIDE_META.length}
								</span>
								<button
									type="button"
									onClick={() => exportWrappedPosterPng(summary, "portrait")}
									className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-950/40 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900/50"
								>
									<Download className="h-3.5 w-3.5" /> Export PNG
								</button>
							</div>
						</div>
					</div>
				) : (
					/* Dashboard / All Cards Mode */
					<div className="space-y-6">
						{localStatus.loading ? (
							<div className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-800 bg-slate-950/90 p-5 text-center shadow-xl">
								<Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
								<p className="text-sm font-semibold text-white">
									{localStatus.message ?? "Loading your decks from Karabast..."}
								</p>
								<p className="max-w-sm text-xs text-slate-400">
									Fetching your deck stats and matchups before building your Wrapped recap.
								</p>
							</div>
						) : (
							SLIDE_META.map((meta, idx) => (
								<section
									key={meta.id}
									className="rounded-3xl border border-slate-800 bg-slate-950/90 p-5 shadow-xl"
								>
									{renderSlide(idx)}
								</section>
							))
						)}
					</div>
				)}

				<div className="mt-6 text-center">
					<PageViewMetrics route="wrapped" />
				</div>
			</div>
		</>
	);
}
