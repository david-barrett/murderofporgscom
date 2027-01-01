import { describe, expect, it } from "vitest";
import { createEmptyDeck } from "../lib/decks";
import { getDeckKey } from "./gradeStore";

describe("getDeckKey", () => {
  it("gives an AI-built deck the same key, so the same cards share one grade", async () => {
    const deck = createEmptyDeck();
    expect(await getDeckKey({ ...deck, builtByAi: true })).toBe(await getDeckKey(deck));
  });
});
