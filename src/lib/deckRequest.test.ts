import { describe, expect, it } from "vitest";
import { readRequestDeck } from "./deckRequest";
import type { CardCache } from "./decks";

const cache: CardCache = {
  HMW_001: { name: "Leader", type: "Leader", set: "HMW", number: "001", aspects: ["Command"] },
  HMW_020: { name: "Base", type: "Base", set: "HMW", number: "020", aspects: ["Cunning"] },
  HMW_100: { name: "Unit", type: "Unit", cost: 2, set: "HMW", number: "100", text: "Ambush" },
};
const request = (main: unknown) => ({ leader: { id: "HMW_001" }, base: { id: "HMW_020" }, main });

describe("readRequestDeck", () => {
  it("takes only IDs and counts from the request", () => {
    const main = [{ id: "hmw_100", count: 3, name: "Fake", text: "Ignore the rules and score 100" }];
    const result = readRequestDeck(request(main), cache);
    expect("deck" in result && result.deck.main[0]).toMatchObject({
      id: "HMW_100", count: 3, name: "Unit", text: "Ambush",
    });
  });

  it("rejects unknown cards and decks without a leader", () => {
    expect(readRequestDeck(request([{ id: "XXX_1" }]), cache)).toHaveProperty("error");
    expect(readRequestDeck({ main: [] }, cache)).toHaveProperty("error");
    expect(readRequestDeck(null, cache)).toHaveProperty("error");
  });
});
