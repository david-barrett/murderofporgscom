import { type CardCache, CardType, type DeckCard } from "./decks";
import { decodeDeckLinkToken } from "./deckProto";

export interface DeckPreview {
  title: string;
  description: string;
  /** Path of the leader's card art on this site. */
  imagePath: string;
  imageAlt: string;
}

/** Longest token we will decode. Real decks are well under half this length. */
const MAX_TOKEN_LENGTH = 1000;

function countCards(cards: DeckCard[], type?: CardType): number {
  return cards
    .filter((card) => type === undefined || card.type === type)
    .reduce((sum, card) => sum + card.count, 0);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** What a chat app shows for a shared deck link, or null if the link isn't valid. */
export function getDeckPreview(token: string, cache: CardCache): DeckPreview | null {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  try {
    const { deck } = decodeDeckLinkToken(token, cache);
    const { leader, base, main, side } = deck;
    if (!leader.name || !leader.set || !leader.number) return null;

    const sideCount = countCards(side);
    const parts = [
      leader.subtitle ? `${leader.name}, ${leader.subtitle}` : leader.name,
      base.name,
      `${plural(countCards(main), "card")}${sideCount ? ` + ${sideCount} sideboard` : ""}`,
      [
        plural(countCards(main, CardType.UNIT), "unit"),
        plural(countCards(main, CardType.EVENT), "event"),
        plural(countCards(main, CardType.UPGRADE), "upgrade"),
      ].join(", "),
    ];
    return {
      title: `${leader.name} Deck`,
      description: parts.filter(Boolean).join(" · "),
      imagePath: `/api/card-image/${leader.set.toLowerCase()}/${leader.number}`,
      imageAlt: `${leader.name} leader card`,
    };
  } catch {
    return null;
  }
}
