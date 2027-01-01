import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { buildCoachPrompt, buildSynergyPrompt, getCoachCardPool } from "./aiPrompts";
import { type CardCache, type RawDeck, parseMetaDeck } from "./decks";
import { analyzeDeck, findCardData } from "./deckGrader";
import { buildMetaStats } from "./metaStats";
import { filterLegalSynergyPool, getBaseOptions } from "./synergyFinder";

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
    expect(buildCoachPrompt({ ...params, deck: { ...deck, builtByAi: true } })).toBe(prompt);
    expect(prompt).toContain(`recent Premier top 8 decks: ${analysis.provenPercent}%`);
    for (const card of deck.main) expect(prompt).toContain(card.name);
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);
    // If this wording changes, raise COACH_PROMPT_VERSION.
    expect(prompt).toContain(
      "- cardComments: one entry for every card in the main deck and sideboard. In one sentence of up to 20 words, say what the card does for this deck, or why it is out of place. Be specific to this deck and its leader, and don't just repeat the card text.\n"
    );
    expect(prompt).toContain(
      "- Base every claim on the card text given here. Don't rely on memory for what a card does.\n"
    );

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
    const bases = getBaseOptions({
      cardCache: cache, leader, baseColor, format: "premier", metaStats, pool: candidates,
    });
    const prompt = buildSynergyPrompt({
      leader, baseColor, baseOptions: {}, format: "premier", candidates, bases, metaStats,
    });
    for (const base of bases) expect(prompt).toContain(`${base.id} | ${base.name}`);
    expect(prompt).toContain("top 8 decks with this leader");
    expect(prompt).toContain(
      "- reason: In one sentence of up to 20 words, say why you picked the card and how it works with the leader. Be specific to this deck and its leader, and don't just repeat the card text.\n"
    );
    expect(prompt).toContain(`${candidates[0].id} | ${candidates[0].name}`);
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);
  });
});
