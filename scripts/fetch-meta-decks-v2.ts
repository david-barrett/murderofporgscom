// Saves recent top 8 tournament decks to src/data/meta-decks-v2.json.
// Cards are stored as IDs and counts. The card cache supplies the rest.
// If the download fails or is too slow, the saved decks stay as they are, so that
// this API can't block a deploy.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { formatCardTypeLabel, parseMetaDeck, type Card, type CardCache } from '../src/lib/decks.ts';
import { findCardData } from '../src/lib/deckGrader.ts';
import { getCardKey, isPremierSet } from '../src/lib/legality.ts';

const DECK_COUNT = 100;
/** The API often takes about a minute. */
const TIME_LIMIT_MS = 90_000;
const API_URL = `https://swumetastats.com/api/decklists?placement=top8&take=${DECK_COUNT}`;

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/data');
const decksPath = path.join(dataDir, 'meta-decks-v2.json');

interface ApiDeck {
  leaderName?: string;
  standing?: number;
  matchRecord?: string;
  player?: { name?: string };
  tournament?: { name?: string; startDate?: string };
}

/**
 * IDs are read from image URLs, and some promo URLs have an odd format. Match
 * those cards by name instead, choosing a Premier printing if there is one.
 * Returns null if the card isn't in the cache.
 */
function resolveId(card: Card, cache: CardCache): string | null {
  if (/^[A-Z0-9]+_\d+$/.test(card.id) && findCardData(card.id, cache)) return card.id;
  const type = formatCardTypeLabel(card.type);
  const printings = Object.entries(cache).filter(
    ([, raw]) => raw.type === type && getCardKey(raw) === getCardKey(card)
  );
  const legal = printings.find(([, raw]) => isPremierSet(String(raw.set)));
  return (legal ?? printings[0])?.[0] ?? null;
}


async function fetchMetaDecks() {
  console.log('Fetching tournament meta decklists...');
  const cardCache = JSON.parse(fs.readFileSync(path.join(dataDir, 'card-cache.json'), 'utf8'));

  const response = await fetch(API_URL, { signal: AbortSignal.timeout(TIME_LIMIT_MS) });
  if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  const decklists: ApiDeck[] = (await response.json()).decklists ?? [];

  const saved: Record<string, unknown> = {};
  let skipped = 0;
  for (const deck of decklists) {
    const parsed = parseMetaDeck(deck, cardCache);
    const leaderName = deck.leaderName?.split('|')[0].trim() ?? '';
    // A card the cache doesn't know would skew the grades, so skip its deck.
    const compact = (cards: Card[]) =>
      cards.map((card) => ({ id: resolveId(card, cardCache), count: card.count }));
    const main = compact(parsed.main);
    const side = compact(parsed.side);
    const [leader, base] = compact([parsed.leader, parsed.base]);
    const hasUnknown = [leader, base, ...main, ...side].some((c) => !c.id);
    const wrongLeader = parsed.leader.name.split('|')[0].trim() !== leaderName;
    if (main.length === 0 || hasUnknown || wrongLeader) {
      skipped++;
      continue;
    }
    saved[`metaDeck_${Object.keys(saved).length + 1}`] = {
      metadata: {
        name: leaderName,
        author: deck.player?.name || 'Tournament Top 8',
        record: deck.matchRecord ?? '',
        standing: deck.standing ?? null,
        event: deck.tournament?.name ?? '',
        date: deck.tournament?.startDate?.slice(0, 10) ?? '',
      },
      leader: { id: leader.id },
      base: { id: base.id },
      deck: main,
      sideboard: side,
    };
  }

  const count = Object.keys(saved).length;
  if (count < decklists.length / 2 || count === 0) {
    throw new Error(`Only ${count} of ${decklists.length} decks were usable, so nothing was saved.`);
  }
  // One deck per line keeps the file small and its diffs readable.
  const lines = Object.entries(saved).map(([key, deck]) => `${JSON.stringify(key)}: ${JSON.stringify(deck)}`);
  fs.writeFileSync(decksPath, `{\n${lines.join(',\n')}\n}\n`);
  console.log(`Saved ${count} decks to src/data/meta-decks-v2.json (${skipped} skipped).`);
}

fetchMetaDecks().catch((err) => {
  if (fs.existsSync(decksPath)) {
    console.warn('Warning: top 8 deck download failed, using the saved decks:', err.message);
    return;
  }
  console.error('❌ Meta deck sync error:', err.message);
  process.exitCode = 1;
});
