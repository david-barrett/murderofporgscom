import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { decodeDeckLinkToken, encodeDeckLinkToken } from "./deckProto";
import { type CardCache, parseSWUDBDeck } from "./decks";
import { buildMetaStats } from "./metaStats";
import {
  buildHeuristicSynergies,
  buildSynergyDeck,
  describeLinkedDeck,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getBasePlanetsFromCache,
  getLeadersFromCache,
  hasNextPremierPool,
  getBaseOptions,
  pickLegalBase,
} from "./synergyFinder";

const sampleCache: CardCache = {
  LAW_001: {
    name: "The Warrior",
    subtitle: "Master of Ambush",
    type: "Leader",
    set: "LAW",
    number: "001",
    aspects: ["Heroism"],
    traits: ["MANDALORIAN"],
    text: "Action: Give a friendly unit Ambush for this phase.",
    back_text: "Ambush. On Attack: Ready another unit with Ambush.",
  },
  LAW_050: {
    name: "Nimble Swoop",
    type: "Unit",
    cost: 2,
    arena: "Ground",
    set: "LAW",
    number: "050",
    aspects: ["Cunning", "Heroism"],
    traits: ["REBEL"],
    text: "Ambush. When Played: Deal 1 damage.",
  },
  LAW_060: {
    name: "Heavy Tank",
    type: "Unit",
    cost: 5,
    arena: "Ground",
    set: "LAW",
    number: "060",
    aspects: ["Aggression"],
    traits: ["VEHICLE"],
    text: "Overwhelm.",
  },
  SOR_059: {
    name: "2-1B Surgical Droid",
    type: "Unit",
    cost: 1,
    arena: "Ground",
    set: "SOR",
    number: "059",
    aspects: ["Vigilance"],
    traits: ["DROID"],
    text: "On Attack: Heal 2 damage.",
  },
  ASH_018: {
    name: "Cad Bane, Still Faster than You",
    type: "Unit",
    cost: 4,
    arena: "Ground",
    set: "ASH",
    number: "018",
    aspects: ["Cunning"],
    traits: ["UNDERWORLD"],
    text: "Ambush.",
  },
};

describe("getLeadersFromCache", () => {
  it("extracts only Leader cards with front and back image URLs", () => {
    const leaders = getLeadersFromCache(sampleCache);
    expect(leaders).toHaveLength(1);
    expect(leaders[0].id).toBe("LAW_001");
    expect(leaders[0].imageUrl).toBe(
      "https://api.swu-db.com/cards/law/001?format=image"
    );
    expect(leaders[0].backImageUrl).toBe(
      "https://api.swu-db.com/cards/law/001?format=image&face=back"
    );
  });
});

describe("filterLeadersByFormat", () => {
  it("filters leaders by single_set, premier rotation/bans, and eternal", () => {
    const leaders = getLeadersFromCache({
      ...sampleCache,
      SOR_015: {
        name: "Boba Fett",
        type: "Leader",
        set: "SOR",
        number: "015",
        aspects: ["Cunning", "Villainy"],
      },
    });

    expect(filterLeadersByFormat(leaders, "single_set", "LAW").map((l) => l.id)).toEqual(["LAW_001"]);
    expect(filterLeadersByFormat(leaders, "premier").map((l) => l.id)).toEqual(["LAW_001"]);
    expect(filterLeadersByFormat(leaders, "eternal").map((l) => l.id)).toEqual(["SOR_015", "LAW_001"]);
  });
});

describe("filterLegalSynergyPool", () => {
  const warrior = getLeadersFromCache(sampleCache)[0];

  it("filters by single_set and baseAspect, prioritizing Ambush synergy", () => {
    const pool = filterLegalSynergyPool({
      cardCache: sampleCache,
      leader: warrior,
      baseAspect: "Cunning",
      format: "single_set",
      selectedSet: "LAW",
    });

    expect(pool.map((c) => c.id)).toEqual(["LAW_050"]);
    expect(pool[0].relevanceScore).toBeGreaterThan(0);
  });

  it("excludes rotated sets and Premier-banned cards in premier mode", () => {
    const pool = filterLegalSynergyPool({
      cardCache: sampleCache,
      leader: warrior,
      baseAspect: "Any",
      format: "premier",
    });

    const ids = pool.map((c) => c.id);
    expect(ids).toContain("LAW_050");
    expect(ids).not.toContain("SOR_059");
    expect(ids).not.toContain("ASH_018");
  });

  it("excludes Twin Suns (TS/TS26) cards and leaders from all pools", () => {
    const cacheWithTs: CardCache = {
      ...sampleCache,
      TS26_001: {
        name: "Twin Suns Leader",
        type: "Leader",
        set: "TS26",
        number: "001",
        aspects: ["Cunning"],
      },
      TS26_010: {
        name: "Twin Suns Unit",
        type: "Unit",
        cost: 2,
        set: "TS26",
        number: "010",
        aspects: ["Cunning"],
      },
    };

    const leaders = getLeadersFromCache(cacheWithTs);
    expect(leaders.map((l) => l.id)).toEqual(["LAW_001"]);

    const eternalPool = filterLegalSynergyPool({
      cardCache: cacheWithTs,
      leader: leaders[0],
      baseAspect: "Any",
      format: "eternal",
    });
    expect(eternalPool.map((c) => c.id)).not.toContain("TS26_010");
  });

  it("excludes banned cards by ID or name+subtitle and supports next_premier rotation", () => {
    const cacheWithBannedAndSets: CardCache = {
      ...sampleCache,
      REPRINT_CAD: {
        name: "Cad Bane",
        subtitle: "Still Faster than You",
        type: "Unit",
        cost: 4,
        set: "LAW",
        number: "099",
        aspects: ["Cunning"],
      },
      JTL_050: {
        name: "Set 4 Ship",
        type: "Unit",
        cost: 3,
        set: "JTL",
        number: "050",
        aspects: ["Cunning"],
      },
      SKY_010: {
        name: "Skywalker Legacy Unit",
        type: "Unit",
        cost: 2,
        set: "SKY",
        number: "010",
        aspects: ["Cunning"],
      },
    };

    const warrior = getLeadersFromCache(cacheWithBannedAndSets)[0];
    const premierIds = filterLegalSynergyPool({
      cardCache: cacheWithBannedAndSets,
      leader: warrior,
      baseAspect: "Cunning",
      format: "premier",
    }).map((c) => c.id);

    expect(premierIds).not.toContain("REPRINT_CAD");
    expect(premierIds).toContain("JTL_050");

    const nextPremierIds = filterLegalSynergyPool({
      cardCache: cacheWithBannedAndSets,
      leader: warrior,
      baseAspect: "Cunning",
      format: "next_premier",
    }).map((c) => c.id);

    expect(nextPremierIds).not.toContain("JTL_050");
    expect(nextPremierIds).toContain("LAW_050");
    expect(nextPremierIds).toContain("SKY_010");

    expect(hasNextPremierPool(sampleCache)).toBe(false);
    expect(hasNextPremierPool(cacheWithBannedAndSets)).toBe(true);
  });

  it("includes rotated sets and Premier-only bans in eternal mode", () => {
    const pool = filterLegalSynergyPool({
      cardCache: sampleCache,
      leader: warrior,
      baseAspect: "Any",
      format: "eternal",
    });

    const ids = pool.map((c) => c.id);
    expect(ids).toContain("LAW_050");
    expect(ids).toContain("SOR_059");
    expect(ids).toContain("ASH_018");
  });
});

describe("buildHeuristicSynergies", () => {
  it("builds fallback themes and card recommendations", () => {
    const warrior = getLeadersFromCache(sampleCache)[0];
    const pool = filterLegalSynergyPool({
      cardCache: sampleCache,
      leader: warrior,
      baseAspect: "Cunning",
      format: "premier",
    });

    const res = buildHeuristicSynergies({
      leader: warrior,
      baseAspect: "Cunning",
      format: "premier",
      candidates: pool,
    });

    expect(res.strategy).toContain("The Warrior");
    expect(res.recommendedCards.map((r) => r.id)).toContain("LAW_050");
  });

  it("chooses the single strongest base color at deck-building time when baseAspect is Any", () => {
    const warrior = getLeadersFromCache(sampleCache)[0];
    const pool = filterLegalSynergyPool({
      cardCache: sampleCache,
      leader: warrior,
      baseAspect: "Any",
      format: "premier",
    });

    const deck = buildSynergyDeck({
      recommendedCards: [
        { id: "LAW_050", name: "Nimble Swoop", role: "Core Synergy", reason: "Ambush" },
      ],
      legalPool: pool,
      leaderAspects: warrior.aspects,
      baseAspect: "Any",
    });

    expect(deck.chosenBaseColor).toBe("Cunning");
    // Only the recommended card has a reason, because there are no top 8 stats here
    expect(deck.cardComments).toEqual({ LAW_050: "Synergy pick: Ambush" });
    expect(deck.cards.map((c) => c.id)).toContain("LAW_050");
    expect(deck.cards.map((c) => c.id)).not.toContain("LAW_060");
  });
});

describe("baseOptions & buildSynergyDeck", () => {
  const warrior = getLeadersFromCache(sampleCache)[0];

  it("includes single-aspect +2 splash cards when allowSplash is enabled and scores trait/force matches", () => {
    const cacheWithOptions: CardCache = {
      ...sampleCache,
      HMW_025: {
        name: "Shield Generator",
        subtitle: "Endor",
        type: "Base",
        set: "HMW",
        number: "025",
        aspects: ["Command"],
      },
      HMW_099: {
        name: "Ewok Scout",
        type: "Unit",
        cost: 2,
        set: "HMW",
        number: "099",
        aspects: ["Cunning"],
        traits: ["EWOK"],
        text: "If you control an Endor base, gain +1/+1.",
      },
      LAW_070: {
        name: "Force Strike",
        type: "Event",
        cost: 2,
        set: "LAW",
        number: "070",
        aspects: ["Cunning"],
        traits: ["FORCE"],
        text: "Use the Force to deal 3 damage.",
      },
    };

    expect(getBasePlanetsFromCache(cacheWithOptions, "premier")).toEqual(["Endor"]);
    expect(getBasePlanetsFromCache(cacheWithOptions, "single_set", "LAW")).toEqual([]);

    const withSplash = filterLegalSynergyPool({
      cardCache: cacheWithOptions,
      leader: warrior,
      baseAspect: "Cunning",
      baseOptions: { allowSplash: true, baseTrait: "VEHICLE", basePlanet: "Endor", useForce: true },
      format: "premier",
    });

    const ewok = withSplash.find((c) => c.id === "HMW_099");
    expect(ewok).toBeDefined();
    expect(ewok?.relevanceScore).toBeGreaterThanOrEqual(8);

    const tank = withSplash.find((c) => c.id === "LAW_060");
    expect(tank).toBeDefined();
    expect(tank?.isSplash).toBe(true);
    expect(tank?.aspectPenalty).toBe(2);
    expect(tank?.relevanceScore).toBeGreaterThanOrEqual(6);

    const forceCard = withSplash.find((c) => c.id === "LAW_070");
    expect(forceCard).toBeDefined();
    expect(forceCard?.relevanceScore).toBeGreaterThanOrEqual(12);
  });

  it("builds a 50-card deck prioritizing synergy picks and balancing unit/event ratios", () => {
    const richCache: CardCache = {
      LAW_001: sampleCache.LAW_001,
    };
    for (let i = 1; i <= 15; i++) {
      richCache[`LAW_${100 + i}`] = {
        name: `Unit ${i}`,
        type: "Unit",
        cost: (i % 5) + 1,
        arena: "Ground",
        set: "LAW",
        number: String(100 + i),
        aspects: ["Cunning"],
        text: i <= 3 ? "Ambush." : "Grit.",
      };
    }
    for (let i = 1; i <= 4; i++) {
      richCache[`LAW_${200 + i}`] = {
        name: `Event ${i}`,
        type: "Event",
        cost: 2,
        set: "LAW",
        number: String(200 + i),
        aspects: ["Cunning"],
        text: "Deal 2 damage.",
      };
    }
    for (let i = 1; i <= 2; i++) {
      richCache[`LAW_${300 + i}`] = {
        name: `Upgrade ${i}`,
        type: "Upgrade",
        cost: 2,
        set: "LAW",
        number: String(300 + i),
        aspects: ["Cunning"],
        text: "Attached unit gets +2/+2.",
      };
    }

    const pool = filterLegalSynergyPool({
      cardCache: richCache,
      leader: warrior,
      baseAspect: "Cunning",
      format: "premier",
    });

    const deck = buildSynergyDeck({
      recommendedCards: [
        { id: "LAW_101", name: "Unit 1", role: "Core Synergy", reason: "Ambush" },
      ],
      legalPool: pool,
    });

    expect(deck.totalCards).toBe(50);
    expect(deck.sideboardCount).toBeLessThanOrEqual(10);
    expect(deck.sideboardCount).toBeGreaterThan(0);
    expect(deck.unitCount).toBeGreaterThanOrEqual(30);
    expect(deck.eventCount).toBeGreaterThan(0);
    // Upgrades are optional: whether a deck runs any depends on the deck.
    expect(deck.unitCount + deck.eventCount + deck.upgradeCount).toBe(50);
    expect(deck.cards.find((c) => c.id === "LAW_101")?.isSynergyPick).toBe(true);
    expect(deck.exportText).toContain("Unit 1 (LAW_101)");
    expect(deck.exportText).toContain("Sideboard");

    const mainNames = new Set(deck.cards.map((c) => c.name));
    expect(mainNames.size).toBe(deck.cards.length);
    for (const sb of deck.sideboard) {
      expect(mainNames.has(sb.name)).toBe(false);
    }
  });
});

describe("describeLinkedDeck", () => {
  const cache = cardCache as CardCache;
  const metaStats = buildMetaStats(metaDecks, cache);

  // Wicket has top 8 decks. Splash cards cost 2 more, which the link must keep too.
  it.each([
    ["HMW_014", false],
    ["HMW_014", true],
    ["JTL_016", false],
  ])("shows the deck built for %s again from its link (splash: %s)", (leaderId, allowSplash) => {
    const leader = getLeadersFromCache(cache).find((l) => l.id === leaderId)!;
    const legalPool = filterLegalSynergyPool({
      cardCache: cache, leader, baseAspect: "Command", baseOptions: { allowSplash }, format: "premier", metaStats,
    });
    const splash = legalPool.filter((c) => c.isSplash).slice(0, 2);
    const built = buildSynergyDeck({
      recommendedCards: splash.map((c) => ({ id: c.id, name: c.name, role: "Finisher", reason: "Strong." })),
      legalPool, leader, leaderAspects: leader.aspects, baseAspect: "Command", allowSplash, metaStats,
    });
    expect(splash).toHaveLength(allowSplash ? 2 : 0);
    const baseId = pickLegalBase({ cardCache: cache, baseColor: "Command", format: "premier", leader, metaStats });
    const deck = parseSWUDBDeck(
      { leader: { id: leaderId }, base: { id: baseId }, deck: built.cards, sideboard: built.sideboard },
      cache
    );

    const linked = decodeDeckLinkToken(encodeDeckLinkToken(deck).token, cache).deck;
    const shown = describeLinkedDeck(linked, metaStats);

    expect(linked.leader.id).toBe(leaderId);
    expect(linked.base.id).toBe(baseId);
    const { cardComments, ...facts } = shown;
    const withoutPicks = (cards: typeof built.cards) => cards.map((c) => ({ ...c, isSynergyPick: false }));
    expect(facts).toEqual({
      ...built,
      cards: withoutPicks(built.cards),
      sideboard: withoutPicks(built.sideboard),
      cardComments: undefined,
    });
    expect(Object.values(cardComments).length).toBeGreaterThan(0);
    expect(Object.values(cardComments).join()).not.toContain("Synergy pick");
  });
});

describe("choosing a base", () => {
  const cache = cardCache as CardCache;
  const metaStats = buildMetaStats(metaDecks, cache);
  const leaders = getLeadersFromCache(cache);
  const params = (leaderId: string, baseColor: string, options = {}) => ({
    cardCache: cache, baseColor, format: "eternal" as const, metaStats,
    leader: leaders.find((l) => l.id === leaderId)!, ...options,
  });
  const isForce = (id: string) => /the force is with you/i.test(cache[id].text ?? "");

  it("gives a leader without top 8 decks a plain base with the most HP", () => {
    // Kazuda. Other leaders' Cunning decks use Crystal Caves, a Force base.
    const base = cache[pickLegalBase(params("JTL_018", "Cunning"))];
    expect(base.text ?? "").toBe("");
    expect(Number(base.hp)).toBe(30);
  });

  it("follows the leader's own top 8 decks", () => {
    expect(cache[pickLegalBase(params("LOF_002", "Cunning"))].name).toBe("Crystal Caves");
    expect(cache[pickLegalBase(params("HMW_014", "Command"))].name).toBe("Imperial Command Complex");
  });

  it("keeps to the Force and planet options", () => {
    const force = params("JTL_018", "Cunning", { useForce: true });
    expect(isForce(pickLegalBase(force))).toBe(true);
    expect(getBaseOptions({ ...force, pool: [] }).every((b) => isForce(b.id))).toBe(true);
    const planet = params("JTL_018", "Cunning", { basePlanet: "Tatooine" });
    expect(cache[pickLegalBase(planet)].subtitle).toBe("Tatooine");
  });

  it("uses the AI's base if it fits, and ignores any other", () => {
    const pick = (recommendedBaseId?: string, options = {}) =>
      pickLegalBase({ ...params("JTL_018", "Cunning", options), recommendedBaseId });
    expect(pick("TWI_028")).toBe("TWI_028");
    expect(pick("SOR_020")).toBe(pick()); // a Vigilance base
    expect(pick("XXX_999")).toBe(pick());
    expect(isForce(pick("TWI_028", { useForce: true }))).toBe(true);
  });

  it("offers each ability once, and a planet only when a card cares about it", () => {
    const options = (pool: Array<{ text: string }>) =>
      getBaseOptions({ ...params("JTL_018", "Cunning"), pool });
    const plain = options([]).filter((b) => !b.text);
    expect(plain).toHaveLength(1);
    expect(plain[0].hp).toBe(30);
    expect(new Set(options([]).map((b) => b.text)).size).toBe(options([]).length);
    const withPlanet = options([{ text: "While you control a Tatooine base, draw a card." }]);
    expect(withPlanet.filter((b) => !b.text).map((b) => b.planet)).toContain("Tatooine");
    expect(withPlanet.filter((b) => !b.text)).toHaveLength(2);
  });
});
