import { describe, expect, it } from "vitest";
import { parseCoachAnalysis, parseSynergyAnalysis } from "./aiResponses";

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

describe("parseSynergyAnalysis", () => {
  const pool = [
    { id: "SOR_010", name: "Darth Vader" },
    { id: "IBH_011", name: "Porg" },
  ];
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
      pool
    );
    expect(parsed?.recommendedCards.map((c) => c.id)).toEqual(["IBH_011", "SOR_010"]);
    expect(parsed?.synergyThemes).toEqual([{ theme: "Ambush", explanation: "" }]);
  });

  it("returns null when nothing is usable", () => {
    expect(parseSynergyAnalysis("not json", pool)).toBeNull();
    expect(
      parseSynergyAnalysis(JSON.stringify({ recommendedCards: [rec("XXX_1", "Made Up")] }), pool)
    ).toBeNull();
  });
});
