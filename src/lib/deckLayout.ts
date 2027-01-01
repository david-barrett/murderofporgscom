import { type DeckCard, sortMainDeckCards } from "./decks";

/**
 * How a deck is laid out. Shared by the deck image (deckImage.ts, drawn on a
 * canvas) and the deck view on the pages (DeckGallery.tsx), so that both show
 * the same cards in the same order, groups and proportions.
 */

/** Cards per row. "phone" is for screens up to PHONE_MAX_WIDTH. */
export const DECK_COLUMNS = { phone: 4, wide: 8 } as const;

/** Width, in CSS pixels, up to which the phone layout is shown. */
export const PHONE_MAX_WIDTH = 640;

/** Content width of the deck image, in image pixels, without its padding. */
export const DECK_CONTENT_WIDTH = { phone: 744, wide: 1504 } as const;

/** Leader front, leader back and base share one height, in image pixels. */
export const LEADER_ROW = {
  title: "LEADER & BASE",
  accent: "#22d3ee",
  height: 200,
  gap: 20,
  frontWidth: 280, // 7:5
  backWidth: 143, // 5:7
  baseWidth: 280, // 7:5
} as const;

export interface DeckSection {
  id: "main" | "side";
  /** Includes the number of copies, such as "MAIN DECK (50)". */
  title: string;
  /** Color of the title and of the count above each card. */
  accent: string;
  /** Copies, not unique cards. */
  total: number;
  cards: { card: DeckCard; count: number }[];
}

function buildSection(
  id: DeckSection["id"],
  name: string,
  accent: string,
  deckCards: DeckCard[]
): DeckSection {
  const cards = sortMainDeckCards(deckCards).map((card) => ({
    card,
    count: card.count || card.quantity || 1,
  }));
  const total = cards.reduce((sum, { count }) => sum + count, 0);
  return { id, title: `${name} (${total})`, accent, total, cards };
}

/** The main deck, then the sideboard if the deck has one. */
export function buildDeckSections(main: DeckCard[], side: DeckCard[]): DeckSection[] {
  const sections = [buildSection("main", "MAIN DECK", "#22d3ee", main)];
  if (side.length > 0) {
    sections.push(buildSection("side", "SIDEBOARD", "#c084fc", side));
  }
  return sections;
}
