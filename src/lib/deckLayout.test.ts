import { describe, expect, it } from "vitest";
import { buildDeckSections } from "./deckLayout";
import { type DeckCard, sortMainDeckCards } from "./decks";

const card = (id: string, cost: number, count: number) =>
  ({ id, name: id, cost, count, quantity: count, type: "Unit", aspects: [] }) as unknown as DeckCard;

describe("buildDeckSections", () => {
  const main = [card("C", 5, 3), card("A", 1, 2), card("B", 3, 1)];

  it("sorts the cards and counts copies, not unique cards", () => {
    const [section] = buildDeckSections(main, []);
    expect(section.cards.map((c) => c.card)).toEqual(sortMainDeckCards(main));
    expect(section.cards.map((c) => c.count)).toEqual([2, 1, 3]);
    expect(section.title).toBe("MAIN DECK (6)");
  });

  it("shows the sideboard only when there is one", () => {
    expect(buildDeckSections(main, []).map((s) => s.id)).toEqual(["main"]);
    const [, side] = buildDeckSections(main, [card("D", 2, 3)]);
    expect(side.title).toBe("SIDEBOARD (3)");
  });
});
