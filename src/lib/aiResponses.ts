import { normalizeCardId } from "./decks";
import type { AiCoachAnalysis } from "./deckGrader";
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

/** Returns null if the reply has nothing worth showing. */
export function parseCoachAnalysis(raw: string): AiCoachAnalysis | null {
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
  return {
    summary,
    mulligan: toTextList(data.mulligan),
    tactics: toTextList(data.tactics),
    sideboardPlan: toRows(data.sideboardPlan, ["matchup", "out", "in"], ["matchup"]),
    suggestedChanges: toRows(data.suggestedChanges, ["cut", "add", "reason"], ["cut", "add"]),
  };
}

/**
 * Returns null if no recommended card is in the pool. Cards are matched by ID,
 * then by name, and always come back with the pool's own ID and name.
 */
export function parseSynergyAnalysis(
  raw: string,
  pool: ReadonlyArray<{ id: string; name: string }>
): SynergyAnalysisResult | null {
  const data = parseModelJson(raw);
  if (!isFields(data)) return null;

  const byId = new Map(pool.map((card) => [normalizeCardId(card.id), card]));
  const byName = new Map(pool.map((card) => [card.name.toLowerCase(), card]));
  const seen = new Set<string>();
  const recommendedCards: SynergyRecommendation[] = [];

  for (const rec of toRows(data.recommendedCards, ["id", "name", "role", "reason"], [])) {
    const card = byId.get(normalizeCardId(rec.id)) ?? byName.get(rec.name.toLowerCase());
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    recommendedCards.push({ ...rec, id: card.id, name: card.name });
  }
  if (recommendedCards.length === 0) return null;

  const recommendedBaseColor = toText(data.recommendedBaseColor);
  return {
    ...(recommendedBaseColor ? { recommendedBaseColor } : {}),
    strategy: toText(data.strategy),
    synergyThemes: toRows(data.synergyThemes, ["theme", "explanation"], ["theme"]),
    recommendedCards,
  };
}
