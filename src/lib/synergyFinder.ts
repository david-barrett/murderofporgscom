import {
  type CardCache,
  type RawCard,
  getCardImageUrl,
  getLeaderBackImageUrl,
  normalizeCardId,
} from "./decks";
import {
  ETERNAL_BAN_LIST,
  PREMIER_BAN_LIST,
  SET_CONFIG,
} from "../react-app/lib/consts";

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
  relevanceScore: number;
  isSplash?: boolean;
  aspectPenalty?: number;
}

export interface BaseSynergyOptions {
  allowSplash?: boolean;
  baseTrait?: string;
  basePlanet?: string;
  useForce?: boolean;
}

export interface BuiltDeckCard {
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
  exportText: string;
}

export interface SynergyRecommendation {
  id: string;
  name: string;
  role: string;
  reason: string;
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
}

/** Exclude Twin Suns sets (e.g. TS, TS26) for standard constructed/draft pools. */
export function isTwinSunsSet(setCode?: string | null): boolean {
  if (!setCode) return false;
  const clean = setCode.trim().toUpperCase();
  return clean === "TS" || /^TS\d+$/.test(clean);
}

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

/**
 * Filter cardCache to legal, in-aspect (or optional 1-aspect splash) non-Leader/non-Base cards
 * for the chosen leader, optional base aspect color, base options, and format.
 */
export function filterLegalSynergyPool(params: {
  cardCache: CardCache;
  leader: {
    id?: string;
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
}): SynergyCandidate[] {
  const {
    cardCache,
    leader,
    baseAspect = "",
    baseOptions = {},
    format,
    selectedSet = "",
    maxCandidates,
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

    let aspectPenalty = 0;
    if (baseAspect && baseAspect.toLowerCase() !== "any") {
      aspectPenalty = cardAspects.filter(
        (a) => !allowedAspects.has(a.toLowerCase())
      ).length * 2;
      if (aspectPenalty > 0) {
        if (!baseOptions.allowSplash || aspectPenalty > 2) continue;
      }
    } else if (allowedAspects.size > 0) {
      // "Any" base color: allow cards whose aspects match leader aspects + at most 1 base aspect (no opposite Heroism/Villainy)
      const alignment = ["heroism", "villainy"];
      const leaderAlignment = alignment.find((al) => allowedAspects.has(al));
      const oppositeAlignment =
        leaderAlignment === "heroism"
          ? "villainy"
          : leaderAlignment === "villainy"
            ? "heroism"
            : null;
      const hasOpposite =
        oppositeAlignment &&
        cardAspects.some((a) => a.toLowerCase() === oppositeAlignment);
      if (hasOpposite) {
        if (!baseOptions.allowSplash) continue;
        aspectPenalty = 2;
      }
    }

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
      isSplash: aspectPenalty > 0,
      aspectPenalty,
    });
  }

  candidates.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    return a.cost - b.cost || a.name.localeCompare(b.name);
  });

  return typeof maxCandidates === "number" && maxCandidates > 0
    ? candidates.slice(0, maxCandidates)
    : candidates;
}

/** Deterministic keyword/trait synergy fallback when LLM is unavailable. */
export function buildHeuristicSynergies(params: {
  leader: LeaderOption;
  baseAspect: string;
  format: SynergyFormat;
  selectedSet?: string;
  candidates: SynergyCandidate[];
}): SynergyAnalysisResult {
  const { leader, baseAspect, format, selectedSet, candidates } = params;
  const scopeLabel =
    format === "single_set"
      ? `Set ${selectedSet || "Selected"}`
      : format === "premier"
        ? "Premier"
        : format === "next_premier"
          ? "Next Set Premier"
          : "Eternal";

  const colorLabel =
    baseAspect && baseAspect.toLowerCase() !== "any" ? baseAspect : "Any Base Color";

  const top = candidates.slice(0, 12);
  return {
    strategy: `Heuristic Synergy Scan for ${leader.name}${leader.subtitle ? ` (${leader.subtitle})` : ""} with ${colorLabel} in ${scopeLabel}. Highlighting cards with direct keyword, trait, and ability-text overlap with ${leader.name}'s front and deployed abilities.`,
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
      reason:
        c.relevanceScore > 0
          ? `${c.isSplash ? "[Splash +2c] " : ""}Shares mechanics or traits with ${leader.name}${c.text ? `: "${c.text.slice(0, 90)}${c.text.length > 90 ? "..." : ""}"` : "."}`
          : `${c.isSplash ? "[Splash +2c] " : ""}Legal ${c.aspects.join("/")} ${c.type.toLowerCase()} (${c.cost}c) fitting ${colorLabel} curve.`,
    })),
  };
}

function getCardMaxCopies(text?: string): number {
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

/**
 * Build a balanced 50-card deck around the recommended synergy cards,
 * targeting standard competitive curve and Unit / Event / Upgrade ratios.
 */
export function buildSynergyDeck(params: {
  recommendedCards: SynergyRecommendation[];
  legalPool: SynergyCandidate[];
  leaderAspects?: string[];
  baseAspect?: string;
  allowSplash?: boolean;
  targetSize?: number;
}): BuiltDeckResult {
  const {
    recommendedCards,
    legalPool,
    leaderAspects = [],
    baseAspect = "Any",
    allowSplash = false,
    targetSize = 50,
  } = params;

  // If baseAspect is "Any", pick the single strongest Base Color from recommendedCards + legalPool
  let chosenBaseColor =
    baseAspect && baseAspect.toLowerCase() !== "any" ? baseAspect : undefined;
  let scopedPool = legalPool;

  if (!chosenBaseColor) {
    const baseColors = ["Aggression", "Command", "Cunning", "Vigilance"];
    const leaderLower = new Set(leaderAspects.map((a) => a.toLowerCase()));
    const recIds = new Set(recommendedCards.map((r) => r.id.toUpperCase()));
    const recNames = new Set(recommendedCards.map((r) => r.name.toLowerCase()));

    let bestColor = "Cunning";
    let bestScore = -1;

    for (const color of baseColors) {
      const allowed = new Set([...leaderLower, color.toLowerCase()]);
      let score = 0;
      for (const c of legalPool) {
        const inAspect = c.aspects.every((a) => allowed.has(a.toLowerCase()));
        if (!inAspect) continue;
        const isRec =
          recIds.has(c.id.toUpperCase()) || recNames.has(c.name.toLowerCase());
        score += isRec ? 20 + c.relevanceScore : c.relevanceScore > 0 ? 2 : 0;
      }
      if (score > bestScore) {
        bestScore = score;
        bestColor = color;
      }
    }

    chosenBaseColor = bestColor;
    const allowedFinal = new Set([...leaderLower, chosenBaseColor.toLowerCase()]);
    scopedPool = legalPool
      .map((c) => {
        const penalty =
          c.aspects.filter((a) => !allowedFinal.has(a.toLowerCase())).length * 2;
        return {
          ...c,
          isSplash: penalty > 0,
          aspectPenalty: penalty,
        };
      })
      .filter((c) => (allowSplash ? c.aspectPenalty <= 2 : c.aspectPenalty === 0));
  }

  const targetCurve: Record<string, number> = {
    "1": 5,
    "2": 13,
    "3": 11,
    "4": 8,
    "5": 6,
    "6+": 7,
  };
  const targetTypeCaps = {
    Unit: Math.round(targetSize * 0.74), // ~37
    Event: Math.round(targetSize * 0.18), // ~9
    Upgrade: Math.max(2, targetSize - Math.round(targetSize * 0.74) - Math.round(targetSize * 0.18)), // ~4
  };

  const curve: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6+": 0 };
  const typeCounts = { Unit: 0, Event: 0, Upgrade: 0 };
  const addedCounts = new Map<string, number>();
  const builtMap = new Map<string, BuiltDeckCard>();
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
    respectCaps: boolean
  ) => {
    if (totalCards >= targetSize) return;
    const nameKey = card.name.trim().toLowerCase();
    const maxAllowed = getCardMaxCopies(card.text);
    const current = addedCounts.get(nameKey) ?? 0;
    if (current >= maxAllowed) return;

    const cardType = normalizeType(card.type);
    const effectiveCost = card.cost + (card.aspectPenalty ?? 0);
    const bucket = costBucketKey(effectiveCost);

    let toAdd = Math.min(desiredCopies, maxAllowed - current, targetSize - totalCards);
    if (respectCaps) {
      const typeRoom = targetTypeCaps[cardType] - typeCounts[cardType];
      const curveRoom = targetCurve[bucket] - curve[bucket];
      toAdd = Math.min(toAdd, Math.max(0, typeRoom), Math.max(0, curveRoom));
    }
    if (toAdd <= 0) return;

    addedCounts.set(nameKey, current + toAdd);
    totalCards += toAdd;
    typeCounts[cardType] += toAdd;
    curve[bucket] += toAdd;

    const existing = builtMap.get(nameKey);
    if (existing) {
      existing.count += toAdd;
    } else {
      builtMap.set(nameKey, {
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

  // Pass 1: Include recommended synergy cards once each (2-3 copies; 2 for 5+ cost or splash)
  const seenSynergyNames = new Set<string>();
  for (const rec of recommendedCards) {
    const found =
      poolById.get(rec.id.toUpperCase()) ?? poolByName.get(rec.name.toLowerCase());
    if (!found) continue;
    const nameKey = found.name.trim().toLowerCase();
    if (seenSynergyNames.has(nameKey)) continue;
    seenSynergyNames.add(nameKey);
    const effectiveCost = found.cost + (found.aspectPenalty ?? 0);
    const desired = found.isSplash || effectiveCost >= 5 ? 2 : 3;
    addCopies(found, desired, true, false);
  }

  // Pass 2: Fill remaining curve & type ratios using in-aspect legal cards
  const inAspectPool = scopedPool.filter((c) => !c.isSplash);
  for (const card of inAspectPool) {
    if (totalCards >= targetSize) break;
    addCopies(card, 3, false, true);
  }

  // Pass 3: If still short of targetSize (e.g. narrow single-set pool), relax bucket caps
  for (const card of inAspectPool) {
    if (totalCards >= targetSize) break;
    addCopies(card, 3, false, false);
  }

  const cards = Array.from(builtMap.values()).sort(
    (a, b) => a.cost - b.cost || a.name.localeCompare(b.name)
  );

  // Pass 4: Build up to a 10-card sideboard (tech/removal/sentinel/flex), respecting main+side copy limits
  const SIDEBOARD_TARGET = 10;
  const sideboardMap = new Map<string, BuiltDeckCard>();
  let sideboardCount = 0;

  const isTechOrInteraction = (card: SynergyCandidate): number => {
    const t = (card.text ?? "").toLowerCase();
    let score = card.relevanceScore;
    if (card.type.toUpperCase() === "EVENT") score += 6;
    if (t.includes("sentinel") || t.includes("restore")) score += 6;
    if (t.includes("defeat") || t.includes("discard") || t.includes("saboteur")) score += 5;
    if (t.includes("upgrade") || t.includes("damage") || t.includes("exhaust")) score += 3;
    return score;
  };

  const sideboardCandidates = [...inAspectPool].sort(
    (a, b) => isTechOrInteraction(b) - isTechOrInteraction(a) || a.cost - b.cost
  );

  for (const card of sideboardCandidates) {
    if (sideboardCount >= SIDEBOARD_TARGET) break;
    const nameKey = card.name.trim().toLowerCase();
    // Do not suggest a card in the sideboard if it is already in the main deck or sideboard
    if (addedCounts.has(nameKey) || sideboardMap.has(nameKey)) continue;

    const maxAllowed = getCardMaxCopies(card.text);
    const toAdd = Math.min(2, maxAllowed, SIDEBOARD_TARGET - sideboardCount);
    if (toAdd <= 0) continue;

    addedCounts.set(nameKey, toAdd);
    sideboardCount += toAdd;

    sideboardMap.set(nameKey, {
      id: card.id,
      name: card.name,
      count: toAdd,
      cost: card.cost + (card.aspectPenalty ?? 0),
      type: normalizeType(card.type),
      arena: card.arena,
      aspects: card.aspects,
      imageUrl: card.imageUrl,
      isSynergyPick: recommendedCards.some(
        (r) =>
          r.id.toUpperCase() === card.id.toUpperCase() ||
          r.name.toLowerCase() === card.name.toLowerCase()
      ),
      set: card.set
    });
  }

  const sideboard = Array.from(sideboardMap.values()).sort(
    (a, b) => a.cost - b.cost || a.name.localeCompare(b.name)
  );

  const mainText = cards
    .map((c) => `${c.count}x ${c.name} (${c.id})`)
    .join("\n");
  const sideText = sideboard
    .map((c) => `${c.count}x ${c.name} (${c.id})`)
    .join("\n");
  const exportText =
    sideboard.length > 0
      ? `${mainText}\n\nSideboard (${sideboardCount}):\n${sideText}`
      : mainText;

  return {
    chosenBaseColor,
    cards,
    sideboard,
    totalCards,
    sideboardCount,
    unitCount: typeCounts.Unit,
    eventCount: typeCounts.Event,
    upgradeCount: typeCounts.Upgrade,
    curve,
    exportText,
  };
}
