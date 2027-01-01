import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { buildCoachPrompt, buildSynergyPrompt, getCoachCardPool, getSynergySchema } from "./aiPrompts";
import { type CardCache, type RawDeck, parseMetaDeck } from "./decks";
import { analyzeDeck, findCardData } from "./deckGrader";
import { buildMetaStats } from "./metaStats";
import { BASE_ASPECTS, filterLegalSynergyPool, getBaseOptions, groupSynergyPool, readSynergyOptions } from "./synergyFinder";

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

function getPrompt(raw: Parameters<typeof readSynergyOptions>[0], leaderId = deck.leader.id) {
  const leader = { ...findCardData(leaderId, cache), id: leaderId };
  const options = readSynergyOptions(raw);
  const shared = { cardCache: cache, leader, format: "premier" as const, metaStats };
  const legal = filterLegalSynergyPool({ ...shared, baseAspect: options.baseAspect, baseOptions: options });
  const bases = getBaseOptions({ ...shared, ...options, baseColor: options.baseAspect, pool: legal });
  const aspects = options.baseAspect === "Any" ? BASE_ASPECTS : [options.baseAspect];
  const pool = groupSynergyPool(legal, (leader as { aspects?: string[] }).aspects ?? [], aspects);
  const prompt = buildSynergyPrompt({ leader, options, aspects, format: "premier", pool, bases, metaStats });
  return { prompt, bases, pool };
}

describe("buildSynergyPrompt", () => {
  it("lets the AI choose everything, with each card listed once", () => {
    const { prompt, bases, pool } = getPrompt({}, "HMW_014");
    for (const aspect of ["Aggression", "Command", "Cunning", "Vigilance"]) {
      expect(prompt).toContain(`### Only with a base of ${aspect}`);
    }
    expect(bases.map((b) => b.name)).toContain("Lake Country");
    expect(prompt).toContain("### Only as a splash");
    // Each base is listed under its own aspect, and the reply can only use those
    const { enum: allowed } = getSynergySchema(bases).properties.recommendedBase.properties.id;
    for (const aspect of BASE_ASPECTS) {
      const group = prompt.split(`### If baseAspect is ${aspect}\n`)[1].split("\n\n")[0].split("\n");
      const listed = group.map((row) => row.split(" | ")[0]);
      expect(listed.length).toBeGreaterThan(0);
      expect(listed).toEqual(bases.filter((b) => b.aspect === aspect).map((b) => b.id));
      expect(allowed).toEqual(expect.arrayContaining(listed));
    }
    expect(prompt).toContain("With this leader, ");
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);
    const ids = [...pool.shared, ...pool.byAspect.flatMap((g) => g.cards), ...pool.splash].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps to a set aspect in AI mode, and to manual options", () => {
    const set = getPrompt({ aiMode: true, baseAspect: "Cunning" }, "HMW_014");
    expect(set.pool.byAspect).toEqual([]);
    expect(set.pool.splash.length).toBeGreaterThan(0);
    expect(set.bases.every((b) => b.aspect === "Cunning")).toBe(true);
    expect(set.prompt).toContain('"Cunning". This is settled.');

    const manual = getPrompt({ aiMode: false, baseAspect: "Command", baseTrait: "EWOK" }, "HMW_014");
    expect(manual.pool.splash).toEqual([]);
    expect(manual.bases.some((b) => /aspect penalt|the force is with you/i.test(b.text))).toBe(false);
    expect(manual.prompt).toContain("Don't splash");
    expect(manual.prompt).toContain("The player wants the EWOK trait to matter.");
    expect(manual.prompt).not.toMatch(/undefined|NaN|\[object/);
  });

  it("gives the target curve and the pool with tournament use", () => {
    const { prompt, bases, pool } = getPrompt({ baseAspect: deck.base.aspects[0], useForce: true });
    const candidates = pool.shared;
    for (const base of bases) expect(prompt).toContain(`${base.id} | ${base.name}`);
    expect(prompt).toContain("top 8 decks with this leader");
    expect(prompt).toContain(
      "- reason: In one sentence of up to 20 words, say why you picked the card and how it works with the leader. Be specific to this deck and its leader, and don't just repeat the card text.\n"
    );
    expect(prompt).toContain(`${candidates[0].id} | ${candidates[0].name}`);
    expect(prompt).not.toMatch(/undefined|NaN|\[object/);
  });
});
