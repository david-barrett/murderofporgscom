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

export type SynergyFormat = "single_set" | "premier" | "eternal";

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
  strategy: string;
  synergyThemes: SynergyTheme[];
  recommendedCards: SynergyRecommendation[];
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
    const id = normalizeCardId(raw.id || rawKey);
    const entry = { ...raw, id };
    leaders.push({
      id,
      name: String(raw.name || id),
      subtitle: raw.subtitle ? String(raw.subtitle) : undefined,
      set: String(raw.set || "").toUpperCase(),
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

/** Filter Leaders by format legality (single_set, premier, eternal) and optional set code. */
export function filterLeadersByFormat(
  leaders: LeaderOption[],
  format: SynergyFormat,
  selectedSet = ""
): LeaderOption[] {
  const todayStr = getTodayIsoDate();
  const targetSet = selectedSet.trim().toUpperCase();

  return leaders.filter((leader) => {
    const setCode = leader.set.toUpperCase();
    const setCfg = SET_CONFIG[setCode];

    if (format === "single_set") {
      return !targetSet || setCode === targetSet;
    }

    if (format === "premier") {
      if (setCfg?.dateRotatedOut && setCfg.dateRotatedOut <= todayStr) return false;
      if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) return false;
      const ban = PREMIER_BAN_LIST[leader.id] || PREMIER_BAN_LIST[leader.name];
      if (
        ban &&
        ban.ban_date <= todayStr &&
        (!ban.unban_date || ban.unban_date > todayStr)
      ) {
        return false;
      }
      return true;
    }

    if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) return false;
    const ban = ETERNAL_BAN_LIST[leader.id] || ETERNAL_BAN_LIST[leader.name];
    if (
      ban &&
      ban.ban_date <= todayStr &&
      (!ban.unban_date || ban.unban_date > todayStr)
    ) {
      return false;
    }
    return true;
  });
}

/** Return ordered set codes available in SET_CONFIG / cardCache. */
export function getAvailableSets(cardCache: CardCache): Array<{ code: string; label: string }> {
  const cacheSets = new Set<string>();
  for (const raw of Object.values(cardCache || {})) {
    if (raw?.set) cacheSets.add(String(raw.set).toUpperCase());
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
  card: RawCard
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
 * Filter cardCache to legal, in-aspect non-Leader/non-Base cards for the chosen
 * leader, optional base aspect color, and format (single_set, premier, eternal).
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
  format: SynergyFormat;
  selectedSet?: string;
  maxCandidates?: number;
}): SynergyCandidate[] {
  const {
    cardCache,
    leader,
    baseAspect = "",
    format,
    selectedSet = "",
    maxCandidates = 180,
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

    if (format === "single_set") {
      if (targetSet && setCode !== targetSet) continue;
    } else if (format === "premier") {
      const setCfg = SET_CONFIG[setCode];
      if (setCfg?.dateRotatedOut && setCfg.dateRotatedOut <= todayStr) continue;
      if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) continue;
      const ban = PREMIER_BAN_LIST[id] || PREMIER_BAN_LIST[String(raw.name || "")];
      if (
        ban &&
        ban.ban_date <= todayStr &&
        (!ban.unban_date || ban.unban_date > todayStr)
      ) {
        continue;
      }
    } else if (format === "eternal") {
      const setCfg = SET_CONFIG[setCode];
      if (setCfg?.dateLegal && setCfg.dateLegal > todayStr) continue;
      const ban = ETERNAL_BAN_LIST[id] || ETERNAL_BAN_LIST[String(raw.name || "")];
      if (
        ban &&
        ban.ban_date <= todayStr &&
        (!ban.unban_date || ban.unban_date > todayStr)
      ) {
        continue;
      }
    }

    const cardAspects: string[] = Array.isArray(raw.aspects)
      ? raw.aspects.map(String)
      : [];

    // When a specific base color is chosen (or leader has aspects), keep in-aspect cards
    if (baseAspect && baseAspect.toLowerCase() !== "any") {
      const allAllowed = cardAspects.every((a) =>
        allowedAspects.has(a.toLowerCase())
      );
      if (!allAllowed) continue;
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
      if (
        oppositeAlignment &&
        cardAspects.some((a) => a.toLowerCase() === oppositeAlignment)
      ) {
        continue;
      }
    }

    const relevanceScore = scoreCandidateSynergy(leaderText, leaderTraits, raw);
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
    });
  }

  candidates.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    return a.cost - b.cost || a.name.localeCompare(b.name);
  });

  return candidates.slice(0, maxCandidates);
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
          ? `Shares mechanics or traits with ${leader.name}${c.text ? `: "${c.text.slice(0, 90)}${c.text.length > 90 ? "..." : ""}"` : "."}`
          : `Legal ${c.aspects.join("/")} ${c.type.toLowerCase()} (${c.cost}c) fitting ${colorLabel} curve.`,
    })),
  };
}
