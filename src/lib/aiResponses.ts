import { type Deck, type DeckCard, normalizeCardId } from "./decks";
import { type AiCoachAnalysis, type AiGrade, getGrade } from "./deckGrader";
import { type SynergyCandidate, getAspectPenalty, getCardMaxCopies } from "./synergyFinder";
import type { SynergyAnalysisResult, SynergyRecommendation } from "./synergyFinder";

// Gemini is asked for a set JSON structure but can return anything. These
// functions keep the parts that fit, so the pages can render them safely.

type Fields = Record<string, unknown>;

function parseModelJson(raw: string): unknown {
  const clean = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(clean);
  } catch {
    return undefined;
  }
}

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  return typeof value === "number" ? String(value) : "";
}

function toTextList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : [value];
  return items.map(toText).filter(Boolean);
}

/** Read a list of objects as text fields, dropping any without the required ones. */
function toRows<K extends string>(
  value: unknown,
  keys: readonly K[],
  required: readonly K[]
): Array<Record<K, string>> {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isFields)
    .map(
      (item) =>
        Object.fromEntries(keys.map((key) => [key, toText(item[key])])) as Record<K, string>
    )
    .filter((row) => required.every((key) => row[key]));
}

/** What the coach's card swaps are checked against. */
export interface CoachCheck {
  deck: Deck;
  /** Every card that is legal in the deck's format, in any colour. */
  legalCards: SynergyCandidate[];
}

interface CardRef {
  name: string;
  count: number;
}

const toNameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

type NamedCard = { name: string; subtitle?: string };

/** The model may write "Name", "Name, Subtitle" or "Name | Subtitle". */
function findByName<T extends NamedCard>(cards: T[], name: string): T | undefined {
  const key = toNameKey(name);
  if (!key) return undefined;
  const title = (c: T) => c.name.split("|")[0];
  return (
    cards.find((c) => toNameKey(`${title(c)}${c.subtitle ?? ""}`) === key) ??
    cards.find((c) => toNameKey(title(c)) === key)
  );
}

function toCardRefs(value: unknown): CardRef[] {
  return (Array.isArray(value) ? value : [value]).filter(isFields).flatMap((item) => {
    const name = toText(item.name);
    const count = Math.trunc(Math.abs(Number(item.count ?? 1)));
    return name && count > 0 ? [{ name, count }] : [];
  });
}

const sumCopies = (cards: DeckCard[], name: string) => {
  const match = findByName(cards, name);
  return match ? match.count : 0;
};

/** Keep cuts that are in the main deck, with no more copies than it has. */
function checkCuts(refs: CardRef[], deck: Deck): CardRef[] {
  return refs.flatMap(({ name, count }) => {
    const card = findByName(deck.main, name);
    return card ? [{ name: getTitle(card), count: Math.min(count, card.count) }] : [];
  });
}

/** Keep adds that are legal and within the copy limit. */
function checkAdds(refs: CardRef[], check: CoachCheck, fromSideboard: boolean): CardRef[] {
  const { deck, legalCards } = check;
  return refs.flatMap(({ name, count }) => {
    if (fromSideboard && deck.side.length > 0) {
      const card = findByName(deck.side, name);
      return card ? [{ name: getTitle(card), count: Math.min(count, card.count) }] : [];
    }
    const card = findByName(legalCards, name);
    if (!card) return [];
    const title = getTitle(card);
    const used = sumCopies(deck.main, title) + sumCopies(deck.side, title);
    const allowed = Math.min(count, getCardMaxCopies(card.text) - used);
    return allowed > 0 ? [{ name: title, count: allowed }] : [];
  });
}

function getTitle(card: NamedCard): string {
  const [name, inlineSubtitle = ""] = card.name.split("|").map((part) => part.trim());
  const subtitle = card.subtitle || inlineSubtitle;
  return subtitle ? `${name}, ${subtitle}` : name;
}

const formatRefs = (refs: CardRef[], sign: "-" | "+") =>
  refs.map(({ name, count }) => `${sign}${count} ${name}`).join("; ");

/** Trim the longer side, so a swap keeps the deck the same size. */
function balance(cuts: CardRef[], adds: CardRef[]): [CardRef[], CardRef[]] {
  const total = (refs: CardRef[]) => refs.reduce((sum, r) => sum + r.count, 0);
  const size = Math.min(total(cuts), total(adds));
  const trim = (refs: CardRef[]) => {
    let left = size;
    return refs.flatMap((ref) => {
      const count = Math.min(ref.count, left);
      left -= count;
      return count > 0 ? [{ ...ref, count }] : [];
    });
  };
  return [trim(cuts), trim(adds)];
}

function readSwaps(
  value: unknown,
  cutField: string,
  addField: string,
  check: CoachCheck,
  fromSideboard: boolean
): Array<{ item: Fields; cut: string; add: string }> {
  if (!Array.isArray(value)) return [];
  return value.filter(isFields).flatMap((item) => {
    const [cuts, adds] = balance(
      checkCuts(toCardRefs(item[cutField]), check.deck),
      checkAdds(toCardRefs(item[addField]), check, fromSideboard)
    );
    if (cuts.length === 0) return [];
    return [{ item, cut: formatRefs(cuts, "-"), add: formatRefs(adds, "+") }];
  });
}

/** Comments by card ID, leaving out any for cards that aren't in the deck. */
function readCardComments(value: unknown, deck: Deck): Record<string, string> {
  const cards = [...deck.main, ...deck.side];
  const comments: Record<string, string> = {};
  for (const { name, comment } of toRows(value, ["name", "comment"], ["name", "comment"])) {
    const card = findByName(cards, name);
    if (card) comments[normalizeCardId(card.id)] ??= comment;
  }
  return comments;
}

/** The letter comes from the score, so that the two always agree. */
function readGrade(data: Fields): AiGrade | null {
  const score = typeof data.score === "number" ? data.score : NaN;
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  const rounded = Math.round(score);
  return {
    score: rounded,
    grade: getGrade(rounded),
    strengths: toTextList(data.strengths ?? []),
    weaknesses: toTextList(data.weaknesses ?? []),
  };
}

/**
 * Returns null if the reply has nothing worth showing. With a check, card swaps
 * are read as names and counts, and any the deck can't make are left out.
 */
export function parseCoachAnalysis(raw: string, check?: CoachCheck): AiCoachAnalysis | null {
  const data = parseModelJson(raw);
  if (data === undefined) {
    // Prose is still useful as a summary. Broken JSON isn't.
    const text = raw.trim();
    if (!text || /^(?:```|[{[])/.test(text)) return null;
    return {
      summary: text,
      mulligan: ["Review opening hand for turn 1-2 plays."],
      tactics: ["Deploy leader on-curve for maximum tempo."],
      sideboardPlan: [],
      suggestedChanges: [],
    };
  }
  if (!isFields(data)) return null;

  const summary = toText(data.summary);
  if (!summary) return null;
  if (check) {
    // A deck page without a grade is no use, so treat a reply without one as failed.
    const grade = readGrade(data);
    if (!grade) return null;
    return {
      ...grade,
      summary,
      mulligan: toTextList(data.mulligan),
      tactics: toTextList(data.tactics),
      sideboardPlan: readSwaps(data.sideboardPlan, "out", "in", check, true).flatMap(
        ({ item, cut, add }) => {
          const matchup = toText(item.matchup);
          const reason = toText(item.reason);
          return matchup ? [{ matchup, out: cut, in: add, ...(reason ? { reason } : {}) }] : [];
        }
      ),
      suggestedChanges: readSwaps(data.suggestedChanges, "cut", "add", check, false).map(
        ({ item, cut, add }) => ({ cut, add, reason: toText(item.reason) })
      ),
      cardComments: readCardComments(data.cardComments, check.deck),
    };
  }
  return {
    summary,
    mulligan: toTextList(data.mulligan),
    tactics: toTextList(data.tactics),
    sideboardPlan: toRows(data.sideboardPlan, ["matchup", "out", "in"], ["matchup"]),
    suggestedChanges: toRows(data.suggestedChanges, ["cut", "add", "reason"], ["cut", "add"]),
  };
}

/** What the AI was offered, to check its reply against. */
export interface SynergyOffer {
  pool: ReadonlyArray<{ id: string; name: string; aspects: string[] }>;
  bases: ReadonlyArray<{ id: string; aspect: string; text: string }>;
  leaderAspects: string[];
  /** The base aspects it could choose. Just one if the player set it. */
  aspects: string[];
  allowSplash: boolean;
}

/**
 * Returns null if no recommended card can be used. Cards are matched by ID, then
 * by name, and always come back with the pool's own ID and name. Cards that the
 * chosen base aspect can't play, or only at more than 2 extra, are left out.
 */
export function parseSynergyAnalysis(raw: string, offer: SynergyOffer): SynergyAnalysisResult | null {
  const data = parseModelJson(raw);
  if (!isFields(data)) return null;
  const { pool, bases, leaderAspects, aspects, allowSplash } = offer;

  const byId = new Map(pool.map((card) => [normalizeCardId(card.id), card]));
  const byName = new Map(pool.map((card) => [card.name.toLowerCase(), card]));
  const seen = new Set<string>();
  const picks: Array<{ aspects: string[]; rec: SynergyRecommendation }> = [];

  for (const rec of toRows(data.recommendedCards, ["id", "name", "role", "reason", "copies"], [])) {
    const card = byId.get(normalizeCardId(rec.id)) ?? byName.get(rec.name.toLowerCase());
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    const { role, reason } = rec;
    const copies = Math.min(3, Math.trunc(Number(rec.copies)) || 0);
    picks.push({
      aspects: card.aspects,
      rec: { id: card.id, name: card.name, role, reason, ...(copies > 0 ? { copies } : {}) },
    });
  }

  const penalty = (pick: { aspects: string[] }, aspect: string) =>
    getAspectPenalty(pick.aspects, [...leaderAspects, aspect]);
  const countFits = (aspect: string) => picks.filter((p) => penalty(p, aspect) === 0).length;
  const wanted = toText(data.baseAspect).toLowerCase();
  const baseAspect =
    aspects.length === 1
      ? aspects[0]
      : (aspects.find((a) => a.toLowerCase() === wanted) ??
        // Without a usable answer, the aspect that plays the most picks
        [...aspects].sort((a, b) => countFits(b) - countFits(a))[0]);

  const isPlayable = (pick: { aspects: string[] }) =>
    penalty(pick, baseAspect) <= (allowSplash ? 2 : 0);
  const recommendedCards = picks.filter(isPlayable).map((p) => p.rec);
  if (recommendedCards.length === 0) return null;
  const droppedCards = picks.filter((p) => !isPlayable(p)).map((p) => p.rec.name);

  const [choice] = toRows([data.recommendedBase], ["id", "reason"], ["id"]);
  const chosen = choice && bases.find((b) => b.id === normalizeCardId(choice.id));
  // A base of another aspect stands for the same ability in the right one. Its reason is left
  // out, as it may name the other.
  const base =
    chosen?.aspect === baseAspect
      ? chosen
      : chosen && bases.find((b) => b.aspect === baseAspect && b.text === chosen.text);
  const baseReason = base === chosen ? choice?.reason : "";
  return {
    recommendedBaseColor: baseAspect,
    strategy: toText(data.strategy),
    synergyThemes: toRows(data.synergyThemes, ["theme", "explanation"], ["theme"]),
    recommendedCards,
    ...(base ? { recommendedBase: { id: base.id, reason: baseReason ?? "" } } : {}),
    ...(droppedCards.length > 0 ? { droppedCards } : {}),
  };
}
