import { type CardCache, getCardImageUrl, normalizeCardId } from "./decks";

export interface IKarabastMatchupStat {
	leaderId: string;
	leaderMelee?: string;
	baseId: string;
	baseMelee?: string;
	wins: number;
	losses: number;
	draws: number;
}

export interface IKarabastDeckStats {
	wins: number;
	losses: number;
	draws: number;
	statsByMatchup?: IKarabastMatchupStat[];
}

export interface IKarabastDeck {
	deckID?: string;
	id?: string;
	name: string;
	favourite?: boolean;
	deckLink?: string;
	deckLinkID?: string;
	source?: string;
	leader: { id: string };
	secondLeader?: { id: string };
	base: { id: string };
	stats?: IKarabastDeckStats;
}

export interface IWrappedMatchEvent {
	playedAt: string; // ISO timestamp
	deckID?: string;
	deckName?: string;
	leaderId: string;
	baseId: string;
	opponentLeaderId?: string;
	result: "win" | "loss" | "draw";
}

export interface IWrappedInputPayload {
	source?: string;
	fetchedAt?: string;
	user?: {
		id?: string;
		username?: string;
	} | null;
	decks: IKarabastDeck[];
	matches?: IWrappedMatchEvent[];
}

export interface ResolvedCardRef {
	id: string;
	name: string;
	subtitle?: string;
	displayName: string;
	aspects: string[];
	set: string;
	imageUrl: string | null;
}

export interface WrappedDeckStat {
	deckID: string;
	name: string;
	leader: ResolvedCardRef;
	secondLeader?: ResolvedCardRef;
	base: ResolvedCardRef;
	aspects: string[];
	wins: number;
	losses: number;
	draws: number;
	games: number;
	winRate: number;
	deckLink?: string;
	source?: string;
	favourite: boolean;
	matchupCount: number;
}

export interface LeaderBaseStat {
	key: string;
	leader: ResolvedCardRef;
	secondLeader?: ResolvedCardRef;
	base: ResolvedCardRef;
	aspects: string[];
	wins: number;
	losses: number;
	draws: number;
	games: number;
	winRate: number;
	deckCount: number;
	deckNames: string[];
}

export interface MatchupStat {
	key: string;
	opponentLeader: ResolvedCardRef;
	opponentBase: ResolvedCardRef;
	wins: number;
	losses: number;
	draws: number;
	games: number;
	winRate: number;
}

export interface AspectStat {
	aspect: string;
	games: number;
	wins: number;
	losses: number;
	draws: number;
	winRate: number;
}

export interface HourlyActivityStat {
	hour: number;
	label: string;
	games: number;
	wins: number;
	losses: number;
	winRate: number;
}

export interface MonthlyDeckStat {
	month: string; // YYYY-MM
	label: string; // e.g. "Aug 2026"
	games: number;
	wins: number;
	losses: number;
	winRate: number;
	topDeckName: string;
	topLeader: ResolvedCardRef;
	topBase: ResolvedCardRef;
	topDeckGames: number;
}

export interface WrappedSummary {
	username: string;
	sourceLabel: string;
	fetchedAt?: string;
	totalDecks: number;
	activeDecks: number;
	totalGames: number;
	totalWins: number;
	totalLosses: number;
	totalDraws: number;
	overallWinRate: number;
	uniqueLeaders: number;
	uniqueBases: number;
	uniquePairings: number;
	hasMatchups: boolean;
	hasTimestamps: boolean;
	longestWinStreak: number | null;
	peakHour: HourlyActivityStat | null;
	timePersona: { title: string; subtitle: string } | null;
	topDecks: WrappedDeckStat[];
	leaderBasePairings: LeaderBaseStat[];
	leaderStats: Array<{
		leader: ResolvedCardRef;
		wins: number;
		losses: number;
		draws: number;
		games: number;
		winRate: number;
		deckCount: number;
	}>;
	aspectStats: AspectStat[];
	matchups: MatchupStat[];
	bestMatchup: MatchupStat | null;
	nemesisMatchup: MatchupStat | null;
	hourlyActivity: HourlyActivityStat[];
	monthlyDecks: MonthlyDeckStat[];
}

export type LeaderBaseSortMode = "played" | "wins" | "winRate";

const SYNTHETIC_BASE_RE = /^(\d+)hp-([a-z]+)(?:-([a-z]+))?-base$/i;

function titleCase(word: string): string {
	return word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word;
}

export function resolveWrappedCard(
	rawId: string | undefined | null,
	cardCache: CardCache,
	meleeFallback?: string,
): ResolvedCardRef {
	const raw = String(rawId ?? "").trim();
	const normalized = normalizeCardId(raw);
	const cached = (normalized ? cardCache[normalized] : undefined) ?? (raw ? cardCache[raw] : undefined);

	if (cached) {
		const name = String(cached.name ?? cached.Name ?? normalized ?? raw);
		const subtitle = cached.subtitle ? String(cached.subtitle) : undefined;
		const aspects = Array.isArray(cached.aspects) ? cached.aspects.map(String) : [];
		const set = String(cached.set ?? (normalized.split("_")[0] || ""));
		return {
			id: normalized || raw,
			name,
			subtitle,
			displayName: subtitle ? `${name}, ${subtitle}` : name,
			aspects,
			set,
			imageUrl: getCardImageUrl(cached, { id: normalized || raw }),
		};
	}

	const syntheticMatch = raw.match(SYNTHETIC_BASE_RE);
	if (syntheticMatch) {
		const [, hp, aspectRaw, variantRaw] = syntheticMatch;
		const aspect = titleCase(aspectRaw);
		const variantLabel =
			variantRaw === "force"
				? "Force Base"
				: variantRaw === "aspectpenalty"
					? "Aspect-Penalty Base"
					: "Base";
		const name = `${hp} HP ${aspect} ${variantLabel}`;
		return {
			id: raw,
			name,
			displayName: name,
			aspects: [aspect],
			set: "",
			imageUrl: null,
		};
	}

	if (meleeFallback) {
		const [titlePart, subPart] = meleeFallback.split("|").map((s) => s.trim());
		return {
			id: normalized || raw || "UNKNOWN",
			name: titlePart || raw || "Unknown Card",
			subtitle: subPart || undefined,
			displayName: subPart ? `${titlePart}, ${subPart}` : titlePart || raw || "Unknown Card",
			aspects: [],
			set: normalized.includes("_") ? normalized.split("_")[0] : "",
			imageUrl: normalized && normalized.includes("_") ? getCardImageUrl(null, { id: normalized }) : null,
		};
	}

	const fallbackName = normalized || raw || "Unknown Card";
	return {
		id: fallbackName,
		name: fallbackName,
		displayName: fallbackName,
		aspects: [],
		set: normalized.includes("_") ? normalized.split("_")[0] : "",
		imageUrl: normalized && normalized.includes("_") ? getCardImageUrl(null, { id: normalized }) : null,
	};
}

export function calcWinRate(wins: number, games: number): number {
	if (games <= 0) return 0;
	return Math.round((wins / games) * 1000) / 10;
}

export function parseWrappedInput(raw: unknown): IWrappedInputPayload {
	if (Array.isArray(raw)) {
		return {
			source: "json-upload",
			decks: raw as IKarabastDeck[],
		};
	}
	if (raw && typeof raw === "object") {
		const obj = raw as Record<string, unknown>;
		if (Array.isArray(obj.decks)) {
			return {
				source: typeof obj.source === "string" ? obj.source : "json-upload",
				fetchedAt: typeof obj.fetchedAt === "string" ? obj.fetchedAt : undefined,
				user:
					obj.user && typeof obj.user === "object"
						? (obj.user as { id?: string; username?: string })
						: null,
				decks: obj.decks as IKarabastDeck[],
				matches: Array.isArray(obj.matches) ? (obj.matches as IWrappedMatchEvent[]) : undefined,
			};
		}
		if (obj.deck && typeof obj.deck === "object") {
			return {
				source: "single-deck",
				decks: [obj.deck as IKarabastDeck],
			};
		}
	}
	throw new Error("Expected a Karabast get-decks JSON array or a { decks: [...] } payload.");
}

function deriveTimePersona(peakHour: number): { title: string; subtitle: string } {
	if (peakHour >= 22 || peakHour < 4) {
		return {
			title: "Cantina Night Owl",
			subtitle: "You queue up when the Outer Rim goes quiet.",
		};
	}
	if (peakHour >= 4 && peakHour < 10) {
		return {
			title: "Twin-Suns Early Bird",
			subtitle: "Opening hands before most players finish caf.",
		};
	}
	if (peakHour >= 10 && peakHour < 17) {
		return {
			title: "Midday Tactician",
			subtitle: "Steady daytime reps and sharp curve tuning.",
		};
	}
	return {
		title: "Prime-Time Duelist",
		subtitle: "Peak evening queues when the lobbies are hottest.",
	};
}

export function sortLeaderBasePairings(
	pairings: LeaderBaseStat[],
	mode: LeaderBaseSortMode,
	minGames = 1,
): LeaderBaseStat[] {
	const filtered = pairings.filter((p) => p.games >= minGames);
	return [...filtered].sort((a, b) => {
		if (mode === "wins") {
			return b.wins - a.wins || b.winRate - a.winRate || b.games - a.games;
		}
		if (mode === "winRate") {
			return b.winRate - a.winRate || b.wins - a.wins || b.games - a.games;
		}
		return b.games - a.games || b.wins - a.wins;
	});
}

function formatMonthLabel(ym: string): string {
	const m = ym.match(/^(\d{4})-(\d{2})$/);
	if (!m) return ym;
	const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
	return date.toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function computeWrappedSummary(
	input: IWrappedInputPayload,
	cardCache: CardCache,
): WrappedSummary {
	const decks: WrappedDeckStat[] = (input.decks || []).map((rawDeck, idx) => {
		const leader = resolveWrappedCard(rawDeck.leader?.id, cardCache);
		const secondLeader = rawDeck.secondLeader?.id
			? resolveWrappedCard(rawDeck.secondLeader.id, cardCache)
			: undefined;
		const base = resolveWrappedCard(rawDeck.base?.id, cardCache);

		const aspectSet = new Set<string>([
			...leader.aspects,
			...(secondLeader?.aspects ?? []),
			...base.aspects,
		]);

		const wins = Math.max(0, Number(rawDeck.stats?.wins ?? 0));
		const losses = Math.max(0, Number(rawDeck.stats?.losses ?? 0));
		const draws = Math.max(0, Number(rawDeck.stats?.draws ?? 0));
		const games = wins + losses + draws;

		return {
			deckID: String(rawDeck.deckID ?? rawDeck.id ?? `deck-${idx}`),
			name: rawDeck.name || `${leader.name} / ${base.name}`,
			leader,
			secondLeader,
			base,
			aspects: Array.from(aspectSet),
			wins,
			losses,
			draws,
			games,
			winRate: calcWinRate(wins, games),
			deckLink: rawDeck.deckLink,
			source: rawDeck.source,
			favourite: Boolean(rawDeck.favourite),
			matchupCount: Array.isArray(rawDeck.stats?.statsByMatchup)
				? rawDeck.stats!.statsByMatchup!.length
				: 0,
		};
	});

	const totalWins = decks.reduce((sum, d) => sum + d.wins, 0);
	const totalLosses = decks.reduce((sum, d) => sum + d.losses, 0);
	const totalDraws = decks.reduce((sum, d) => sum + d.draws, 0);
	const totalGames = totalWins + totalLosses + totalDraws;
	const activeDecks = decks.filter((d) => d.games > 0).length;

	const topDecks = [...decks].sort(
		(a, b) => b.games - a.games || b.wins - a.wins || b.winRate - a.winRate,
	);

	// Aggregate Leader + Base pairings across multiple decklists
	const pairingMap = new Map<string, LeaderBaseStat>();
	for (const deck of decks) {
		const leaderIds = deck.secondLeader
			? [deck.leader.id, deck.secondLeader.id].sort().join("+")
			: deck.leader.id;
		const key = `${leaderIds}::${deck.base.id}`;
		const existing = pairingMap.get(key);
		if (existing) {
			existing.wins += deck.wins;
			existing.losses += deck.losses;
			existing.draws += deck.draws;
			existing.games += deck.games;
			existing.winRate = calcWinRate(existing.wins, existing.games);
			existing.deckCount += 1;
			if (!existing.deckNames.includes(deck.name)) {
				existing.deckNames.push(deck.name);
			}
		} else {
			pairingMap.set(key, {
				key,
				leader: deck.leader,
				secondLeader: deck.secondLeader,
				base: deck.base,
				aspects: deck.aspects,
				wins: deck.wins,
				losses: deck.losses,
				draws: deck.draws,
				games: deck.games,
				winRate: deck.winRate,
				deckCount: 1,
				deckNames: [deck.name],
			});
		}
	}
	const leaderBasePairings = sortLeaderBasePairings(Array.from(pairingMap.values()), "played", 1);

	// Aggregate by Leader
	const leaderMap = new Map<
		string,
		{
			leader: ResolvedCardRef;
			wins: number;
			losses: number;
			draws: number;
			games: number;
			winRate: number;
			deckCount: number;
		}
	>();
	for (const deck of decks) {
		const existing = leaderMap.get(deck.leader.id);
		if (existing) {
			existing.wins += deck.wins;
			existing.losses += deck.losses;
			existing.draws += deck.draws;
			existing.games += deck.games;
			existing.winRate = calcWinRate(existing.wins, existing.games);
			existing.deckCount += 1;
		} else {
			leaderMap.set(deck.leader.id, {
				leader: deck.leader,
				wins: deck.wins,
				losses: deck.losses,
				draws: deck.draws,
				games: deck.games,
				winRate: deck.winRate,
				deckCount: 1,
			});
		}
	}
	const leaderStats = Array.from(leaderMap.values()).sort(
		(a, b) => b.games - a.games || b.wins - a.wins,
	);

	// Aggregate by Aspect (weighted by games played)
	const aspectMap = new Map<string, AspectStat>();
	for (const deck of decks) {
		if (deck.games === 0) continue;
		for (const aspect of deck.aspects) {
			const existing = aspectMap.get(aspect);
			if (existing) {
				existing.games += deck.games;
				existing.wins += deck.wins;
				existing.losses += deck.losses;
				existing.draws += deck.draws;
				existing.winRate = calcWinRate(existing.wins, existing.games);
			} else {
				aspectMap.set(aspect, {
					aspect,
					games: deck.games,
					wins: deck.wins,
					losses: deck.losses,
					draws: deck.draws,
					winRate: calcWinRate(deck.wins, deck.games),
				});
			}
		}
	}
	const aspectStats = Array.from(aspectMap.values()).sort(
		(a, b) => b.games - a.games || b.winRate - a.winRate,
	);

	// Aggregate opponent matchups across all decks (from get-deck/:deckId)
	const matchupMap = new Map<string, MatchupStat>();
	for (const rawDeck of input.decks || []) {
		const list = rawDeck.stats?.statsByMatchup;
		if (!Array.isArray(list)) continue;
		for (const m of list) {
			const opponentLeader = resolveWrappedCard(m.leaderId, cardCache, m.leaderMelee);
			const opponentBase = resolveWrappedCard(m.baseId, cardCache, m.baseMelee);
			const key = `${opponentLeader.id}::${opponentBase.id}`;
			const wins = Math.max(0, Number(m.wins ?? 0));
			const losses = Math.max(0, Number(m.losses ?? 0));
			const draws = Math.max(0, Number(m.draws ?? 0));
			const games = wins + losses + draws;
			if (games === 0) continue;

			const existing = matchupMap.get(key);
			if (existing) {
				existing.wins += wins;
				existing.losses += losses;
				existing.draws += draws;
				existing.games += games;
				existing.winRate = calcWinRate(existing.wins, existing.games);
			} else {
				matchupMap.set(key, {
					key,
					opponentLeader,
					opponentBase,
					wins,
					losses,
					draws,
					games,
					winRate: calcWinRate(wins, games),
				});
			}
		}
	}
	const matchups = Array.from(matchupMap.values()).sort(
		(a, b) => b.games - a.games || b.winRate - a.winRate,
	);
	const meaningfulMatchups = matchups.filter((m) => m.games >= 3);
	const matchupPool = meaningfulMatchups.length > 0 ? meaningfulMatchups : matchups;
	const bestMatchup =
		matchupPool.length > 0
			? [...matchupPool].sort((a, b) => b.winRate - a.winRate || b.games - a.games)[0]
			: null;
	const nemesisMatchup =
		matchupPool.length > 0
			? [...matchupPool].sort((a, b) => a.winRate - b.winRate || b.games - a.games)[0]
			: null;

	// Optional timestamped matches (Time of Day + Decks by Month + Streak)
	const validMatches = (input.matches ?? [])
		.filter((m) => Boolean(m?.playedAt) && Number.isFinite(Date.parse(m.playedAt)))
		.sort((a, b) => Date.parse(a.playedAt) - Date.parse(b.playedAt));

	const hasTimestamps = validMatches.length > 0;
	const hourlyBuckets: HourlyActivityStat[] = Array.from({ length: 24 }, (_, hour) => ({
		hour,
		label: `${String(hour).padStart(2, "0")}:00`,
		games: 0,
		wins: 0,
		losses: 0,
		winRate: 0,
	}));

	let longestWinStreak: number | null = hasTimestamps ? 0 : null;
	let currentStreak = 0;

	const monthMap = new Map<
		string,
		{
			games: number;
			wins: number;
			losses: number;
			deckCounts: Map<string, { name: string; leaderId: string; baseId: string; games: number }>;
		}
	>();

	for (const match of validMatches) {
		const dt = new Date(match.playedAt);
		const hour = dt.getHours();
		const bucket = hourlyBuckets[hour];
		bucket.games += 1;
		if (match.result === "win") {
			bucket.wins += 1;
			currentStreak += 1;
			if (longestWinStreak !== null && currentStreak > longestWinStreak) {
				longestWinStreak = currentStreak;
			}
		} else {
			if (match.result === "loss") bucket.losses += 1;
			currentStreak = 0;
		}
		bucket.winRate = calcWinRate(bucket.wins, bucket.games);

		const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
		let monthEntry = monthMap.get(ym);
		if (!monthEntry) {
			monthEntry = { games: 0, wins: 0, losses: 0, deckCounts: new Map() };
			monthMap.set(ym, monthEntry);
		}
		monthEntry.games += 1;
		if (match.result === "win") monthEntry.wins += 1;
		if (match.result === "loss") monthEntry.losses += 1;

		const deckKey = match.deckID || `${match.leaderId}::${match.baseId}`;
		const existingDeck = monthEntry.deckCounts.get(deckKey);
		if (existingDeck) {
			existingDeck.games += 1;
		} else {
			monthEntry.deckCounts.set(deckKey, {
				name: match.deckName || `${resolveWrappedCard(match.leaderId, cardCache).name}`,
				leaderId: match.leaderId,
				baseId: match.baseId,
				games: 1,
			});
		}
	}

	const peakHour = hasTimestamps
		? [...hourlyBuckets].sort((a, b) => b.games - a.games || b.wins - a.wins)[0]
		: null;
	const timePersona = peakHour && peakHour.games > 0 ? deriveTimePersona(peakHour.hour) : null;

	const monthlyDecks: MonthlyDeckStat[] = Array.from(monthMap.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([month, info]) => {
			const top = Array.from(info.deckCounts.values()).sort((a, b) => b.games - a.games)[0];
			return {
				month,
				label: formatMonthLabel(month),
				games: info.games,
				wins: info.wins,
				losses: info.losses,
				winRate: calcWinRate(info.wins, info.games),
				topDeckName: top?.name ?? "Unknown",
				topLeader: resolveWrappedCard(top?.leaderId, cardCache),
				topBase: resolveWrappedCard(top?.baseId, cardCache),
				topDeckGames: top?.games ?? 0,
			};
		});

	const baseSet = new Set(decks.map((d) => d.base.id).filter(Boolean));

	return {
		username: input.user?.username || "Karabast Pilot",
		sourceLabel: input.source || "karabast",
		fetchedAt: input.fetchedAt,
		totalDecks: decks.length,
		activeDecks,
		totalGames,
		totalWins,
		totalLosses,
		totalDraws,
		overallWinRate: calcWinRate(totalWins, totalGames),
		uniqueLeaders: leaderMap.size,
		uniqueBases: baseSet.size,
		uniquePairings: pairingMap.size,
		hasMatchups: matchups.length > 0,
		hasTimestamps,
		longestWinStreak,
		peakHour,
		timePersona,
		topDecks,
		leaderBasePairings,
		leaderStats,
		aspectStats,
		matchups,
		bestMatchup,
		nemesisMatchup,
		hourlyActivity: hourlyBuckets,
		monthlyDecks,
	};
}

export const KARABAST_CONSOLE_SNIPPET = `(async () => {
  const h = { "Content-Type": "application/json", Accept: "application/json" };
  const opts = (b) => ({ method: "POST", credentials: "include", headers: h, body: JSON.stringify(b) });
  const [userRes, decksRes] = await Promise.all([
    fetch("https://api.karabast.net/api/get-user", opts({})),
    fetch("https://api.karabast.net/api/get-decks", opts({ decks: [] })),
  ]);
  if (!decksRes.ok) throw new Error("Make sure you are logged into karabast.net (" + decksRes.status + ")");
  const userJson = userRes.ok ? await userRes.json() : {};
  const decks = await decksRes.json();
  for (const d of decks) {
    const id = d.deckID || d.id;
    if (!id) continue;
    const r = await fetch("https://api.karabast.net/api/get-deck/" + encodeURIComponent(id), opts({}));
    if (r.ok) {
      const j = await r.json();
      if (j?.deck?.stats?.statsByMatchup) d.stats = { ...(d.stats || {}), statsByMatchup: j.deck.stats.statsByMatchup };
    }
  }
  const payload = { source: "karabast-browser", fetchedAt: new Date().toISOString(), user: { username: userJson?.user?.username }, decks };
  const text = JSON.stringify(payload, null, 2);
  if (typeof copy === "function") copy(text);
  else await navigator.clipboard.writeText(text);
  console.log("Copied Karabast Wrapped JSON for " + decks.length + " decks!");
})();`;

export const ALLOWED_KARABAST_ORIGINS = [
	"https://karabast.net",
	"https://www.karabast.net",
] as const;

export function buildKarabastBookmarklet(targetOrigin: string): string {
	const safeOrigin = /^https?:\/\/[^/\s"']+$/i.test(targetOrigin.trim())
		? targetOrigin.trim().replace(/\/+$/, "")
		: "https://murderofporgs.com";

	const code = `(() => {
  if (!/(^|\\.)karabast\\.net$/i.test(location.hostname)) {
    alert("Open karabast.net while logged in, then click this bookmarklet.");
    return;
  }
  const targetOrigin = ${JSON.stringify(safeOrigin)};
  const win = window.open(targetOrigin + "/wrapped?import=bookmarklet", "mopWrapped");
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#0f172a;color:#f8fafc;border:1px solid #22d3ee;border-radius:12px;padding:12px 16px;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.5);max-width:320px;";
  box.textContent = "MoP Wrapped: Reading your Karabast decks...";
  document.body.appendChild(box);
  const cleanup = (ms) => setTimeout(() => box.remove(), ms);
  (async () => {
    try {
      const h = { "Content-Type": "application/json", Accept: "application/json" };
      const opts = (b) => ({ method: "POST", credentials: "include", headers: h, body: JSON.stringify(b) });
      const [userRes, decksRes] = await Promise.all([
        fetch("https://api.karabast.net/api/get-user", opts({})),
        fetch("https://api.karabast.net/api/get-decks", opts({ decks: [] })),
      ]);
      if (decksRes.status === 401 || decksRes.status === 403) {
        box.textContent = "MoP Wrapped: Please sign in to karabast.net first.";
        cleanup(5000);
        return;
      }
      if (!decksRes.ok) throw new Error("HTTP " + decksRes.status);
      const userJson = userRes.ok ? await userRes.json() : {};
      const decks = await decksRes.json();
      for (let i = 0; i < decks.length; i++) {
        const d = decks[i];
        const id = d.deckID || d.id;
        if (!id) continue;
        box.textContent = "MoP Wrapped: Loading matchups (" + (i + 1) + "/" + decks.length + ")...";
        const r = await fetch("https://api.karabast.net/api/get-deck/" + encodeURIComponent(id), opts({}));
        if (r.ok) {
          const j = await r.json();
          if (j && j.deck && j.deck.stats && j.deck.stats.statsByMatchup) {
            d.stats = Object.assign({}, d.stats || {}, { statsByMatchup: j.deck.stats.statsByMatchup });
          }
        }
      }
      const payload = {
        source: "karabast-bookmarklet",
        fetchedAt: new Date().toISOString(),
        user: { username: userJson && userJson.user ? userJson.user.username : undefined },
        decks: decks,
      };
      let delivered = false;
      const send = () => {
        if (win && !win.closed && !delivered) {
          win.postMessage({ type: "MOP_WRAPPED_DATA", payload: payload }, targetOrigin);
        }
      };
      const onMsg = (ev) => {
        if (ev.origin !== targetOrigin || !ev.data) return;
        if (ev.data.type === "MOP_WRAPPED_READY") send();
        if (ev.data.type === "MOP_WRAPPED_ACK") {
          delivered = true;
          window.removeEventListener("message", onMsg);
          clearInterval(timer);
          box.textContent = "MoP Wrapped: Sent " + decks.length + " decks!";
          cleanup(3500);
        }
      };
      window.addEventListener("message", onMsg);
      const timer = setInterval(send, 300);
      send();
      setTimeout(() => {
        if (delivered) return;
        clearInterval(timer);
        window.removeEventListener("message", onMsg);
        const json = JSON.stringify(payload, null, 2);
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "karabast-wrapped.json";
        box.textContent = win ? "MoP Wrapped: Export ready — upload JSON if tab did not auto-import." : "MoP Wrapped: Popup blocked — ";
        a.textContent = "Download JSON";
        a.style.cssText = "color:#22d3ee;text-decoration:underline;margin-left:6px;";
        box.appendChild(a);
        cleanup(15000);
      }, 15000);
    } catch (err) {
      box.textContent = "MoP Wrapped error: " + (err && err.message ? err.message : String(err));
      cleanup(6000);
    }
  })();
})();`;

	return "javascript:" + encodeURIComponent(code.replace(/\s+/g, " ").trim());
}

export const DEMO_WRAPPED_PAYLOAD: IWrappedInputPayload = {
	source: "demo-preview",
	fetchedAt: "2026-12-05T07:00:00.000Z",
	user: { username: "MoP_Demo_Pilot" },
	decks: [
		{
			deckID: "demo-vader-1",
			name: "Vader Yellow",
			leader: { id: "JTL_006" },
			base: { id: "ASH_025" },
			source: "SWUDB",
			deckLink: "https://swudb.com/deck/xUWvaJKj",
			stats: {
				wins: 52,
				losses: 45,
				draws: 0,
				statsByMatchup: [
					{ leaderId: "ASH_011", baseId: "30hp-cunning-base", wins: 9, losses: 5, draws: 0 },
					{ leaderId: "JTL_012", baseId: "30hp-command-base", wins: 11, losses: 6, draws: 0 },
					{ leaderId: "JTL_009", baseId: "JTL_031", wins: 5, losses: 10, draws: 0 },
					{ leaderId: "SHD_011", baseId: "30hp-vigilance-base", wins: 8, losses: 4, draws: 0 },
				],
			},
		},
		{
			deckID: "demo-vader-2",
			name: "2026 Galactic Championship - 3rd Place",
			leader: { id: "JTL_006" },
			base: { id: "ASH_025" },
			source: "SWUDB",
			stats: {
				wins: 50,
				losses: 56,
				draws: 0,
				statsByMatchup: [
					{ leaderId: "JTL_006", baseId: "30hp-cunning-base", wins: 12, losses: 11, draws: 0 },
					{ leaderId: "JTL_009", baseId: "JTL_031", wins: 4, losses: 9, draws: 0 },
				],
			},
		},
		{
			deckID: "demo-vader-hmw",
			name: "Darth Vader Yellow - PQ Wroclaw",
			leader: { id: "JTL_006" },
			base: { id: "HMW_031" },
			source: "SWUCompetitiveHub",
			stats: {
				wins: 41,
				losses: 34,
				draws: 0,
				statsByMatchup: [
					{ leaderId: "ASH_011", baseId: "30hp-cunning-base", wins: 7, losses: 3, draws: 0 },
				],
			},
		},
		{
			deckID: "demo-cad",
			name: "Cad Yellow - Less Discard",
			leader: { id: "ASH_011" },
			base: { id: "ASH_025" },
			source: "SWUDB",
			stats: {
				wins: 10,
				losses: 13,
				draws: 0,
			},
		},
		{
			deckID: "demo-boba",
			name: "Boba Lake Country",
			leader: { id: "JTL_009" },
			base: { id: "JTL_031" },
			source: "SWUDB",
			stats: {
				wins: 4,
				losses: 10,
				draws: 0,
			},
		},
		{
			deckID: "demo-luke",
			name: "Luke Data Vault",
			leader: { id: "JTL_012" },
			base: { id: "JTL_024" },
			source: "SWUDB",
			stats: {
				wins: 3,
				losses: 4,
				draws: 0,
			},
		},
	],
	matches: [
		{ playedAt: "2026-07-18T21:15:00Z", deckName: "Boba Lake Country", leaderId: "JTL_009", baseId: "JTL_031", result: "win" },
		{ playedAt: "2026-07-22T22:05:00Z", deckName: "Boba Lake Country", leaderId: "JTL_009", baseId: "JTL_031", result: "loss" },
		{ playedAt: "2026-08-04T20:30:00Z", deckName: "2026 Galactic Championship - 3rd Place", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-08-04T21:10:00Z", deckName: "2026 Galactic Championship - 3rd Place", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-08-19T23:40:00Z", deckName: "2026 Galactic Championship - 3rd Place", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-09-09T19:45:00Z", deckName: "Vader Yellow", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-09-14T22:20:00Z", deckName: "Vader Yellow", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-09-21T21:55:00Z", deckName: "Vader Yellow", leaderId: "JTL_006", baseId: "ASH_025", result: "loss" },
		{ playedAt: "2026-10-12T22:10:00Z", deckName: "Darth Vader Yellow - PQ Wroclaw", leaderId: "JTL_006", baseId: "HMW_031", result: "win" },
		{ playedAt: "2026-10-18T20:15:00Z", deckName: "Darth Vader Yellow - PQ Wroclaw", leaderId: "JTL_006", baseId: "HMW_031", result: "win" },
		{ playedAt: "2026-11-05T21:30:00Z", deckName: "Cad Yellow - Less Discard", leaderId: "ASH_011", baseId: "ASH_025", result: "win" },
		{ playedAt: "2026-11-14T23:05:00Z", deckName: "Darth Vader Yellow - PQ Wroclaw", leaderId: "JTL_006", baseId: "HMW_031", result: "win" },
	],
};
