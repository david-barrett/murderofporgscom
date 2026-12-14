import { describe, expect, it } from "vitest";
import { type CardCache } from "./decks";
import {
  buildHeuristicSynergies,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getLeadersFromCache,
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
});
