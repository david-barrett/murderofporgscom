import { describe, expect, it } from "vitest";
import cardCache from "../data/card-cache.json";
import metaDecks from "../data/meta-decks-v2.json";
import {
  type CardCache,
  type DeckCard,
  type RawDeck,
  parseMetaDeck,
  parseSWUDBDeck,
} from "./decks";
import {
  InvalidDeckLinkError,
  ProtoSetId,
  cardIdToProtoEntry,
  createSeededRng,
  decodeDeckLinkToken,
  decodeDeckProto,
  encodeDeckLinkToken,
  encodeDeckProto,
  getDeckProtoSeed,
  hashProtoBytes,
  protoEntryToCardId,
} from "./deckProto";

const sampleCache: CardCache = {
  HMW_014: {
    name: "Wicket",
    subtitle: "Few Greater Battles to Fight",
    type: "Leader",
    set: "HMW",
    number: "014",
    aspects: ["Aggression", "Heroism"],
  },
  JTL_024: {
    name: "Data Vault",
    subtitle: "Scarif",
    type: "Base",
    set: "JTL",
    number: "024",
    aspects: ["Command"],
    hp: 33,
  },
  LAW_174: {
    name: "0-0-0",
    cost: 2,
    type: "Unit",
    arena: "Ground",
    set: "LAW",
    number: "174",
    aspects: ["Villainy"],
  },
  SEC_042: {
    name: "Planetary Bombardment",
    cost: 7,
    type: "Event",
    set: "SEC",
    number: "042",
    aspects: ["Aggression"],
  },
};

describe("deckProto", () => {
  it("maps card IDs to stable ProtoSetId enum + cardNumber pairs including >255 cards (e.g. HMW_272)", () => {
    const entry = cardIdToProtoEntry("HMW_272");
    expect(entry.set).toBe(ProtoSetId.HMW);
    expect(entry.cardNumber).toBe(272);
    expect(protoEntryToCardId(entry)).toBe("HMW_272");
  });

  it("round-trips every quantity group, sorted by set and card number", () => {
    const entry = (id: string, count: number) => ({ card: cardIdToProtoEntry(id), count });
    const bytes = encodeDeckProto({
      leader: cardIdToProtoEntry("HMW_014"),
      base: cardIdToProtoEntry("JTL_024"),
      main: [
        entry("HMW_272", 3),
        entry("SOR_001", 3),
        entry("SEC_042", 2),
        entry("LAW_174", 1),
        entry("TS26_084", 15),
        entry("JTL_100", 4),
      ],
      side: [entry("SEC_042", 1), entry("LAW_001", 5)],
    });

    expect(decodeDeckProto(bytes)).toEqual({
      leader: cardIdToProtoEntry("HMW_014"),
      base: cardIdToProtoEntry("JTL_024"),
      main: [
        entry("LAW_174", 1),
        entry("SEC_042", 2),
        entry("SOR_001", 3),
        entry("HMW_272", 3),
        entry("JTL_100", 4),
        entry("TS26_084", 15),
      ],
      side: [entry("SEC_042", 1), entry("LAW_001", 5)],
    });
  });

  it("keeps the version 1 wire format stable, so shared links never break", () => {
    const token = "CAEQjigYmBAyAq4hUgKqHA";
    const deck = parseSWUDBDeck(
      {
        leader: { id: "HMW_014", count: 1 },
        base: { id: "JTL_024", count: 1 },
        deck: [{ id: "LAW_174", count: 3 }],
        sideboard: [{ id: "SEC_042", count: 2 }],
      },
      sampleCache
    );
    expect(encodeDeckLinkToken(deck).token).toBe(token);
  });

  it("marks AI-built decks without changing the cards, the seed or other links", () => {
    const decks = Object.values(metaDecks as Record<string, RawDeck>).slice(0, 20);
    for (const raw of decks) {
      const deck = parseMetaDeck(raw, cardCache as CardCache);
      const plain = encodeDeckLinkToken(deck);
      const marked = encodeDeckLinkToken({ ...deck, builtByAi: true });
      expect(marked.token.length - plain.token.length).toBeLessThanOrEqual(3);
      expect(marked.seed).toBe(plain.seed);
      expect(getDeckProtoSeed({ ...deck, builtByAi: true })).toBe(plain.seed);

      const fromPlain = decodeDeckLinkToken(plain.token, cardCache as CardCache);
      const fromMarked = decodeDeckLinkToken(marked.token, cardCache as CardCache);
      expect(fromPlain.deck).not.toHaveProperty("builtByAi");
      expect(fromMarked).toEqual({ seed: plain.seed, deck: { ...fromPlain.deck, builtByAi: true } });
      // The grader encodes the deck again for its own address.
      expect(encodeDeckLinkToken(fromPlain.deck).token).toBe(plain.token);
      expect(encodeDeckLinkToken(fromMarked.deck).token).toBe(marked.token);
    }
  });

  it("rejects damaged links, other versions and cards without a known ID", () => {
    const bytes = encodeDeckProto({
      leader: cardIdToProtoEntry("HMW_014"),
      base: cardIdToProtoEntry("JTL_024"),
      main: [{ card: cardIdToProtoEntry("LAW_174"), count: 3 }],
      side: [],
    });
    expect(() => decodeDeckProto(bytes.subarray(0, bytes.length - 1))).toThrow(/incomplete/);
    expect(() => decodeDeckProto(new Uint8Array([8, 2]))).toThrow(/version \(2\)/);
    expect(() => decodeDeckProto(new Uint8Array())).toThrow(/version/);

    const deck = parseSWUDBDeck({ deck: [{ id: "UNKNOWN", name: "Open Fire", count: 3 }] }, {});
    expect(() => encodeDeckLinkToken(deck)).toThrow(/Open Fire/);
  });

  it.each([
    ["missing", ""],
    ["not base64", "%%%broken"],
    ["not a deck", "hello"],
    ["cut short", "CAEQjigYmBAyAq4hUgKq"],
    ["a later version", "CAIQjigYmBAyAq4hUgKqHA"],
    ["without cards", "CAEQjigYmBA"],
    ["with no cards we know", "CAEQjigYmBAyAv8H"],
  ])("gives one plain error for a link that is %s", (_, token) => {
    const open = () => decodeDeckLinkToken(token, sampleCache);
    expect(open).toThrow(InvalidDeckLinkError);
    expect(open).toThrow(/^This deck link doesn't work\. Check that you copied all of it\.$/);
  });

  it("finds every cached card from its shared link ID", () => {
    const cache = cardCache as CardCache;
    const missing = Object.entries(cache).filter(([key, raw]) => {
      const entry = cardIdToProtoEntry(key);
      if (entry.set === ProtoSetId.UNKNOWN) return !/_T\d+$/.test(key); // tokens aren't deck cards
      const { main } = parseSWUDBDeck({ deck: [{ id: protoEntryToCardId(entry) }] }, cache);
      return main[0].name !== raw.name || main[0].number !== raw.number;
    });
    expect(missing.map(([key]) => key)).toEqual([]);
  });

  it("shares every cached meta deck without losing cards", () => {
    const decks = Object.values(metaDecks as Record<string, RawDeck>);
    expect(decks.length).toBeGreaterThan(0);
    for (const raw of decks) {
      const deck = parseMetaDeck(raw, cardCache as CardCache);
      const { token } = encodeDeckLinkToken(deck);
      const shared = decodeDeckLinkToken(token, cardCache as CardCache).deck;
      const list = (cards: DeckCard[]) => cards.map((c) => `${c.count} ${c.id}`).sort();

      expect(shared.leader.id).toBe(deck.leader.id);
      expect(shared.base.id).toBe(deck.base.id);
      expect(list(shared.main)).toEqual(list(deck.main));
      expect(list(shared.side)).toEqual(list(deck.side));
      expect([...shared.main, ...shared.side].every((c) => c.name)).toBe(true);
    }
  });

  it("produces deterministic proto hashes and seeded PRNG sequences", () => {
    const deckA = parseSWUDBDeck(
      {
        leader: { id: "HMW_014", count: 1 },
        base: { id: "JTL_024", count: 1 },
        deck: [{ id: "LAW_174", count: 3 }],
        sideboard: [{ id: "SEC_042", count: 2 }],
      },
      sampleCache
    );

    const seed1 = getDeckProtoSeed(deckA);
    const seed2 = getDeckProtoSeed(deckA);
    const seedDiff = getDeckProtoSeed({ ...deckA, side: [] });

    expect(seed1).toBe(seed2);
    expect(seed1).not.toBe(seedDiff);

    const rng1 = createSeededRng(seed1);
    const rng2 = createSeededRng(seed1);
    expect([rng1(), rng1(), rng1()]).toEqual([rng2(), rng2(), rng2()]);
    expect(hashProtoBytes(new Uint8Array([1, 2, 3]))).toBe(
      hashProtoBytes(new Uint8Array([1, 2, 3]))
    );
  });

  it("round-trips deck link tokens back into hydrated Decks", () => {
    const deck = parseSWUDBDeck(
      {
        leader: { id: "HMW_014", count: 1 },
        base: { id: "JTL_024", count: 1 },
        deck: [{ id: "LAW_174", count: 3 }],
        sideboard: [{ id: "SEC_042", count: 2 }],
      },
      sampleCache
    );

    const { token, seed } = encodeDeckLinkToken(deck);
    expect(token).toMatch(/^CAEQ[\w-]+$/);

    const decoded = decodeDeckLinkToken(token, sampleCache);
    expect(decoded.seed).toBe(seed);
    expect(decoded.deck.leader.id).toBe("HMW_014");
    expect(decoded.deck.base.id).toBe("JTL_024");
    expect(decoded.deck.main[0]).toMatchObject({ id: "LAW_174", count: 3, name: "0-0-0" });
    expect(decoded.deck.side[0]).toMatchObject({ id: "SEC_042", count: 2, name: "Planetary Bombardment" });
  });
});
