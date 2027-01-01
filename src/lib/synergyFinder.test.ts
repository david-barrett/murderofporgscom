import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { decodeDeckLinkToken, encodeDeckLinkToken } from "./deckProto";
import { type CardCache, parseSWUDBDeck } from "./decks";
import { buildMetaStats, getBaseAspectUse, getSplashUse } from "./metaStats";
import {
  buildHeuristicSynergies,
  buildSynergyDeck,
  describeLinkedDeck,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getAspectPenalty,
  getBasePlanetsFromCache,
  getBaseReason,
  getCommonTraits,
  getLeadersFromCache,
  hasNextPremierPool,
  getBaseOptions,
  pickLegalBase,
  readSynergyOptions,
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

describe("reading the options", () => {
  it("ignores all but the base aspect in AI mode", () => {
    expect(
      readSynergyOptions({ aiMode: true, baseAspect: "Command", allowSplash: false, useForce: true, baseTrait: "JEDI", basePlanet: "Endor" })
    ).toEqual({ aiMode: true, baseAspect: "Command", allowSplash: true });
  });

  it("treats a request from before AI mode as manual only if it sets an option", () => {
    const old = { baseAspect: "Any", allowSplash: false, useForce: false };
    expect(readSynergyOptions(old).aiMode).toBe(true);
    expect(readSynergyOptions({ ...old, useForce: true })).toMatchObject({ aiMode: false, useForce: true, allowSplash: false });
    expect(readSynergyOptions({ ...old, baseTrait: " JEDI " })).toMatchObject({ aiMode: false, baseTrait: "JEDI" });
  });

  it("falls back to AI picks for an unknown aspect or wrong types", () => {
    expect(readSynergyOptions({ baseAspect: "none", baseTrait: 3 }).baseAspect).toBe("None");
    expect(readSynergyOptions({ baseAspect: "Heroism" }).baseAspect).toBe("Any");
  });
});

describe("splashing and bases with no aspect", () => {
  const cache = cardCache as CardCache;
  const metaStats = buildMetaStats(metaDecks, cache);
  const wicket = getLeadersFromCache(cache).find((l) => l.id === "HMW_014")!;
  const shared = { cardCache: cache, format: "premier" as const, metaStats };
  const legalPool = filterLegalSynergyPool({
    ...shared, leader: wicket, baseAspect: "Any", baseOptions: { allowSplash: true },
  });
  const build = (color: string, recIds: string[] = [], allowSplash = true) =>
    buildSynergyDeck({
      legalPool, metaStats, allowSplash, leader: wicket, leaderAspects: wicket.aspects, baseAspect: "Any",
      recommendedBaseColor: color,
      recommendedCards: recIds.map((id) => ({ id, name: cache[id].name, role: "Core Synergy", reason: "Good", copies: 9 })),
    });
  const penalty = (card: { aspects: string[] }, color: string) => getAspectPenalty(card.aspects, [...wicket.aspects, color]);
  const splash = legalPool.find((c) => penalty(c, "Command") === 2 && (c.leaderShare ?? 0) > 0)!;

  it("only adds off-aspect cards when the AI splashes", () => {
    expect(build("Command").cards.some((c) => c.isSplash)).toBe(false);
    expect(build("Command", [splash.id], false).cards.some((c) => c.isSplash)).toBe(false);

    const deck = build("Command", [splash.id]);
    const added = deck.cards.find((c) => c.id === splash.id);
    expect(added).toMatchObject({ isSplash: true, count: 3, cost: splash.cost + 2 });
    expect(deck.totalCards).toBe(50);
    // Any others are cards that this leader's own decks splash, and no more copies than they play
    const use = getSplashUse(metaStats, wicket, "Command");
    const own = use.cards.map((c) => c.name);
    const copies = deck.cards.reduce((sum, c) => sum + (c.isSplash ? c.count : 0), 0);
    expect(copies).toBeLessThanOrEqual(Math.max(3, Math.round(use.copies)));
    for (const card of deck.cards.filter((c) => c.isSplash && c.id !== splash.id)) expect(own).toContain(card.name);
  });

  it("ignores a base that ignores a penalty when nothing is splashed", () => {
    const params = { ...shared, leader: wicket, baseColor: "Command", recommendedBaseId: "" };
    params.recommendedBaseId = pickLegalBase(params);
    expect(cache[params.recommendedBaseId].text).toMatch(/ignoring/i);
    expect(pickLegalBase({ ...params, allowSplash: true })).toBe(params.recommendedBaseId);
    expect(cache[pickLegalBase({ ...params, allowSplash: false })].text ?? "").not.toMatch(/ignoring/i);
  });

  it("builds on Lake Country with only the leader's aspects", () => {
    const deck = build("None");
    expect(deck.chosenBaseColor).toBe("None");
    expect(deck.totalCards).toBe(50);
    expect([...deck.cards, ...deck.sideboard].every((c) => penalty(c, "None") === 0)).toBe(true);
    const baseId = pickLegalBase({ ...shared, leader: wicket, baseColor: "None" });
    expect(cache[baseId].name).toBe("Lake Country");

    const toEntry = ({ id, count }: { id: string; count: number }) => ({ id, count });
    const { token } = encodeDeckLinkToken(
      parseSWUDBDeck({ leader: { id: wicket.id, count: 1 }, base: { id: baseId, count: 1 }, deck: deck.cards.map(toEntry), sideboard: [] }, cache)
    );
    const linked = decodeDeckLinkToken(token, cache).deck;
    expect(linked.base.name).toBe("Lake Country");
    expect(describeLinkedDeck(linked, metaStats)).toMatchObject({ chosenBaseColor: "None", totalCards: 50 });
  });

  it("counts top 8 decks without a base aspect for their own leader", () => {
    const boba = metaStats.decks.find((d) => d.baseColor === "")!.deck.leader;
    expect(Object.fromEntries(getBaseAspectUse(metaStats, boba)).None).toBe(2);
  });

  it("lists common traits, most common first", () => {
    const traits = getCommonTraits(legalPool);
    const count = (trait: string) => legalPool.filter((c) => c.traits.includes(trait)).length;
    expect(count(traits[0])).toBeGreaterThanOrEqual(count(traits[1]));
    expect(traits.every((t) => count(t) >= 5)).toBe(true);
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
    expect(cache[pickLegalBase(params("LOF_002", "Cunning"))].text).toMatch(/the force is with you/i);
    expect(cache[pickLegalBase(params("HMW_014", "Command"))].text).toMatch(/ignoring/i);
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
      pickLegalBase({ ...params("JTL_018", "Cunning", options), recommendedBaseId, random: () => 0 });
    expect(pick("TWI_028")).toBe("TWI_028");
    expect(pick("SOR_020")).toBe(pick()); // a Vigilance base
    expect(pick("XXX_999")).toBe(pick());
    expect(isForce(pick("TWI_028", { useForce: true }))).toBe(true);
  });

  it("picks at random, but only between bases that play the same", () => {
    const plays = (id: string) => [cache[id].aspects, cache[id].hp, cache[id].text ?? ""].join();
    const rolls = Array.from({ length: 40 }, (_, i) => () => i / 40);
    for (const [leaderId, color] of [["JTL_018", "Cunning"], ["HMW_014", "Command"]]) {
      const picks = rolls.map((random) => pickLegalBase({ ...params(leaderId, color), random }));
      expect(new Set(picks).size).toBeGreaterThan(1);
      expect(new Set(picks.map(plays)).size).toBe(1);
      // The same roll gives the same base
      expect(rolls.map((random) => pickLegalBase({ ...params(leaderId, color), random }))).toEqual(picks);
    }
    const listed = rolls.map((random) => getBaseOptions({ ...params("JTL_018", "Cunning"), random }));
    expect(new Set(listed.map((l) => l.map((b) => plays(b.id)).join("|"))).size).toBe(1);
    expect(new Set(listed.map((l) => l.find((b) => !b.text)?.id)).size).toBeGreaterThan(1);
    const planets = rolls.map((random) =>
      cache[pickLegalBase({ ...params("JTL_018", "Cunning", { basePlanet: "Tatooine" }), random })].subtitle
    );
    expect(new Set(planets)).toEqual(new Set(["Tatooine"]));
  });

  it("gives a true reason for the base the deck has", () => {
    const why = (id: string, recId: string, reason: string) => getBaseReason(cache, id, { id: recId, reason });
    expect(why("HMW_023", "HMW_023", "It survives longer.")).toBe("It survives longer.");
    // Another base's reason, no reason, or one that names another base
    const plain = "It's a plain base with 30 HP and no drawbacks.";
    expect(why("HMW_023", "LAW_024", "It ignores a penalty.")).toBe(plain);
    expect(why("HMW_023", "HMW_023", "")).toBe(plain);
    expect(why("HMW_023", "HMW_023", "Imperial Command Complex ignores a penalty.")).toBe(plain);
    expect(getBaseReason(cache, "HMW_023")).toBe(plain);
    expect(getBaseReason(cache, "LAW_024")).toBe(`It has 27 HP and this ability: ${cache.LAW_024.text}`);
  });

  it("counts each top 8 deck once, whichever printings a base has", () => {
    for (const leader of leaders) {
      const use = Object.fromEntries(getBaseAspectUse(metaStats, leader));
      const counts: Record<string, number> = {};
      for (const b of getBaseOptions({ cardCache: cache, format: "premier", metaStats, leader })) {
        counts[b.aspect] = (counts[b.aspect] ?? 0) + b.leaderDecks;
      }
      for (const [aspect, count] of Object.entries(counts)) {
        expect(count, `${leader.name}, ${aspect}`).toBeLessThanOrEqual(use[aspect] ?? 0);
      }
    }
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
