import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { buildCoachPrompt, buildSynergyPrompt, getCoachCardPool } from "./aiPrompts";
import { type CardCache, type RawDeck, parseMetaDeck } from "./decks";
import { analyzeDeck, findCardData } from "./deckGrader";
import { buildMetaStats } from "./metaStats";
import { filterLegalSynergyPool } from "./synergyFinder";

const cache = cardCache as CardCache;
const saved = metaDecks as Record<string, RawDeck>;
const metaStats = buildMetaStats(saved, cache);
const deck = parseMetaDeck(Object.values(saved)[0], cache);
const aspects = [...new Set([...deck.leader.aspects, ...deck.base.aspects])];

describe("buildCoachPrompt", () => {
  it("includes the deck facts, every card with its text, and a pool of playable cards", () => {
    const analysis = analyzeDeck(
      deck.main, aspects, cache, {}, deck.base, deck.side, deck.leader, metaStats
    );
    const params = { deck, aspects, analysis, cardCache: cache, metaStats, format: "premier" as const };
    const prompt = buildCoachPrompt(params);
    expect(prompt).toContain(`recent Premier top 8 decks: ${analysis.provenPercent}%`);
    for (const card of deck.main) expect(prompt).toContain(card.name);
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);

    const pool = getCoachCardPool(params);
    expect(pool).toHaveLength(80);
    expect(pool.every((c) => c.aspects.every((a) => aspects.includes(a)))).toBe(true);
    const fullPlaysets = new Set(deck.main.filter((c) => c.count >= 3).map((c) => c.id));
    expect(pool.some((c) => fullPlaysets.has(c.id))).toBe(false);
  });
});

describe("buildSynergyPrompt", () => {
  it("gives the target curve and the pool with tournament use", () => {
    const leader = { ...findCardData(deck.leader.id, cache), id: deck.leader.id };
    const baseColor = deck.base.aspects[0];
    const candidates = filterLegalSynergyPool({
      cardCache: cache, leader, baseAspect: baseColor, format: "premier", metaStats, maxCandidates: 450,
    });
    const prompt = buildSynergyPrompt({
      leader, baseColor, baseOptions: {}, format: "premier", candidates, metaStats,
    });
    expect(prompt).toContain("top 8 decks with this leader");
    expect(prompt).toContain(`${candidates[0].id} | ${candidates[0].name}`);
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);
  });
});
