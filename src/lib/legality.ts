import { type CardCache, type RawCard, normalizeCardId } from "./decks";
import { SET_CONFIG } from "../react-app/lib/consts";

/** Today as YYYY-MM-DD in local time, to compare with set and ban dates. */
export function getTodayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Identifies a card across its printings. Names alone aren't enough ("Darth Vader"). */
export function getCardKey(
  card: { name?: unknown; subtitle?: unknown } | null | undefined
): string {
  const [name = "", inlineSubtitle = ""] = String(card?.name ?? "").split("|");
  const subtitle = card?.subtitle ? String(card.subtitle) : inlineSubtitle;
  return `${name.trim()}|${subtitle.trim()}`.toLowerCase();
}

/** Whether a set is in Premier on the given date. Only sets in SET_CONFIG count. */
export function isPremierSet(setCode: string, todayStr = getTodayIsoDate()): boolean {
  const cfg = SET_CONFIG[setCode.trim().toUpperCase()];
  if (!cfg) return false;
  if (cfg.dateRotatedOut && cfg.dateRotatedOut <= todayStr) return false;
  return !cfg.dateLegal || cfg.dateLegal <= todayStr;
}

const printingsByCache = new WeakMap<CardCache, Map<string, Set<string>>>();

function printingKey(card: RawCard): string {
  return `${String(card.type ?? "").toLowerCase()}|${getCardKey(card)}`;
}

/** Any printing makes a card playable, so an old one is legal if it was reprinted. */
export function hasPremierPrinting(
  card: RawCard | null | undefined,
  cardCache: CardCache,
  todayStr = getTodayIsoDate()
): boolean {
  if (!card?.name) return false;
  let printings = printingsByCache.get(cardCache);
  if (!printings) {
    printings = new Map();
    for (const [id, raw] of Object.entries(cardCache)) {
      if (!raw?.name) continue;
      const key = printingKey(raw);
      const set = String(raw.set ?? normalizeCardId(id).split("_")[0]);
      const sets = printings.get(key);
      if (sets) sets.add(set);
      else printings.set(key, new Set([set]));
    }
    printingsByCache.set(cardCache, printings);
  }
  return [...(printings.get(printingKey(card)) ?? [])].some((set) =>
    isPremierSet(set, todayStr)
  );
}
