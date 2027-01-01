import { describe, expect, it } from "vitest";
import { parseCoachAnalysis, parseSynergyAnalysis } from "./aiResponses";
import { type DeckCard, createEmptyDeck } from "./decks";
import type { SynergyCandidate } from "./synergyFinder";

describe("parseCoachAnalysis", () => {
  it("reads a fenced reply with the expected structure", () => {
    const reply = {
      summary: "Fast deck.",
      mulligan: ["Keep 2-drops"],
      tactics: ["Attack"],
      sideboardPlan: [{ matchup: "vs. Aggro", out: "-1 A", in: "+1 B" }],
      suggestedChanges: [{ cut: "-1 A", add: "+1 B", reason: "Curve" }],
    };
    expect(parseCoachAnalysis("```json\n" + JSON.stringify(reply) + "\n```")).toEqual(reply);
  });

  it("repairs wrong types instead of passing them to the page", () => {
    const parsed = parseCoachAnalysis(
      JSON.stringify({
        summary: "Ok",
        mulligan: "Keep 2-drops",
        tactics: [{ a: 1 }, null, "Attack"],
        sideboardPlan: {},
        suggestedChanges: ["cut something", { cut: "-1 A" }],
      })
    );
    expect(parsed).toEqual({
      summary: "Ok",
      mulligan: ["Keep 2-drops"],
      tactics: ["Attack"],
      sideboardPlan: [],
      suggestedChanges: [],
    });
  });

  it("keeps prose as a summary but rejects broken JSON", () => {
    expect(parseCoachAnalysis("A solid deck.")?.summary).toBe("A solid deck.");
    expect(parseCoachAnalysis('{"summary": "cut off')).toBeNull();
    expect(parseCoachAnalysis("[]")).toBeNull();
    expect(parseCoachAnalysis("null")).toBeNull();
  });
});

describe("parseCoachAnalysis with a deck to check against", () => {
  const card = (name: string, count: number, subtitle?: string) =>
    ({ name, subtitle, count }) as DeckCard;
  const legal = (name: string, text = "") => ({ name, text }) as SynergyCandidate;
  const check = {
    deck: {
      ...createEmptyDeck(),
      main: [card("Jar Jar Binks", 3, "Mesa Propose"), card("Open Fire", 2)],
      side: [card("Shoot First", 2)],
    },
    legalCards: [legal("Open Fire"), legal("Waylay")],
  };
  const parse = (fields: object, against = check) =>
    parseCoachAnalysis(JSON.stringify({ summary: "Ok", score: 84, ...fields }), against);

  it("keys comments by card ID and drops cards that aren't in the deck", () => {
    const main = [{ ...card("Jar Jar Binks", 3, "Mesa Propose"), id: "HMW_1" }];
    const deck = { ...check.deck, main };
    const cardComments = [
      { name: "Jar Jar Binks, Mesa Propose", comment: "Starts the engine." },
      { name: "Waylay", comment: "Not in the deck." },
    ];
    expect(parse({ cardComments }, { ...check, deck })?.cardComments).toEqual({
      HMW_001: "Starts the engine.",
    });
  });

  it("takes the letter from the score, and rejects a reply without one", () => {
    expect(parse({ strengths: ["Fast"] })).toMatchObject({
      score: 84, grade: "A", strengths: ["Fast"], weaknesses: [],
    });
    expect(parse({ score: 120 })).toBeNull();
    expect(parse({ score: undefined })).toBeNull();
  });

  it("keeps swaps the deck can make and drops the rest", () => {
    const swap = (cut: string, add: string, count: number) => ({
      cut: [{ name: cut, count }],
      add: [{ name: add, count }],
      reason: "Why",
    });
    const parsed = parse({
      suggestedChanges: [
        swap("Jar Jar Binks, Mesa Propose", "Waylay", 2),
        swap("Not In Deck", "Waylay", 1),
        swap("Jar Jar Binks", "Made Up", 1),
        // Only one more copy fits under the limit of 3.
        swap("Jar Jar Binks", "Open Fire", 3),
      ],
    });
    expect(parsed?.suggestedChanges).toEqual([
      { cut: "-2 Jar Jar Binks, Mesa Propose", add: "+2 Waylay", reason: "Why" },
      { cut: "-1 Jar Jar Binks, Mesa Propose", add: "+1 Open Fire", reason: "Why" },
    ]);
  });

  it("only brings in sideboard cards, unless there is no sideboard", () => {
    const sideboardPlan = [
      {
        matchup: "vs. Aggro",
        out: [{ name: "Jar Jar Binks", count: 2 }],
        in: [{ name: "Waylay", count: 1 }, { name: "Shoot First", count: 2 }],
        reason: "Cheaper",
      },
    ];
    expect(parse({ sideboardPlan })?.sideboardPlan?.[0].in).toBe("+2 Shoot First");
    const noSide = { ...check, deck: { ...check.deck, side: [] } };
    expect(parse({ sideboardPlan }, noSide)?.sideboardPlan?.[0]).toMatchObject({
      out: "-1 Jar Jar Binks, Mesa Propose",
      in: "+1 Waylay",
    });
  });
});

describe("parseSynergyAnalysis", () => {
  const pool = [
    { id: "SOR_010", name: "Darth Vader", aspects: ["Villainy"] },
    { id: "IBH_011", name: "Porg", aspects: [] },
    { id: "SOR_200", name: "Waylay", aspects: ["Cunning"] },
    { id: "SOR_100", name: "Recruit", aspects: ["Command"] },
  ];
  const offer = {
    pool,
    bases: [
      { id: "SOR_029", aspect: "Cunning", text: "" },
      { id: "JTL_031", aspect: "None", text: "" },
      { id: "LAW_024", aspect: "Command", text: "Epic Action" },
    ],
    leaderAspects: ["Villainy"],
    aspects: ["Command", "Cunning", "None"],
    allowSplash: false,
  };
  const rec = (id: string, name: string) => ({ id, name, role: "Core Synergy", reason: "Good" });

  it("keeps only cards from the pool, once each, with the pool's ID", () => {
    const parsed = parseSynergyAnalysis(
      JSON.stringify({
        strategy: "Go",
        synergyThemes: [{ theme: "Ambush" }, "bad"],
        recommendedCards: [
          rec("ibh_11", "porg"),
          rec("WRONG_1", "Darth Vader"),
          rec("SOR_010", "Darth Vader"),
          rec("XXX_999", "Made Up"),
        ],
      }),
      offer
    );
    expect(parsed?.recommendedCards.map((c) => c.id)).toEqual(["IBH_011", "SOR_010"]);
    expect(parsed?.synergyThemes).toEqual([{ theme: "Ambush", explanation: "" }]);
  });

  it("keeps the base only if it was one of those offered", () => {
    const parse = (id: string) =>
      parseSynergyAnalysis(
        JSON.stringify({
          recommendedCards: [rec("SOR_010", "Darth Vader")],
          recommendedBase: { id, reason: "Most HP." },
        }),
        { ...offer, aspects: ["Cunning"] }
      )?.recommendedBase;
    expect(parse("sor_29")).toEqual({ id: "SOR_029", reason: "Most HP." });
    expect(parse("LOF_029")).toBeUndefined();
  });

  it("never replaces a base that fits with another that plays the same", () => {
    // From a real answer: Rix Road was shown in place of Shield Generator Complex
    const recommendedBase = { id: "HMW_022", reason: "It survives until the finishers." };
    const parsed = parseSynergyAnalysis(
      JSON.stringify({ baseAspect: "Vigilance", recommendedCards: [rec("SOR_010", "Darth Vader")], recommendedBase }),
      {
        ...offer,
        aspects: ["Command", "Vigilance"],
        bases: ["SEC_019", "HMW_019", "HMW_022"].map((id) => ({ id, aspect: "Vigilance", text: "" })),
      }
    );
    expect(parsed?.recommendedBase).toEqual(recommendedBase);
  });

  it("returns null when nothing is usable", () => {
    expect(parseSynergyAnalysis("not json", offer)).toBeNull();
    expect(
      parseSynergyAnalysis(JSON.stringify({ recommendedCards: [rec("XXX_1", "Made Up")] }), offer)
    ).toBeNull();
  });

  it("follows the chosen aspect, and leaves out cards it can't play", () => {
    const parse = (baseAspect: string, changes = {}) =>
      parseSynergyAnalysis(
        JSON.stringify({
          baseAspect,
          recommendedCards: [rec("SOR_010", "Darth Vader"), rec("SOR_200", "Waylay"), rec("SOR_100", "Recruit")],
          recommendedBase: { id: "JTL_031", reason: "Most HP." },
        }),
        { ...offer, ...changes }
      );
    for (const aspect of offer.aspects) expect(parse(aspect)?.recommendedBaseColor).toBe(aspect);
    expect(parse("Cunning")?.recommendedCards.map((c) => c.name)).toEqual(["Darth Vader", "Waylay"]);
    expect(parse("Cunning")?.droppedCards).toEqual(["Recruit"]);
    // The plain base of the right aspect, without the reason for the other one
    expect(parse("Cunning")?.recommendedBase).toEqual({ id: "SOR_029", reason: "" });
    expect(parse("Command")?.recommendedBase).toBeUndefined();
    expect(parse("None")?.recommendedCards.map((c) => c.name)).toEqual(["Darth Vader"]);
    expect(parse("None")?.recommendedBase?.id).toBe("JTL_031");
    expect(parse("Cunning", { allowSplash: true })?.droppedCards).toBeUndefined();
    // A set aspect wins over the answer
    expect(parse("Cunning", { aspects: ["Command"] })?.recommendedBaseColor).toBe("Command");
  });
});
