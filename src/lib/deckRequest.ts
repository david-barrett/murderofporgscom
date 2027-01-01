import { type CardCache, type Deck, type RawCard, parseSWUDBDeck } from "./decks";
import { findCardData } from "./deckGrader";

const MAX_ENTRIES = 120;
const MAX_COPIES = 60;

/**
 * Rebuild a deck sent by the browser from its card IDs and counts alone. Names
 * and card text come from the card cache, so a request can't put its own words
 * in the prompt or save a grade for a deck it doesn't match.
 */
export function readRequestDeck(
  value: unknown,
  cardCache: CardCache
): { deck: Deck } | { error: string } {
  const raw = (value ?? {}) as RawCard;
  const readCard = (card: unknown): { id: string; count: number } => {
    const { id, count } = (card ?? {}) as RawCard;
    const copies = Math.trunc(Number(count ?? 1));
    return { id: String(id ?? ""), count: Math.min(Math.max(copies || 1, 1), MAX_COPIES) };
  };
  const readCards = (cards: unknown) =>
    Array.isArray(cards) ? cards.slice(0, MAX_ENTRIES).map(readCard) : [];

  const source = {
    leader: readCard(raw.leader),
    base: readCard(raw.base),
    deck: readCards(raw.main),
    sideboard: readCards(raw.side),
  };
  if (!source.leader.id || !source.base.id) {
    return { error: "The deck needs a leader and a base." };
  }
  const unknown = [source.leader, source.base, ...source.deck, ...source.sideboard].find(
    (card) => !findCardData(card.id, cardCache)
  );
  if (unknown) return { error: `Card ${unknown.id.slice(0, 20) || "without an ID"} isn't in the card data.` };
  return { deck: parseSWUDBDeck(source, cardCache) };
}
