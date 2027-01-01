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

  it("says that missing, broken and oversized links are invalid", () => {
    for (const token of ["", "not-a-deck", TOKEN.slice(0, 20), "A".repeat(5000)]) {
      expect(getDeckPreview(token, CACHE)).toMatchObject({
        title: "Invalid link",
        imagePath: "/og-default.jpeg",
      });
    }
  });
});
