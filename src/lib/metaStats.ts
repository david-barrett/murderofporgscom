import {
  type Card,
  type CardCache,
  CardType,
  type Deck,
  type DeckCard,
  type RawDeck,
  parseMetaDeck,
} from "./decks";
import { getCardKey } from "./legality";

// Works out what recent top 8 decks play, from the decks in meta-decks-v2.json.

/** Below this many saved decks, the numbers say too little to be evidence. */
export const MIN_DECKS_FOR_PROVEN = 20;

const COST_KEYS = ["1", "2", "3", "4", "5", "6+"];

interface MetaDeckEntry {
  deck: Deck;
  name: string;
  leaderKey: string;
  aspects: Set<string>;
  baseColor: string;
  main: Map<string, number>;
  side: Map<string, number>;
}

export interface MetaStats {
  deckCount: number;
  decks: MetaDeckEntry[];
  /** How many decks play each card in the main deck. */
  cardDecks: Map<string, number>;
  /** Cards in any main deck or sideboard. */
  known: Set<string>;
}

export interface DeckProfile {
  /** Average number of cards at each cost, scaled to the target size. */
  curve: Record<string, number>;
  units: number;
  events: number;
  upgrades: number;
  sampleSize: number;
  /** False when the decks have a different leader with similar colours. */
  sameLeader: boolean;
}

export interface CardUsage {
  /** 0 to 1: share of top 8 decks with this leader that play the card. */
  leaderShare: number;
  /** 0 to 1: share of top 8 decks in similar colours that play it. */
  colorShare: number;
  overallShare: number;
  leaderDecks: number;
  averageCopies: number;
  sideShare: number;
}

function costKey(cost: number): string {
  if (cost <= 1) return "1";
  return cost >= 6 ? "6+" : String(cost);
}

function countByKey(cards: DeckCard[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const key = getCardKey(card);
    counts.set(key, (counts.get(key) ?? 0) + (card.count || 1));
  }
  return counts;
}

export function buildMetaStats(
  metaDecks: Record<string, RawDeck>,
  cardCache: CardCache
): MetaStats {
  const decks: MetaDeckEntry[] = [];
  const cardDecks = new Map<string, number>();
  const known = new Set<string>();

  for (const raw of Object.values(metaDecks ?? {})) {
    const deck = parseMetaDeck(raw, cardCache);
    if (deck.main.length === 0) continue;
    const main = countByKey(deck.main);
    const side = countByKey(deck.side);
    for (const key of main.keys()) cardDecks.set(key, (cardDecks.get(key) ?? 0) + 1);
    for (const key of [...main.keys(), ...side.keys()]) known.add(key);
    decks.push({
      deck,
      name: String(raw.metadata?.name ?? deck.leader.name),
      leaderKey: getCardKey(deck.leader),
      aspects: new Set([...deck.leader.aspects, ...deck.base.aspects]),
      baseColor: deck.base.aspects[0] ?? "",
      main,
      side,
    });
  }
  return { deckCount: decks.length, decks, cardDecks, known };
}

/** Percentage of the main deck that appears in recent top 8 decks, or null without enough data. */
export function getProvenPercent(main: DeckCard[], stats?: MetaStats | null): number | null {
  if (!stats || stats.deckCount < MIN_DECKS_FOR_PROVEN) return null;
  let total = 0;
  let proven = 0;
  for (const card of main) {
    const count = card.count || card.quantity || 1;
    total += count;
    if (stats.cardDecks.has(getCardKey(card))) proven += count;
  }
  return total > 0 ? Math.round((proven / total) * 100) : null;
}

/** A base with no aspect is "None" to the player and the AI, and empty here. */
const toBaseColor = (aspect?: string) => (aspect === "None" ? "" : aspect);

type LeaderRef = { name?: string; subtitle?: string; aspects?: string[] };

/** Saved decks to learn from: the same leader and colour, then the leader, then similar colours. */
function getReferenceDecks(
  stats: MetaStats,
  leader: LeaderRef,
  baseColor?: string
): { decks: MetaDeckEntry[]; sameLeader: boolean } {
  const key = getCardKey(leader);
  const sameLeader = stats.decks.filter((d) => d.leaderKey === key);
  if (sameLeader.length > 0) {
    const sameColor = sameLeader.filter((d) => d.baseColor === toBaseColor(baseColor));
    return { decks: sameColor.length >= 2 ? sameColor : sameLeader, sameLeader: true };
  }
  return { decks: getSimilarColorDecks(stats, leader, baseColor), sameLeader: false };
}

function getSimilarColorDecks(
  stats: MetaStats,
  leader: LeaderRef,
  baseColor?: string
): MetaDeckEntry[] {
  const color = toBaseColor(baseColor);
  const wanted = new Set([...(leader.aspects ?? []), ...(color ? [color] : [])]);
  const needed = Math.max(1, Math.min(2, wanted.size));
  return stats.decks.filter(
    (d) => [...wanted].filter((aspect) => d.aspects.has(aspect)).length >= needed
  );
}

/** The curve and card type mix that top 8 decks with this leader use. */
export function getDeckProfile(
  stats: MetaStats | null | undefined,
  leader: LeaderRef,
  baseColor: string | undefined,
  targetSize: number
): DeckProfile | null {
  if (!stats) return null;
  const { decks, sameLeader } = getReferenceDecks(stats, leader, baseColor);
  if (decks.length === 0) return null;

  const curve: Record<string, number> = Object.fromEntries(COST_KEYS.map((k) => [k, 0]));
  let units = 0;
  let events = 0;
  let upgrades = 0;
  let total = 0;
  for (const { deck } of decks) {
    for (const card of deck.main) {
      total += card.count;
      curve[costKey(card.cost)] += card.count;
      if (card.type === CardType.EVENT) events += card.count;
      else if (card.type === CardType.UPGRADE) upgrades += card.count;
      else units += card.count;
    }
  }
  const scale = (n: number) => Math.round((n / total) * targetSize);
  for (const k of COST_KEYS) curve[k] = scale(curve[k]);
  return {
    curve,
    units: scale(units),
    events: scale(events),
    upgrades: scale(upgrades),
    sampleSize: decks.length,
    sameLeader,
  };
}

/** Returns a lookup of how recent top 8 decks use each card. */
export function createUsageLookup(
  stats: MetaStats,
  leader: LeaderRef,
  baseColor?: string
): (card: Pick<Card, "name" | "subtitle">) => CardUsage {
  const reference = getReferenceDecks(stats, leader, baseColor);
  const leaderDecks = reference.sameLeader ? reference.decks : [];
  const colorDecks = getSimilarColorDecks(stats, leader, baseColor);
  const copySource = leaderDecks.length > 0 ? leaderDecks : colorDecks;
  const share = (decks: MetaDeckEntry[], key: string, part: "main" | "side") =>
    decks.length > 0 ? decks.filter((d) => d[part].has(key)).length / decks.length : 0;

  return (card) => {
    const key = getCardKey(card);
    const copies = copySource.flatMap((d) => d.main.get(key) ?? []);
    return {
      leaderShare: share(leaderDecks, key, "main"),
      colorShare: share(colorDecks, key, "main"),
      overallShare: (stats.cardDecks.get(key) ?? 0) / Math.max(1, stats.deckCount),
      leaderDecks: leaderDecks.length,
      averageCopies:
        copies.length > 0 ? copies.reduce((a, b) => a + b, 0) / copies.length : 0,
      sideShare: share(copySource, key, "side"),
    };
  };
}

/** One number to rank cards by: same leader first, then same colours, then everything. */
export function getUsageScore(usage: CardUsage): number {
  return 100 * usage.leaderShare + 50 * usage.colorShare + 15 * usage.overallShare;
}

/** How many top 8 decks with this leader use each base aspect, or "None", most first. */
export function getBaseAspectUse(
  stats: MetaStats | null | undefined,
  leader: LeaderRef
): Array<[aspect: string, decks: number]> {
  const key = getCardKey(leader);
  const counts = new Map<string, number>();
  for (const d of stats?.decks ?? []) {
    if (d.leaderKey !== key) continue;
    const aspect = d.baseColor || "None";
    counts.set(aspect, (counts.get(aspect) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export interface SplashUse {
  decks: number;
  /** Decks with any main deck card that has an aspect the leader and base don't. */
  splashing: number;
  /** Average copies of those cards, in the decks that have them. */
  copies: number;
  /** The cards, with how many decks play each, most first. */
  cards: Array<{ key: string; id: string; name: string; decks: number }>;
}

/** How top 8 decks splash: all of them, or those with one leader and base aspect. */
export function getSplashUse(
  stats: MetaStats,
  leader?: LeaderRef,
  baseColor?: string
): SplashUse {
  const key = leader && getCardKey(leader);
  const decks = stats.decks.filter(
    (d) =>
      (!key || d.leaderKey === key) &&
      (baseColor === undefined || d.baseColor === toBaseColor(baseColor))
  );
  const cards = new Map<string, SplashUse["cards"][number]>();
  let splashing = 0;
  let copies = 0;
  for (const { deck, aspects } of decks) {
    const splash = deck.main.filter((card) => card.aspects.some((a) => !aspects.has(a)));
    if (splash.length > 0) splashing++;
    for (const card of splash) {
      copies += card.count;
      const cardKey = getCardKey(card);
      const seen = cards.get(cardKey) ?? { key: cardKey, id: card.id, name: card.name, decks: 0 };
      cards.set(cardKey, { ...seen, decks: seen.decks + 1 });
    }
  }
  return {
    decks: decks.length,
    splashing,
    copies: splashing > 0 ? copies / splashing : 0,
    cards: [...cards.values()].sort((a, b) => b.decks - a.decks),
  };
}

/** Leaders by how many of the saved decks they lead, most first. */
export function getLeaderShares(
  stats: MetaStats
): Array<{ name: string; percent: number; decks: MetaDeckEntry[] }> {
  const groups = new Map<string, MetaDeckEntry[]>();
  for (const d of stats.decks) {
    groups.set(d.leaderKey, [...(groups.get(d.leaderKey) ?? []), d]);
  }
  return [...groups.values()]
    .sort((a, b) => b.length - a.length)
    .map((decks) => {
      const { name, subtitle } = decks[0].deck.leader;
      return {
        name: subtitle && !name.includes("|") ? `${name}, ${subtitle}` : name,
        percent: Math.round((decks.length / stats.deckCount) * 100),
        decks,
      };
    });
}

/** The saved decks that share the most cards with this one, and how many copies they share. */
export function getClosestDecks(
  main: DeckCard[],
  stats: MetaStats,
  limit: number
): (MetaDeckEntry & { shared: number })[] {
  const own = countByKey(main);
  return stats.decks
    .map((entry) => {
      let shared = 0;
      for (const [key, count] of own) shared += Math.min(count, entry.main.get(key) ?? 0);
      return { entry, shared };
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, limit)
    .map(({ entry, shared }) => ({ ...entry, shared }));
}
