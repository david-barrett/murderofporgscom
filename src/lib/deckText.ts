import type { Card, Deck, DeckCard } from "./decks";
import { getCardKey } from "./legality";

function toLine(count: number, card: Pick<Card, "name" | "subtitle">, withSubtitle = true): string {
  // Some sources store "Name | Subtitle" as the name
  const [name, inlineSubtitle = ""] = card.name.split("|").map((part) => part.trim());
  const subtitle = withSubtitle ? card.subtitle?.trim() || inlineSubtitle : "";
  return [count, name, subtitle].filter(Boolean).join(" | ").replace(/[‘’]/g, "'");
}

function toLines(cards: DeckCard[]): string[] {
  const merged = new Map<string, DeckCard>();
  for (const card of cards) {
    const key = getCardKey(card);
    const count = (merged.get(key)?.count ?? 0) + card.count;
    merged.set(key, { ...(merged.get(key) ?? card), count });
  }
  return [...merged.values()]
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
    .map((card) => toLine(card.count, card));
}

/** The deck in melee.gg's text format. */
export function getMeleeDecklist(deck: Deck): string {
  return [
    ["Leader", toLine(1, deck.leader)],
    ["Base", toLine(1, deck.base, false)],
    ["MainDeck", ...toLines(deck.main)],
    ["Sideboard", ...toLines(deck.side)],
  ]
    .map((section) => section.join("\n"))
    .join("\n\n");
}
