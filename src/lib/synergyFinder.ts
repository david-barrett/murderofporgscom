import {
  type CardCache,
  type Deck,
  type DeckCard,
  type RawCard,
  formatCardTypeLabel,
  getCardImageUrl,
  getLeaderBackImageUrl,
  normalizeCardId,
} from "./decks";
import {
  ETERNAL_BAN_LIST,
  PREMIER_BAN_LIST,
  SET_CONFIG,
} from "../react-app/lib/consts";
import { getCardKey, getTodayIsoDate } from "./legality";
import {
  type MetaStats,
  createUsageLookup,
  getDeckProfile,
  getBaseAspectUse,
  getSplashUse,
  getUsageScore,
} from "./metaStats";

export type SynergyFormat = "single_set" | "premier" | "next_premier" | "eternal";

// Sets from the 2025 cycle (Sets 4-6 + IBH) that rotate out when the next Premier cycle begins.
const NEXT_PREMIER_ROTATING_SETS = new Set(["JTL", "LOF", "IBH", "SEC"]);

export interface LeaderOption {
  id: string;
  name: string;
  subtitle?: string;
  set: string;
  number: string;
  aspects: string[];
  text?: string;
  back_text?: string;
  imageUrl: string | null;
  backImageUrl: string | null;
}

export interface SynergyCandidate {
  id: string;
  name: string;
  subtitle?: string;
  type: string;
  cost: number;
  arena: string;
  traits: string[];
  aspects: string[];
  set: string;
  number: string;
  text?: string;
  imageUrl: string | null;
  /** How well the card's text and traits match the leader. */
  relevanceScore: number;
  /** The part of relevanceScore that comes from the chosen base options. */
  optionScore?: number;
  /** How much recent top 8 decks play the card, favouring this leader. 0 without data. */
  metaScore?: number;
  /** Share of this leader's top 8 decks that play it, and how many decks that is from. */
  leaderShare?: number;
  leaderDecks?: number;
  overallShare?: number;
  averageCopies?: number;
  sideShare?: number;
  isSplash?: boolean;
  aspectPenalty?: number;
}

export interface BaseSynergyOptions {
  allowSplash?: boolean;
  baseTrait?: string;
  basePlanet?: string;
  /** True for a Force base, false for any other, or undefined to leave it open. */
  useForce?: boolean;
}

export interface SynergyOptions extends BaseSynergyOptions {
  /** The AI decides everything but the base aspect, which the player can still set. */
  aiMode: boolean;
  /** "Any" to let the AI pick, "None" for a base with no aspect, or an aspect. */
  baseAspect: string;
}

/**
 * The options to follow, from the page or a request. In AI mode the others are
 * ignored. Pages from before AI mode don't send it, so they get it if they set none.
 */
export function readSynergyOptions(raw: Partial<Record<keyof SynergyOptions, unknown>>): SynergyOptions {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const baseTrait = text(raw.baseTrait);
  const basePlanet = text(raw.basePlanet);
  const allowSplash = raw.allowSplash === true;
  const useForce = raw.useForce === true;
  const wanted = text(raw.baseAspect).toLowerCase();
  const baseAspect = BASE_ASPECTS.find((a) => a.toLowerCase() === wanted) ?? "Any";
  const aiMode =
    typeof raw.aiMode === "boolean"
      ? raw.aiMode
      : !(allowSplash || useForce || baseTrait || basePlanet);
  return aiMode
    ? { aiMode, baseAspect, allowSplash: true }
    : { aiMode, baseAspect, allowSplash, useForce, baseTrait, basePlanet };
}

export interface BuiltDeckCard {
  /** Has an aspect that the leader and base don't, so it costs more. */
  isSplash?: boolean;
  id: string;
  name: string;
  count: number;
  cost: number;
  type: string;
  arena: string;
  aspects: string[];
  imageUrl: string | null;
  isSynergyPick: boolean;
  set: string;
}

export interface BuiltDeckResult {
  chosenBaseColor?: string;
  cards: BuiltDeckCard[];
  sideboard: BuiltDeckCard[];
  totalCards: number;
  sideboardCount: number;
  unitCount: number;
  eventCount: number;
  upgradeCount: number;
  curve: Record<string, number>;
  /** Why each card is in the deck, by normalized card ID. Cards without a real reason are left out. */
  cardComments: Record<string, string>;
}

export interface SynergyRecommendation {
  id: string;
  name: string;
  role: string;
  reason: string;
  /** Copies to play, when the AI suggested a number. */
  copies?: number;
}

export interface SynergyTheme {
  theme: string;
  explanation: string;
}

export interface SynergyAnalysisResult {
  recommendedBaseColor?: string;
  strategy: string;
  synergyThemes: SynergyTheme[];
  recommendedCards: SynergyRecommendation[];
  /** The AI's choice from getBaseOptions. */
  recommendedBase?: { id: string; reason: string };
  /** Picks left out because they don't fit the base aspect. */
  droppedCards?: string[];
  /** 0 to 1, rolled once per answer, so that building again gives the same base. */
  baseRoll?: number;
}

/** Exclude Twin Suns sets (e.g. TS, TS26) for standard constructed/draft pools. */
export function isTwinSunsSet(setCode?: string | null): boolean {
  if (!setCode) return false;
  const clean = setCode.trim().toUpperCase();
  return clean === "TS" || /^TS\d+$/.test(clean);
}

/** Extract all Leader cards from the card cache, sorted alphabetically by name. */
export function getLeadersFromCache(cardCache: CardCache): LeaderOption[] {
  const leaders: LeaderOption[] = [];

  for (const [rawKey, raw] of Object.entries(cardCache || {})) {
    if (!raw || String(raw.type ?? "").toUpperCase() !== "LEADER") continue;
    const setCode = String(raw.set || "").toUpperCase();
    if (isTwinSunsSet(setCode)) continue;
    const id = normalizeCardId(raw.id || rawKey);
    const entry = { ...raw, id };
    leaders.push({
      id,
      name: String(raw.name || id),
      subtitle: raw.subtitle ? String(raw.subtitle) : undefined,
      set: setCode,
      number: String(raw.number || ""),
      aspects: Array.isArray(raw.aspects) ? raw.aspects.map(String) : [],
      text: raw.text ? String(raw.text) : undefined,
      back_text: raw.back_text ? String(raw.back_text) : undefined,
      imageUrl: getCardImageUrl(entry),
      backImageUrl: getLeaderBackImageUrl(entry),
    });
  }

  return leaders.sort((a, b) => a.name.localeCompare(b.name));
}

function isCardBanned(
  id: string,
  name: string,
  subtitle: string | undefined,
  banList: typeof PREMIER_BAN_LIST,
  todayStr: string
): boolean {
  const fullName = subtitle ? `${name}, ${subtitle}` : name;
  const nameLower = name.trim().toLowerCase();
  const fullNameLower = fullName.trim().toLowerCase();

  const direct = banList[id] || banList[name] || banList[fullName];
  if (
    direct &&
    direct.ban_date <= todayStr &&
    (!direct.unban_date || direct.unban_date > todayStr)
  ) {
    return true;
  }

  for (const entry of Object.values(banList)) {
    const entryName = entry.card_name.trim().toLowerCase();
    if (
      (entryName === fullNameLower || entryName === nameLower) &&
      entry.ban_date <= todayStr &&
      (!entry.unban_date || entry.unban_date > todayStr)
    ) {
      return true;
    }
  }

  return false;
}

function isSetLegalForFormat(
  setCode: string,
  format: SynergyFormat,
  targetSet: string,
  todayStr: string
): boolean {
  const setCfg = SET_CONFIG[setCode];

  if (format === "single_set") {
    return !targetSet || setCode === targetSet;
  }

  if (format === "premier") {
    if (setCfg?.dateRotatedOut && setCfg.dateRotatedOut <= todayStr) return false;
    if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) return false;
    return true;
  }

  if (format === "next_premier") {
    if (setCfg?.dateRotatedOut && setCfg.dateRotatedOut <= todayStr) return false;
    if (NEXT_PREMIER_ROTATING_SETS.has(setCode)) return false;
    // Upcoming sets (dateLegal > todayStr, e.g. Skywalker Legacy) ARE included in Next Premier
    return true;
  }

  // eternal
  if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) return false;
  return true;
}

/** Return true if cardCache contains at least one non-Twin-Suns card from a future/upcoming set. */
export function hasNextPremierPool(cardCache: CardCache): boolean {
  const todayStr = getTodayIsoDate();
  for (const raw of Object.values(cardCache || {})) {
    if (!raw?.set) continue;
    const code = String(raw.set).toUpperCase();
    if (isTwinSunsSet(code)) continue;
    const cfg = SET_CONFIG[code];
    if (!cfg || (cfg.dateLegal && cfg.dateLegal > todayStr)) {
      return true;
    }
  }
  return false;
}

/** Filter Leaders by format legality (single_set, premier, next_premier, eternal) and optional set code. */
export function filterLeadersByFormat(
  leaders: LeaderOption[],
  format: SynergyFormat,
  selectedSet = ""
): LeaderOption[] {
  const todayStr = getTodayIsoDate();
  const targetSet = selectedSet.trim().toUpperCase();

  return leaders.filter((leader) => {
    const setCode = leader.set.toUpperCase();
    if (isTwinSunsSet(setCode)) return false;
    if (!isSetLegalForFormat(setCode, format, targetSet, todayStr)) return false;

    if (format === "premier" || format === "next_premier") {
      return !isCardBanned(
        leader.id,
        leader.name,
        leader.subtitle,
        PREMIER_BAN_LIST,
        todayStr
      );
    }

    if (format === "eternal") {
      return !isCardBanned(
        leader.id,
        leader.name,
        leader.subtitle,
        ETERNAL_BAN_LIST,
        todayStr
      );
    }

    return true;
  });
}

/** Return ordered set codes available in SET_CONFIG / cardCache (excluding Twin Suns). */
export function getAvailableSets(cardCache: CardCache): Array<{ code: string; label: string }> {
  const cacheSets = new Set<string>();
  for (const raw of Object.values(cardCache || {})) {
    if (raw?.set) {
      const code = String(raw.set).toUpperCase();
      if (!isTwinSunsSet(code)) cacheSets.add(code);
    }
  }

  const ordered: Array<{ code: string; label: string }> = [];
  for (const [code, cfg] of Object.entries(SET_CONFIG)) {
    if (cacheSets.has(code)) {
      ordered.push({ code, label: `${code} — ${cfg.label}` });
      cacheSets.delete(code);
    }
  }
  for (const extra of Array.from(cacheSets).sort()) {
    ordered.push({ code: extra, label: extra });
  }
  return ordered;
}

/**
 * Scan cardCache (optionally scoped to format/selectedSet) for Base planet/location
 * subtitles that are explicitly referenced in card text (e.g. "if you control an Endor base").
 */
export function getBasePlanetsFromCache(
  cardCache: CardCache,
  format?: SynergyFormat,
  selectedSet = ""
): string[] {
  const allSubtitles = new Set<string>();
  const todayStr = getTodayIsoDate();
  const targetSet = selectedSet.trim().toUpperCase();
  const searchableTexts: string[] = [];

  for (const [rawKey, raw] of Object.entries(cardCache || {})) {
    if (!raw) continue;
    const typeUpper = String(raw.type ?? "").toUpperCase();
    if (typeUpper === "BASE") {
      if (raw.subtitle) {
        const sub = String(raw.subtitle).trim();
        if (sub) allSubtitles.add(sub);
      }
      continue;
    }

    const setCode = String(raw.set || "").toUpperCase();
    if (isTwinSunsSet(setCode)) continue;
    if (format && !isSetLegalForFormat(setCode, format, targetSet, todayStr)) {
      continue;
    }

    const id = normalizeCardId(raw.id || rawKey);
    const cardName = String(raw.name || "");
    const cardSubtitle = raw.subtitle ? String(raw.subtitle) : undefined;
    if (
      (format === "premier" || format === "next_premier") &&
      isCardBanned(id, cardName, cardSubtitle, PREMIER_BAN_LIST, todayStr)
    ) {
      continue;
    }
    if (
      format === "eternal" &&
      isCardBanned(id, cardName, cardSubtitle, ETERNAL_BAN_LIST, todayStr)
    ) {
      continue;
    }

    if (raw.text) searchableTexts.push(String(raw.text));
    if (raw.back_text) searchableTexts.push(String(raw.back_text));
  }

  const matched: string[] = [];
  for (const planet of allSubtitles) {
    const escaped = planet.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\s+base\\b`, "i");
    if (searchableTexts.some((t) => re.test(t))) {
      matched.push(planet);
    }
  }

  return matched.sort((a, b) => a.localeCompare(b));
}

const BASE_COLORS = ["Aggression", "Command", "Cunning", "Vigilance"];
/** "None" is a base with no aspect, such as Lake Country. */
export const BASE_ASPECTS = [...BASE_COLORS, "None"];

const SYNERGY_KEYWORDS = [
  "ambush",
  "sentinel",
  "shielded",
  "saboteur",
  "overwhelm",
  "restore",
  "raid",
  "grit",
  "smuggle",
  "bounty",
  "coordinate",
  "exploit",
  "piloting",
  "when played",
  "on attack",
  "when defeated",
  "exhaust",
  "ready",
  "experience",
  "shield",
  "damage",
  "heal",
  "draw",
  "resource",
  "capture",
  "discard",
];

/** What a card costs on top: 2 for each aspect icon the leader and base don't have. */
export function getAspectPenalty(cardAspects: string[], deckAspects: string[]): number {
  const allowed = new Set(deckAspects.map((a) => a.toLowerCase()));
  return cardAspects.filter((a) => !allowed.has(a.toLowerCase())).length * 2;
}

function scoreCandidateSynergy(
  leaderText: string,
  leaderTraits: string[],
  card: RawCard,
  baseOptions: BaseSynergyOptions = {}
): number {
  const cardText = `${card.text ?? ""} ${card.name ?? ""}`.toLowerCase();
  const cardTraits: string[] = Array.isArray(card.traits)
    ? card.traits.map((t: unknown) => String(t).toLowerCase())
    : [];

  let score = 0;

  for (const kw of SYNERGY_KEYWORDS) {
    if (leaderText.includes(kw) && cardText.includes(kw)) {
      score += 5;
    }
  }

  for (const trait of cardTraits) {
    if (leaderText.includes(trait) || leaderTraits.includes(trait)) {
      score += 4;
    }
  }

  const baseTraitClean = baseOptions.baseTrait?.trim().toLowerCase();
  if (baseTraitClean) {
    if (cardTraits.includes(baseTraitClean)) score += 6;
    if (cardText.includes(baseTraitClean)) score += 5;
  }

  const basePlanetClean = baseOptions.basePlanet?.trim().toLowerCase();
  if (basePlanetClean) {
    if (cardText.includes(basePlanetClean)) score += 8;
    if (cardTraits.includes(basePlanetClean)) score += 6;
  }

  if (baseOptions.useForce) {
    if (cardTraits.includes("force")) score += 5;
    if (cardText.includes("the force") || cardText.includes("use the force")) {
      score += 7;
    }
  }

  // Reward cards that share meaningful non-stopword terms with the leader's ability
  const leaderTokens = new Set(
    leaderText
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !["when", "this", "unit", "that", "with", "from", "your", "card", "each", "cost"].includes(w))
  );
  for (const token of leaderTokens) {
    if (cardText.includes(token)) {
      score += 2;
    }
  }

  return score;
}

/** Tournament use comes first. Text match mostly orders cards that no top 8 deck plays. */
function getRankScore(card: SynergyCandidate): number {
  if (card.metaScore === undefined) return card.relevanceScore;
  return (
    card.metaScore +
    Math.min(card.relevanceScore, 20) * 0.25 +
    // The trait, planet or Force options were asked for, so they count for about as much as popularity.
    (card.optionScore ?? 0) * 10
  );
}

/**
 * Filter cardCache to legal, in-aspect (or optional 1-aspect splash) non-Leader/non-Base cards
 * for the chosen leader, optional base aspect color, base options, and format.
 */
export function filterLegalSynergyPool(params: {
  cardCache: CardCache;
  leader: {
    id?: string;
    name?: string;
    subtitle?: string;
    aspects?: string[];
    text?: string;
    back_text?: string;
    traits?: string[];
  };
  baseAspect?: string;
  baseOptions?: BaseSynergyOptions;
  format: SynergyFormat;
  selectedSet?: string;
  maxCandidates?: number;
  metaStats?: MetaStats | null;
}): SynergyCandidate[] {
  const {
    cardCache,
    leader,
    baseAspect = "",
    baseOptions = {},
    format,
    selectedSet = "",
    maxCandidates,
    metaStats,
  } = params;

  const todayStr = getTodayIsoDate();
  const allowedAspects = new Set<string>(
    (leader.aspects ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean)
  );
  if (baseAspect && baseAspect.toLowerCase() !== "any") {
    allowedAspects.add(baseAspect.trim().toLowerCase());
  }

  const leaderText = `${leader.text ?? ""} ${leader.back_text ?? ""}`.toLowerCase();
  const leaderTraits = (leader.traits ?? []).map((t) => t.toLowerCase());
  const targetSet = selectedSet.trim().toUpperCase();

  const candidates: SynergyCandidate[] = [];
  const seenCards = new Set<string>();
  const getUsage = metaStats
    ? createUsageLookup(
        metaStats,
        leader,
        baseAspect && baseAspect.toLowerCase() !== "any" ? baseAspect : undefined
      )
    : null;

  for (const [rawKey, raw] of Object.entries(cardCache || {})) {
    if (!raw) continue;
    const typeUpper = String(raw.type ?? "").toUpperCase();
    if (typeUpper === "LEADER" || typeUpper === "BASE") continue;

    const id = normalizeCardId(raw.id || rawKey);
    const setCode = String(raw.set || "").toUpperCase();
    if (isTwinSunsSet(setCode)) continue;
    if (!isSetLegalForFormat(setCode, format, targetSet, todayStr)) continue;

    const cardName = String(raw.name || "");
    const cardSubtitle = raw.subtitle ? String(raw.subtitle) : undefined;
    if (
      (format === "premier" || format === "next_premier") &&
      isCardBanned(id, cardName, cardSubtitle, PREMIER_BAN_LIST, todayStr)
    ) {
      continue;
    }
    if (
      format === "eternal" &&
      isCardBanned(id, cardName, cardSubtitle, ETERNAL_BAN_LIST, todayStr)
    ) {
      continue;
    }

    const cardAspects: string[] = Array.isArray(raw.aspects)
      ? raw.aspects.map(String)
      : [];

    // "Any" allows one more aspect, whichever suits the card best.
    const isAny = !baseAspect || baseAspect.toLowerCase() === "any";
    const aspectPenalty =
      isAny && allowedAspects.size === 0
        ? 0
        : isAny
          ? Math.min(
              ...BASE_COLORS.map((c) => getAspectPenalty(cardAspects, [...allowedAspects, c]))
            )
          : getAspectPenalty(cardAspects, [...allowedAspects]);
    if (aspectPenalty > (baseOptions.allowSplash ? 2 : 0)) continue;

    // A reprinted card is one card, so only offer its first legal printing.
    const cardKey = getCardKey(raw);
    if (seenCards.has(cardKey)) continue;
    seenCards.add(cardKey);

    const usage = getUsage?.({ name: cardName, subtitle: cardSubtitle });
    const relevanceScore = scoreCandidateSynergy(
      leaderText,
      leaderTraits,
      raw,
      baseOptions
    );
    const entry = { ...raw, id };

    candidates.push({
      id,
      name: String(raw.name || id),
      subtitle: raw.subtitle ? String(raw.subtitle) : undefined,
      type: String(raw.type || "Unit"),
      cost: Number(raw.cost ?? 0),
      arena: String(raw.arena || raw.arenas?.[0] || "None"),
      traits: Array.isArray(raw.traits) ? raw.traits.map(String) : [],
      aspects: cardAspects,
      set: setCode,
      number: String(raw.number || ""),
      text: raw.text ? String(raw.text) : undefined,
      imageUrl: getCardImageUrl(entry),
      relevanceScore,
      ...(usage
        ? {
            metaScore: getUsageScore(usage),
            optionScore: relevanceScore - scoreCandidateSynergy(leaderText, leaderTraits, raw),
            leaderShare: usage.leaderShare,
            leaderDecks: usage.leaderDecks,
            overallShare: usage.overallShare,
            averageCopies: usage.averageCopies,
            sideShare: usage.sideShare,
          }
        : {}),
      isSplash: aspectPenalty > 0,
      aspectPenalty,
    });
  }

  candidates.sort((a, b) => {
    return (
      getRankScore(b) - getRankScore(a) ||
      a.cost - b.cost ||
      a.name.localeCompare(b.name)
    );
  });

  return typeof maxCandidates === "number" && maxCandidates > 0
    ? candidates.slice(0, maxCandidates)
    : candidates;
}

/** Traits with enough cards to build around, most common first. */
export function getCommonTraits(pool: SynergyCandidate[], minCards = 5): string[] {
  const counts = new Map<string, number>();
  for (const trait of pool.flatMap((c) => [...new Set(c.traits)])) {
    counts.set(trait, (counts.get(trait) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= minCards)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([trait]) => trait);
}

/** Deterministic keyword/trait synergy fallback when LLM is unavailable. */
export function buildHeuristicSynergies(params: {
  leader: LeaderOption;
  baseAspect: string;
  format: SynergyFormat;
  selectedSet?: string;
  candidates: SynergyCandidate[];
  metaStats?: MetaStats | null;
  aspects?: string[];
}): SynergyAnalysisResult {
  const { leader, format, selectedSet, metaStats } = params;
  const isAnyColor = !params.baseAspect || params.baseAspect.toLowerCase() === "any";
  // With "Any", settle on a colour first so that every pick fits in one deck.
  const baseAspect = isAnyColor
    ? chooseBaseColor({ pool: params.candidates, leader, metaStats, aspects: params.aspects })
    : params.baseAspect;
  const candidates = scopePoolToColor(params.candidates, leader.aspects, baseAspect, false);
  const scopeLabel =
    format === "single_set"
      ? `Set ${selectedSet || "Selected"}`
      : format === "premier"
        ? "Premier"
        : format === "next_premier"
          ? "Next Set Premier"
          : "Eternal";

  const colorLabel = baseAspect === "None" ? "Leader aspect" : baseAspect;
  const usesTopDecks = candidates.some((c) => c.leaderShare);

  const top = candidates.slice(0, 12);
  return {
    recommendedBaseColor: baseAspect,
    strategy: `Heuristic Synergy Scan for ${leader.name}${leader.subtitle ? ` (${leader.subtitle})` : ""} with ${colorLabel} in ${scopeLabel}. ${
      usesTopDecks
        ? `Highlighting the cards that recent top 8 ${leader.name} decks play most.`
        : `Highlighting cards with direct keyword, trait, and ability-text overlap with ${leader.name}'s front and deployed abilities.`
    }`,
    synergyThemes: [
      {
        theme: "Leader Ability & Keyword Overlap",
        explanation: leader.text || leader.back_text || "Prioritize cards that trigger or amplify the Leader's deployment and action abilities.",
      },
      {
        theme: `${colorLabel} Curve Support`,
        explanation: `Fill early turns with efficient ${colorLabel} units and interaction legal in ${scopeLabel}.`,
      },
    ],
    recommendedCards: top.map((c) => ({
      id: c.id,
      name: c.name,
      role: c.type === "Event" ? "Interaction" : c.cost <= 2 ? "Early Curve" : "Core Synergy",
      reason: c.leaderShare
        ? `Played in ${Math.round(c.leaderShare * 100)}% of ${leader.name}'s recent top 8 decks${c.text ? `: "${c.text.slice(0, 90)}${c.text.length > 90 ? "..." : ""}"` : "."}`
        : c.relevanceScore > 0
          ? `Shares mechanics or traits with ${leader.name}${c.text ? `: "${c.text.slice(0, 90)}${c.text.length > 90 ? "..." : ""}"` : "."}`
          : `Legal ${c.aspects.join("/")} ${c.type.toLowerCase()} (${c.cost}c) fitting ${colorLabel} curve.`,
    })),
  };
}

/** Keep the cards a leader and base colour can play, marking splash cards. */
function scopePoolToColor(
  pool: SynergyCandidate[],
  leaderAspects: string[],
  baseColor: string,
  allowSplash: boolean
): SynergyCandidate[] {
  return pool
    .map((c) => {
      const aspectPenalty = getAspectPenalty(c.aspects, [...leaderAspects, baseColor]);
      return { ...c, aspectPenalty, isSplash: aspectPenalty > 0 };
    })
    .filter((c) => c.aspectPenalty <= (allowSplash ? 2 : 0));
}

/** The cards the AI may pick from, by which base aspects can play them. */
export interface SynergyPool {
  /** Playable with every base on offer. */
  shared: SynergyCandidate[];
  /** Playable only with a base of this aspect. Empty when the aspect is settled. */
  byAspect: Array<{ aspect: string; cards: SynergyCandidate[] }>;
  /** One aspect icon away from playable, whatever the base. */
  splash: SynergyCandidate[];
}

/** Split a pool, which is in order of strength, keeping the best cards of each group. */
export function groupSynergyPool(
  pool: SynergyCandidate[],
  leaderAspects: string[],
  aspects: string[]
): SynergyPool {
  const isSettled = aspects.length === 1;
  const fits = (c: SynergyCandidate, aspect: string) =>
    getAspectPenalty(c.aspects, [...leaderAspects, aspect]) === 0;
  return {
    shared: pool.filter((c) => aspects.every((a) => fits(c, a))).slice(0, isSettled ? 450 : 170),
    byAspect: isSettled
      ? []
      : aspects
          .filter((a) => a !== "None")
          .map((aspect) => ({
            aspect,
            cards: pool.filter((c) => fits(c, aspect) && !fits(c, "None")).slice(0, 70),
          })),
    splash: pool.filter((c) => c.isSplash && !aspects.some((a) => fits(c, a))).slice(0, isSettled ? 20 : 15),
  };
}

/** The base colour this leader wins with, or else the one with the strongest card pool. */
export function chooseBaseColor(params: {
  pool: SynergyCandidate[];
  leader: { name?: string; subtitle?: string; aspects?: string[] };
  metaStats?: MetaStats | null;
  recommendedCards?: SynergyRecommendation[];
  /** The base aspects that the format has. */
  aspects?: string[];
}): string {
  const { pool, leader, metaStats, recommendedCards = [], aspects = BASE_ASPECTS } = params;
  const popular = getBaseAspectUse(metaStats, leader).find(([a]) => aspects.includes(a))?.[0];
  if (popular) return popular;

  const recIds = new Set(recommendedCards.map((r) => r.id.toUpperCase()));
  const recNames = new Set(recommendedCards.map((r) => r.name.toLowerCase()));
  let bestColor = "Cunning";
  let bestScore = -1;
  for (const color of BASE_COLORS) {
    let score = 0;
    for (const c of scopePoolToColor(pool, leader.aspects ?? [], color, false)) {
      const isRec = recIds.has(c.id.toUpperCase()) || recNames.has(c.name.toLowerCase());
      score += isRec ? 20 + c.relevanceScore : c.relevanceScore > 0 ? 2 : 0;
      score += (c.metaScore ?? 0) / 10;
    }
    if (score > bestScore) {
      bestScore = score;
      bestColor = color;
    }
  }
  return bestColor;
}

export interface BaseOption {
  id: string;
  name: string;
  planet: string;
  /** "None" for a base without one. */
  aspect: string;
  hp: number;
  text: string;
  /** How many of this leader's top 8 decks use it, or one that plays the same. */
  leaderDecks: number;
}

interface BaseParams {
  cardCache: CardCache;
  baseColor?: string;
  basePlanet?: string;
  useForce?: boolean;
  /** False leaves out bases that only help a deck with splash cards. */
  allowSplash?: boolean;
  format: SynergyFormat;
  selectedSet?: string;
  leader?: { name?: string; subtitle?: string };
  metaStats?: MetaStats | null;
  /** Picks between bases that play the same. Pass a fixed one for a repeatable pick. */
  random?: () => number;
}

const ignoresPenalty = (base: BaseOption) => /ignoring \d+ of its .*aspect penalt/i.test(base.text);
const givesForce = (base: BaseOption) => /the force is with you/i.test(base.text);

/** Every base the deck could use, within the player's Force and planet options. */
function getLegalBases(params: BaseParams): BaseOption[] {
  const { cardCache, format, metaStats, leader } = params;
  const color = params.baseColor?.toLowerCase() || "any";
  const planet = params.basePlanet?.trim().toLowerCase() ?? "";
  const targetSet = params.selectedSet?.trim().toUpperCase() ?? "";
  const todayStr = getTodayIsoDate();
  const leaderKey = leader ? getCardKey(leader) : "";

  // Only this leader's decks count: other leaders want different things from a base.
  const uses = new Map<string, number>();
  for (const d of metaStats?.decks ?? []) {
    if (d.leaderKey !== leaderKey) continue;
    const key = getCardKey(d.deck.base);
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }

  const isLegal = (raw: RawCard, id: string, inFormat: SynergyFormat) => {
    const setCode = String(raw.set || "").toUpperCase();
    if (isTwinSunsSet(setCode)) return false;
    if (!isSetLegalForFormat(setCode, inFormat, targetSet, todayStr)) return false;
    const banList = inFormat === "eternal" ? ETERNAL_BAN_LIST : PREMIER_BAN_LIST;
    return (
      inFormat === "single_set" ||
      !isCardBanned(id, String(raw.name ?? ""), raw.subtitle, banList, todayStr)
    );
  };

  const list = (inFormat: SynergyFormat): BaseOption[] =>
    Object.entries(cardCache || {}).flatMap(([key, raw]) => {
      if (!raw || String(raw.type ?? "").toUpperCase() !== "BASE") return [];
      const id = normalizeCardId(raw.id || key);
      if (!isLegal(raw, id, inFormat)) return [];
      const aspect = String((Array.isArray(raw.aspects) && raw.aspects[0]) || "None");
      if (color !== "any" && aspect.toLowerCase() !== color) return [];
      const text = String(raw.text ?? "").replace(/\s+/g, " ").trim();
      // The builder always makes 50 cards, so these bases would make it illegal or odd.
      if (/minimum deck size/i.test(text)) return [];
      return {
        id,
        name: String(raw.name ?? ""),
        planet: String(raw.subtitle ?? ""),
        aspect,
        hp: Number(raw.hp ?? 0),
        text,
        leaderDecks: uses.get(getCardKey(raw)) ?? 0,
      };
    });

  const narrow = (bases: BaseOption[], keep: (base: BaseOption) => boolean) => {
    const kept = bases.filter(keep);
    return kept.length > 0 ? kept : bases;
  };
  const inFormat = list(format);
  // A single set may have no base in this colour. Any base can be used in limited.
  let bases = inFormat.length > 0 ? inFormat : list("premier");
  if (planet) bases = narrow(bases, (b) => b.planet.toLowerCase() === planet);
  if (params.useForce !== undefined) {
    bases = narrow(bases, (b) => givesForce(b) === params.useForce);
  }
  if (params.allowSplash === false) bases = narrow(bases, (b) => !ignoresPenalty(b));
  return bases;
}

/**
 * A short list of bases to choose from: one for each ability, and the plain ones
 * with the most HP. Of bases that play the same, a random one is listed. They only
 * count as different for their planet if a card in the pool cares about it.
 */
export function getBaseOptions(
  params: BaseParams & { pool?: Array<{ text?: string }> }
): BaseOption[] {
  const { pool = [], random = Math.random } = params;
  const poolText = pool.map((c) => c.text ?? "").join("\n").toLowerCase();
  const bases = getLegalBases(params);
  const groups = new Map<string, BaseOption[]>();
  for (const base of bases) {
    const isWorse = (b: BaseOption) => b.aspect === base.aspect && !b.text && b.hp > base.hp;
    if (!base.text && bases.some(isWorse)) continue;
    const matters = base.planet && poolText.includes(`${base.planet.toLowerCase()} base`);
    const key = [base.aspect, base.hp, base.text, matters ? base.planet : ""].join("|");
    groups.set(key, [...(groups.get(key) ?? []), base]);
  }
  const byAspect = (a: BaseOption[], b: BaseOption[]) => a[0].aspect.localeCompare(b[0].aspect);
  return [...groups.values()].sort(byAspect).map((group) => ({
    ...group[Math.min(group.length - 1, Math.floor(random() * group.length))],
    // Printings of one base share a count, so add it once
    leaderDecks: [...new Map(group.map((b) => [getCardKey({ name: b.name, subtitle: b.planet }), b.leaderDecks])).values()].reduce(
      (sum, decks) => sum + decks,
      0
    ),
  }));
}

/**
 * The AI's base if it is legal here. Otherwise the kind this leader's top 8 decks
 * use most, or else a plain base with the most HP.
 */
export function pickLegalBase(params: BaseParams & { recommendedBaseId?: string }): string {
  const recommended = getLegalBases(params).find((b) => b.id === params.recommendedBaseId);
  if (recommended) return recommended.id;
  const [best] = getBaseOptions(params).sort(
    (a, b) =>
      b.leaderDecks - a.leaderDecks ||
      Number(givesForce(a)) - Number(givesForce(b)) ||
      Number(a.text !== "") - Number(b.text !== "") ||
      b.hp - a.hp
  );
  return best?.id ?? "";
}

/**
 * Why the deck has this base: the AI's reason if it is about this base, or else a
 * plain fact, since the deck may not have the base the AI named.
 */
export function getBaseReason(
  cardCache: CardCache,
  baseId: string,
  recommended?: { id: string; reason: string }
): string {
  const base = cardCache[baseId];
  if (!base) return "";
  const reason = recommended?.id === baseId ? recommended.reason : "";
  const namesAnother = Object.values(cardCache).some(
    (c) => c?.type === "Base" && c.name !== base.name && reason.includes(String(c.name))
  );
  if (reason && !namesAnother) return reason;

  const text = String(base.text ?? "").replace(/\s+/g, " ").trim();
  return text
    ? `It has ${base.hp} HP and this ability: ${text}`
    : `It's a plain base with ${base.hp} HP and no drawbacks.`;
}

export function getCardMaxCopies(text?: string): number {
  const match = String(text ?? "").match(
    /a deck can have up to (\d+) copies of this card/i
  );
  return match ? parseInt(match[1], 10) : 3;
}

function costBucketKey(cost: number): string {
  if (cost <= 1) return "1";
  if (cost >= 6) return "6+";
  return String(cost);
}

const DEFAULT_CURVE: Record<string, number> = {
  "1": 5,
  "2": 13,
  "3": 11,
  "4": 8,
  "5": 6,
  "6+": 7,
};

/**
 * With top 8 decks for the leader, recommended cards fill at most this share, and
 * the cards those decks play fill the rest. Without any, the picks fill the deck.
 */
const MAX_RECOMMENDED_SHARE = 0.8;

/** How often top 8 decks play a card, for cards the AI didn't comment on. */
function describeTop8Use(
  card: Pick<SynergyCandidate, "leaderShare" | "overallShare">,
  leaderName = "this leader"
): string {
  const say = (share: number, whose: string) =>
    share > 0 ? `In ${Math.max(1, Math.round(share * 100))}% of ${whose} top 8 decks.` : "";
  return (
    say(card.leaderShare ?? 0, `recent ${leaderName}`) || say(card.overallShare ?? 0, "all recent")
  );
}

const sortBuiltCards = (cards: Iterable<BuiltDeckCard>) =>
  [...cards].sort(
    (a, b) => a.cost - b.cost || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  );

/** Add the totals, curve and text to a list of cards, whose costs include any aspect penalty. */
function finishDeck(
  parts: Pick<BuiltDeckResult, "chosenBaseColor" | "cards" | "sideboard" | "cardComments">
): BuiltDeckResult {
  const cards = sortBuiltCards(parts.cards);
  const sideboard = sortBuiltCards(parts.sideboard);
  const sum = (list: BuiltDeckCard[]) => list.reduce((total, c) => total + c.count, 0);
  const countType = (type: string) => sum(cards.filter((c) => c.type === type));
  const curve: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6+": 0 };
  for (const c of cards) curve[costBucketKey(c.cost)] += c.count;
  const sideboardCount = sum(sideboard);

  return {
    ...parts,
    cards,
    sideboard,
    totalCards: sum(cards),
    sideboardCount,
    unitCount: countType("Unit"),
    eventCount: countType("Event"),
    upgradeCount: countType("Upgrade"),
    curve,
  };
}

/**
 * Show a deck from a link as a built deck, without changing its cards. Links hold
 * only cards and counts, so the comments say how often top 8 decks play each card.
 */
export function describeLinkedDeck(deck: Deck, metaStats?: MetaStats | null): BuiltDeckResult {
  const chosenBaseColor = deck.base.aspects[0] ?? "None";
  const deckAspects = [...deck.leader.aspects, ...deck.base.aspects];
  const getUsage = metaStats ? createUsageLookup(metaStats, deck.leader, chosenBaseColor) : null;
  const cardComments: Record<string, string> = {};
  const toBuiltCard = (card: DeckCard): BuiltDeckCard => {
    const comment = getUsage ? describeTop8Use(getUsage(card), deck.leader.name) : "";
    if (comment) cardComments[normalizeCardId(card.id)] = comment;
    const penalty = getAspectPenalty(card.aspects, deckAspects);
    return {
      ...(penalty > 0 ? { isSplash: true } : {}),
      id: card.id,
      name: card.name || card.id,
      count: card.count,
      cost: card.cost + penalty,
      type: formatCardTypeLabel(card.type),
      arena: card.arena,
      aspects: card.aspects,
      imageUrl: getCardImageUrl(card),
      isSynergyPick: false,
      set: card.set,
    };
  };
  return finishDeck({
    chosenBaseColor,
    cards: deck.main.map(toBuiltCard),
    sideboard: deck.side.map(toBuiltCard),
    cardComments,
  });
}

/**
 * Build a 50-card deck around the recommended cards. The curve and card types
 * follow recent top 8 decks with this leader, or a standard deck without any.
 */
export function buildSynergyDeck(params: {
  recommendedCards: SynergyRecommendation[];
  legalPool: SynergyCandidate[];
  leader?: { name?: string; subtitle?: string };
  leaderAspects?: string[];
  baseAspect?: string;
  recommendedBaseColor?: string;
  allowSplash?: boolean;
  targetSize?: number;
  metaStats?: MetaStats | null;
}): BuiltDeckResult {
  const {
    recommendedCards,
    legalPool,
    leaderAspects = [],
    baseAspect = "Any",
    allowSplash = false,
    targetSize = 50,
    metaStats,
  } = params;
  const leader = { ...params.leader, aspects: leaderAspects };

  let chosenBaseColor =
    baseAspect && baseAspect.toLowerCase() !== "any" ? baseAspect : undefined;
  let scopedPool = legalPool;
  if (!chosenBaseColor) {
    chosenBaseColor =
      BASE_ASPECTS.find((c) => c.toLowerCase() === params.recommendedBaseColor?.toLowerCase()) ??
      chooseBaseColor({ pool: legalPool, leader, metaStats, recommendedCards });
    scopedPool = scopePoolToColor(legalPool, leaderAspects, chosenBaseColor, allowSplash);
  }

  const profile = getDeckProfile(metaStats, leader, chosenBaseColor, targetSize);
  const targetCurve = profile?.curve ?? DEFAULT_CURVE;
  const defaultUnits = Math.round(targetSize * 0.74); // ~37
  const defaultEvents = Math.round(targetSize * 0.18); // ~9
  const targetTypeCaps = profile
    ? { Unit: profile.units, Event: profile.events, Upgrade: profile.upgrades }
    : {
        Unit: defaultUnits,
        Event: defaultEvents,
        Upgrade: Math.max(2, targetSize - defaultUnits - defaultEvents), // ~4
      };

  const curve: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6+": 0 };
  const typeCounts = { Unit: 0, Event: 0, Upgrade: 0 };
  const addedCounts = new Map<string, number>();
  const builtMap = new Map<string, BuiltDeckCard>();
  const cardComments: Record<string, string> = {};
  const addComment = (card: SynergyCandidate, rec?: SynergyRecommendation) => {
    const comment = rec?.reason
      ? `Synergy pick: ${rec.reason}`
      : describeTop8Use(card, params.leader?.name);
    if (comment) cardComments[normalizeCardId(card.id)] ??= comment;
  };
  let totalCards = 0;

  const poolById = new Map<string, SynergyCandidate>();
  const poolByName = new Map<string, SynergyCandidate>();
  for (const c of scopedPool) {
    poolById.set(c.id.toUpperCase(), c);
    if (!poolByName.has(c.name.toLowerCase())) {
      poolByName.set(c.name.toLowerCase(), c);
    }
  }

  const normalizeType = (rawType: string): "Unit" | "Event" | "Upgrade" => {
    const up = rawType.toUpperCase();
    if (up === "EVENT") return "Event";
    if (up === "UPGRADE") return "Upgrade";
    return "Unit";
  };

  const addCopies = (
    card: SynergyCandidate,
    desiredCopies: number,
    isSynergyPick: boolean,
    /** How far past the curve and type targets this may go. Infinity ignores them. */
    slack: number,
    rec?: SynergyRecommendation
  ) => {
    if (totalCards >= targetSize) return;
    const nameKey = getCardKey(card);
    const maxAllowed = getCardMaxCopies(card.text);
    const current = addedCounts.get(nameKey) ?? 0;
    if (current >= maxAllowed) return;

    const cardType = normalizeType(card.type);
    const effectiveCost = card.cost + (card.aspectPenalty ?? 0);
    const bucket = costBucketKey(effectiveCost);

    let toAdd = Math.min(desiredCopies, maxAllowed - current, targetSize - totalCards);
    const typeRoom = targetTypeCaps[cardType] + slack - typeCounts[cardType];
    const curveRoom = targetCurve[bucket] + slack - curve[bucket];
    toAdd = Math.min(toAdd, typeRoom, curveRoom);
    if (toAdd <= 0) return;

    addedCounts.set(nameKey, current + toAdd);
    totalCards += toAdd;
    typeCounts[cardType] += toAdd;
    curve[bucket] += toAdd;

    addComment(card, rec);
    const existing = builtMap.get(nameKey);
    if (existing) {
      existing.count += toAdd;
    } else {
      builtMap.set(nameKey, {
        ...(card.isSplash ? { isSplash: true } : {}),
        id: card.id,
        name: card.name,
        count: toAdd,
        cost: effectiveCost,
        type: cardType,
        arena: card.arena,
        aspects: card.aspects,
        imageUrl: card.imageUrl,
        isSynergyPick,
        set: card.set,
      });
    }
  };

  // Pass 1: the recommended cards, in order
  const seenSynergyCards = new Set<string>();
  const recommendedLimit = targetSize * (profile?.sameLeader ? MAX_RECOMMENDED_SHARE : 1);
  for (const rec of recommendedCards) {
    if (totalCards >= recommendedLimit) break;
    const found =
      poolById.get(rec.id.toUpperCase()) ?? poolByName.get(rec.name.toLowerCase());
    if (!found) continue;
    const cardKey = getCardKey(found);
    if (seenSynergyCards.has(cardKey)) continue;
    seenSynergyCards.add(cardKey);
    const effectiveCost = found.cost + (found.aspectPenalty ?? 0);
    const usual = Math.round(found.averageCopies ?? 0);
    const fallback = found.isSplash || effectiveCost >= 5 ? 2 : 3;
    addCopies(found, rec.copies || usual || fallback, true, Infinity, rec);
  }

  // Passes 2 to 5: fill the curve, with cards from top 8 decks before any others.
  // Going slightly off the curve is better than adding an unproven card.
  // Off-aspect cards only join them if the AI splashed, this leader's decks play them
  // so, and the deck has fewer copies of such cards than those decks do.
  const countSplash = () =>
    [...builtMap.values()].reduce((sum, c) => sum + (c.isSplash ? c.count : 0), 0);
  const ownUse =
    countSplash() > 0 && metaStats ? getSplashUse(metaStats, leader, chosenBaseColor) : null;
  const ownSplash = new Set(ownUse?.cards.map((c) => c.key));
  const splashRoom = () => Math.round(ownUse?.copies ?? 0) - countSplash();
  const inAspectPool = scopedPool.filter((c) => !c.isSplash || ownSplash.has(getCardKey(c)));
  const provenPool = inAspectPool.filter(
    (c) => (c.metaScore ?? 0) > 0 || (c.optionScore ?? 0) > 0
  );
  const passes: Array<[SynergyCandidate[], number]> = [
    [provenPool, 0],
    [provenPool, 2],
    [inAspectPool, 0],
    [inAspectPool, Infinity],
  ];
  for (const [pool, slack] of passes) {
    for (const card of pool) {
      if (totalCards >= targetSize) break;
      const copies = Math.round(card.averageCopies ?? 0) || 3;
      addCopies(card, card.isSplash ? Math.min(copies, splashRoom()) : copies, false, slack);
    }
  }

  // Build up to a 10-card sideboard (tech/removal/sentinel/flex), respecting main+side copy limits
  const SIDEBOARD_TARGET = 10;
  const sideboardMap = new Map<string, BuiltDeckCard>();
  let sideboardCount = 0;

  const isTechOrInteraction = (card: SynergyCandidate): number => {
    const t = (card.text ?? "").toLowerCase();
    let score = Math.min(card.relevanceScore, 20) + 200 * (card.sideShare ?? 0);
    if (card.type.toUpperCase() === "EVENT") score += 6;
    if (t.includes("sentinel") || t.includes("restore")) score += 6;
    if (t.includes("defeat") || t.includes("discard") || t.includes("saboteur")) score += 5;
    if (t.includes("upgrade") || t.includes("damage") || t.includes("exhaust")) score += 3;
    return score;
  };

  const sideboardCandidates = inAspectPool.filter((c) => !c.isSplash).sort(
    (a, b) => isTechOrInteraction(b) - isTechOrInteraction(a) || a.cost - b.cost
  );

  for (const card of sideboardCandidates) {
    if (sideboardCount >= SIDEBOARD_TARGET) break;
    const nameKey = getCardKey(card);
    // Do not suggest a card in the sideboard if it is already in the main deck or sideboard
    if (addedCounts.has(nameKey) || sideboardMap.has(nameKey)) continue;

    const maxAllowed = getCardMaxCopies(card.text);
    const toAdd = Math.min(2, maxAllowed, SIDEBOARD_TARGET - sideboardCount);
    if (toAdd <= 0) continue;

    addedCounts.set(nameKey, toAdd);
    sideboardCount += toAdd;

    const rec = recommendedCards.find(
      (r) =>
        r.id.toUpperCase() === card.id.toUpperCase() ||
        r.name.toLowerCase() === card.name.toLowerCase()
    );
    addComment(card, rec);
    sideboardMap.set(nameKey, {
      ...(card.isSplash ? { isSplash: true } : {}),
      id: card.id,
      name: card.name,
      count: toAdd,
      cost: card.cost + (card.aspectPenalty ?? 0),
      type: normalizeType(card.type),
      arena: card.arena,
      aspects: card.aspects,
      imageUrl: card.imageUrl,
      isSynergyPick: Boolean(rec),
      set: card.set
    });
  }

  return finishDeck({
    chosenBaseColor,
    cards: [...builtMap.values()],
    sideboard: [...sideboardMap.values()],
    cardComments,
  });
}
