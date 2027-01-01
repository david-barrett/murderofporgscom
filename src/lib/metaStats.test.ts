import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { type CardCache, type RawDeck, parseMetaDeck } from "./decks";
import { analyzeDeck, findCardData } from "./deckGrader";
import { getCardKey, hasPremierPrinting } from "./legality";
import { buildMetaStats, getDeckProfile, getProvenPercent } from "./metaStats";
import {
  buildHeuristicSynergies,
  buildSynergyDeck,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getLeadersFromCache,
  pickLegalBase,
} from "./synergyFinder";

const cache = cardCache as CardCache;
const saved = metaDecks as Record<string, RawDeck>;
const stats = buildMetaStats(saved, cache);

describe("saved meta decks", () => {
  it("only use cards in the card cache", () => {
    const ids = Object.values(saved).flatMap((d) =>
      [d.leader, d.base, ...d.deck, ...d.sideboard].map((c) => c.id as string)
    );
    expect(ids.filter((id) => !findCardData(id, cache))).toEqual([]);
  });

  it("are all valid and legal in Premier", () => {
    const problems = Object.values(saved).flatMap((raw) => {
      const d = parseMetaDeck(raw, cache);
      const aspects = [...d.leader.aspects, ...d.base.aspects];
      const result = analyzeDeck(d.main, aspects, cache, {}, d.base, d.side, d.leader);
      return [result.invalidReason, ...result.premierIssues].filter(Boolean);
    });
    expect(problems).toEqual([]);
  });
});

describe("buildMetaStats", () => {
  it("needs enough decks before it measures tournament use", () => {
    const main = parseMetaDeck(Object.values(saved)[0], cache).main;
    expect(getProvenPercent(main, stats)).toBe(100);
    const few = buildMetaStats(Object.fromEntries(Object.entries(saved).slice(0, 5)), cache);
    expect(getProvenPercent(main, few)).toBeNull();
  });

  it("falls back to similar colours for a leader with no results", () => {
    const unknown = { name: "Nobody", aspects: ["Command", "Villainy"] };
    const profile = getDeckProfile(stats, unknown, "Aggression", 50);
    expect(profile?.sameLeader).toBe(false);
    expect(profile?.sampleSize).toBeGreaterThan(0);
  });
});

describe("hasPremierPrinting", () => {
  it("accepts a rotated printing of a reprinted card, and compares subtitles", () => {
    const local: CardCache = {
      SOR_172: { name: "Open Fire", type: "Event", set: "SOR" },
      HMW_900: { name: "Open Fire", type: "Event", set: "HMW" },
      SOR_010: { name: "Darth Vader", subtitle: "Old", type: "Unit", set: "SOR" },
      HMW_901: { name: "Darth Vader", subtitle: "New", type: "Unit", set: "HMW" },
    };
    expect(hasPremierPrinting(local.SOR_172, local)).toBe(true);
    expect(hasPremierPrinting(local.SOR_010, local)).toBe(false);
  });
});

describe("building from meta decks", () => {
  const leader = filterLeadersByFormat(getLeadersFromCache(cache), "premier").find((l) =>
    stats.decks.some((d) => d.leaderKey === getCardKey(l))
  )!;

  it("makes a legal 50-card deck with a base that fits it", () => {
    const shared = { leader, baseAspect: "Any", metaStats: stats };
    const pool = filterLegalSynergyPool({ ...shared, cardCache: cache, format: "premier" });
    const picks = buildHeuristicSynergies({ ...shared, format: "premier", candidates: pool });
    const built = buildSynergyDeck({
      ...shared,
      ...picks,
      legalPool: pool,
      leaderAspects: leader.aspects,
    });
    const baseId = pickLegalBase({
      cardCache: cache,
      baseColor: built.chosenBaseColor,
      format: "premier",
      leader,
      metaStats: stats,
    });
    const deck = parseMetaDeck(
      { leader: { id: leader.id }, base: { id: baseId }, deck: built.cards, sideboard: built.sideboard },
      cache
    );
    expect(deck.base.aspects).toContain(built.chosenBaseColor);
    const aspects = [...leader.aspects, ...deck.base.aspects];
    const result = analyzeDeck(
      deck.main, aspects, cache, {}, deck.base, deck.side, deck.leader, stats
    );
    expect(built.totalCards).toBe(50);
    expect(result.premierIssues).toEqual([]);
    expect(result.outOfAspect).toBe(0);
    expect(result.invalidReason).toBeNull();
    expect(result.provenPercent).toBeGreaterThan(80);
  });

  it("moves cards for the chosen base options up the list", () => {
    const countDroids = (baseTrait?: string) =>
      filterLegalSynergyPool({
        cardCache: cache,
        leader,
        baseAspect: "Any",
        baseOptions: { baseTrait },
        format: "premier",
        metaStats: stats,
      })
        .slice(0, 20)
        .filter((c) => c.traits.includes("DROID")).length;
    expect(countDroids("DROID")).toBeGreaterThanOrEqual(countDroids() + 8);
  });
});
