import { type CardCache, CardType, type DeckCard } from "./decks";
import { decodeDeckLinkToken } from "./deckProto";
import { DEFAULT_DESCRIPTION, SITE_NAME } from "./siteText";

export interface DeckPreview {
  title: string;
  description: string;
  /** Path of the leader's card art, or the site's own image, on this site. */
  imagePath: string;
  imageAlt: string;
}

/** Longest token we will decode. Real decks are well under half this length. */
const MAX_TOKEN_LENGTH = 1000;

const INVALID_LINK_PREVIEW: DeckPreview = {
  title: "Invalid link",
  description: DEFAULT_DESCRIPTION,
  imagePath: "/og-default.jpeg",
  imageAlt: SITE_NAME,
};

function countCards(cards: DeckCard[], type?: CardType): number {
  return cards
    .filter((card) => type === undefined || card.type === type)
    .reduce((sum, card) => sum + card.count, 0);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** What a chat app shows for a shared deck link, or null if the deck has no leader to show. */
export function getDeckPreview(token: string, cache: CardCache): DeckPreview | null {
  if (!token || token.length > MAX_TOKEN_LENGTH) return INVALID_LINK_PREVIEW;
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
    return INVALID_LINK_PREVIEW;
  }
}
