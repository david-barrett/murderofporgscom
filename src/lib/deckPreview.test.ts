import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import { getDeckPreview } from "./deckPreview";
import type { CardCache } from "./decks";

const CACHE = cardCache as unknown as CardCache;
const TOKEN =
  "CAEQkBAYlygiAqohKg31EIcBjwbBBRAEBLsPMhDgEAUVaRe6BpYFL_4GVNIHUgrfFfEHkASfA6kI";

describe("getDeckPreview", () => {
  it("describes the deck in a share link", () => {
    const preview = getDeckPreview(TOKEN, CACHE);
    expect(preview?.title).toBe("Admiral Ackbar Deck");
    expect(preview?.description).toMatch(
      /^Admiral Ackbar, .+ · Bright Tree Village · 50 cards.* · \d+ units?, \d+ events?, \d+ upgrades?$/
    );
    expect(preview?.imagePath).toMatch(/^\/api\/card-image\/[a-z0-9]+\/\d+$/);
  });

  it("returns null for missing, broken or oversized links", () => {
    expect(getDeckPreview("", CACHE)).toBeNull();
    expect(getDeckPreview("not-a-deck", CACHE)).toBeNull();
    expect(getDeckPreview("A".repeat(5000), CACHE)).toBeNull();
  });
});
