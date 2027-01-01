import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import { decodeDeckLinkToken, encodeDeckLinkToken } from "./deckProto";
import { getMeleeDecklist } from "./deckText";
import { type CardCache, type Deck, type RawDeck, parseMetaDeck } from "./decks";

const cache = cardCache as CardCache;
const card = (name: string, count: number, cost: number, subtitle?: string) => ({ name, count, cost, subtitle });
const deck = {
  leader: { name: "Cad Bane", subtitle: "Still Faster than You" },
  base: { name: "Mos Eisley", subtitle: "Tatooine" },
  main: [
    card("Vult Skerris's Defender", 2, 3, "Secret Project"),
    card("Interrogation Droid", 2, 2),
    card("BT-1", 3, 1, "Blastomech"),
    card("Interrogation Droid", 1, 2),
    card("Darth Vader | Dark Lord of the Sith", 1, 7),
    card("Darth Vader", 2, 7, "Commanding the First Legion"),
  ],
  side: [],
} as unknown as Deck;

const MAIN = `Leader
1 | Cad Bane | Still Faster than You

Base
1 | Mos Eisley

MainDeck
3 | BT-1 | Blastomech
3 | Interrogation Droid
2 | Vult Skerris's Defender | Secret Project
2 | Darth Vader | Commanding the First Legion
1 | Darth Vader | Dark Lord of the Sith

Sideboard`;

describe("getMeleeDecklist", () => {
  it("writes melee.gg's format, with and without a sideboard", () => {
    expect(getMeleeDecklist(deck)).toBe(MAIN);
    const side = [card("Vult Skerris’s Defender", 2, 3, "Secret Project")] as unknown as Deck["side"];
    expect(getMeleeDecklist({ ...deck, side })).toBe(`${MAIN}\n2 | Vult Skerris's Defender | Secret Project`);
  });

  it("spells every card as the card data does, and is the same from a link", () => {
    const spellings = new Set(
      Object.values(cache).map((c) => [c?.name, c?.subtitle].filter(Boolean).join(" | "))
    );
    const bases = new Set(Object.values(cache).filter((c) => c?.type === "Base").map((c) => c?.name));
    const saved = parseMetaDeck(Object.values(metaDecks as Record<string, RawDeck>)[0], cache);
    const text = getMeleeDecklist(saved);
    const lines = text.split("\n").filter((l) => /^\d+ \| /.test(l)).map((l) => l.replace(/^\d+ \| /, ""));
    expect(lines.length).toBeGreaterThan(15);
    for (const line of lines) expect(spellings.has(line) || bases.has(line), line).toBe(true);
    expect(getMeleeDecklist(decodeDeckLinkToken(encodeDeckLinkToken(saved).token, cache).deck)).toBe(text);
  });
});
