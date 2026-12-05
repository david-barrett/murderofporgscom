import { describe, expect, it } from "vitest";
import { type CardCache } from "./decks";
import {
	buildKarabastBookmarklet,
	computeWrappedSummary,
	parseWrappedInput,
	resolveWrappedCard,
	sortLeaderBasePairings,
} from "./wrapped";

const testCache: CardCache = {
	JTL_006: {
		name: "Darth Vader",
		subtitle: "Victor Squadron Leader",
		set: "JTL",
		number: "006",
		aspects: ["Command", "Villainy"],
		imageUrl: "https://example.com/jtl_006.png",
	},
	ASH_011: {
		name: "Cad Bane",
		subtitle: "He Who Needs No Introduction",
		set: "ASH",
		number: "011",
		aspects: ["Cunning", "Villainy"],
		imageUrl: "https://example.com/ash_011.png",
	},
	ASH_025: {
		name: "Data Vault",
		set: "ASH",
		number: "025",
		aspects: ["Command"],
		imageUrl: "https://example.com/ash_025.png",
	},
	HMW_031: {
		name: "Naboo Royal Palace",
		set: "HMW",
		number: "031",
		aspects: ["Cunning"],
		imageUrl: "https://example.com/hmw_031.png",
	},
};

describe("wrapped utilities", () => {
	it("parses raw get-decks arrays and wrapped payloads", () => {
		const rawArr = [{ name: "Test", leader: { id: "JTL_006" }, base: { id: "ASH_025" } }];
		expect(parseWrappedInput(rawArr).decks).toHaveLength(1);
		expect(parseWrappedInput({ user: { username: "MoP" }, decks: rawArr }).user?.username).toBe("MoP");
		expect(() => parseWrappedInput({ invalid: true })).toThrow();
	});

	it("resolves synthetic Karabast base IDs cleanly", () => {
		const c = resolveWrappedCard("30hp-cunning-base", testCache);
		expect(c.name).toBe("30 HP Cunning Base");
		expect(c.aspects).toEqual(["Cunning"]);

		const force = resolveWrappedCard("28hp-aggression-force-base", testCache);
		expect(force.name).toBe("28 HP Aggression Force Base");
		expect(force.aspects).toEqual(["Aggression"]);
	});

	it("aggregates leader+base pairings across decks and sorts by played, wins, and winRate", () => {
		const summary = computeWrappedSummary(
			{
				user: { username: "MoP_David" },
				decks: [
					{
						deckID: "d1",
						name: "Vader 1",
						leader: { id: "JTL_006" },
						base: { id: "ASH_025" },
						stats: {
							wins: 52,
							losses: 45,
							draws: 0,
							statsByMatchup: [
								{ leaderId: "ASH_011", baseId: "30hp-cunning-base", wins: 8, losses: 2, draws: 0 },
							],
						},
					},
					{
						deckID: "d2",
						name: "Vader 2",
						leader: { id: "JTL_006" },
						base: { id: "ASH_025" },
						stats: {
							wins: 50,
							losses: 56,
							draws: 0,
							statsByMatchup: [
								{ leaderId: "ASH_011", baseId: "30hp-cunning-base", wins: 2, losses: 1, draws: 0 },
								{ leaderId: "JTL_009", baseId: "JTL_031", wins: 1, losses: 5, draws: 0 },
							],
						},
					},
					{
						deckID: "d3",
						name: "Cad Yellow",
						leader: { id: "ASH_011" },
						base: { id: "HMW_031" },
						stats: { wins: 4, losses: 0, draws: 0 },
					},
				],
			},
			testCache,
		);

		expect(summary.totalGames).toBe(207);
		expect(summary.totalWins).toBe(106);
		expect(summary.leaderBasePairings).toHaveLength(2);

		const vaderPairing = summary.leaderBasePairings[0];
		expect(vaderPairing.games).toBe(203);
		expect(vaderPairing.wins).toBe(102);
		expect(vaderPairing.deckCount).toBe(2);

		// With minGames = 1, 100% win rate Cad takes #1 in winRate sort; with minGames = 10 it drops out
		expect(sortLeaderBasePairings(summary.leaderBasePairings, "winRate", 1)[0].leader.id).toBe("ASH_011");
		expect(sortLeaderBasePairings(summary.leaderBasePairings, "winRate", 10)).toHaveLength(1);

		// Matchups aggregated across decks
		expect(summary.hasMatchups).toBe(true);
		expect(summary.bestMatchup?.opponentLeader.id).toBe("ASH_011");
		expect(summary.bestMatchup?.wins).toBe(10);
		expect(summary.nemesisMatchup?.opponentLeader.id).toBe("JTL_009");
		expect(summary.hasTimestamps).toBe(false);
	});

	it("computes hourly clock, monthly top decks, and win streaks from timestamped matches", () => {
		const summary = computeWrappedSummary(
			{
				decks: [],
				matches: [
					{ playedAt: "2026-08-01T22:10:00Z", deckName: "Deck A", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
					{ playedAt: "2026-08-02T22:45:00Z", deckName: "Deck A", leaderId: "JTL_006", baseId: "ASH_025", result: "win" },
					{ playedAt: "2026-09-05T14:00:00Z", deckName: "Deck B", leaderId: "ASH_011", baseId: "HMW_031", result: "loss" },
				],
			},
			testCache,
		);

		expect(summary.hasTimestamps).toBe(true);
		expect(summary.longestWinStreak).toBe(2);
		expect(summary.monthlyDecks).toHaveLength(2);
		expect(summary.monthlyDecks[0].topDeckName).toBe("Deck A");
		expect(summary.monthlyDecks[1].topDeckName).toBe("Deck B");
	});

	it("builds a valid javascript: bookmarklet targeting the current origin", () => {
		const url = buildKarabastBookmarklet("https://murderofporgs.com/");
		expect(url.startsWith("javascript:")).toBe(true);
		const decoded = decodeURIComponent(url.slice("javascript:".length));
		expect(decoded).toContain("https://murderofporgs.com");
		expect(decoded).toContain("https://api.karabast.net/api/get-decks");
		expect(decoded).toContain("MOP_WRAPPED_DATA");

		const fallback = buildKarabastBookmarklet("javascript:evil()");
		expect(decodeURIComponent(fallback)).toContain("https://murderofporgs.com");
	});
});
