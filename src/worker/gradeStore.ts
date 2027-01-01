import { COACH_PROMPT_VERSION } from "../lib/aiPrompts";
import type { AiCoachAnalysis } from "../lib/deckGrader";
import type { Card, Deck } from "../lib/decks";

// Keeps each deck's grade in D1. If the table is missing or D1 fails, grading
// still works, but the next visitor's request runs Gemini again.

export interface SavedGrade {
  /** The Langfuse trace of the run that made the grade, if it was traced. */
  traceId?: string;
  analysis: AiCoachAnalysis;
}

/** The same cards give the same key, whatever order they are listed in. */
export async function getDeckKey(deck: Deck): Promise<string> {
  const list = (cards: Card[]) => cards.map((c) => `${c.id}x${c.count}`).sort().join(",");
  const source = [
    COACH_PROMPT_VERSION,
    deck.leader.id,
    deck.base.id,
    list(deck.main),
    list(deck.side),
  ].join("|");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readSavedGrade(db: D1Database, key: string): Promise<SavedGrade | null> {
  try {
    const row = await db
      .prepare("SELECT trace_id, reply FROM deck_grades WHERE deck_key = ?")
      .bind(key)
      .first<{ trace_id: string | null; reply: string }>();
    return row ? { traceId: row.trace_id ?? undefined, analysis: JSON.parse(row.reply) } : null;
  } catch (err) {
    console.warn("Could not read the saved grade:", err);
    return null;
  }
}

/** Keeps the first grade if two visitors graded the deck at once, and returns it. */
export async function saveGrade(
  db: D1Database,
  key: string,
  grade: SavedGrade
): Promise<SavedGrade> {
  try {
    await db
      .prepare("INSERT OR IGNORE INTO deck_grades (deck_key, trace_id, reply) VALUES (?, ?, ?)")
      .bind(key, grade.traceId ?? null, JSON.stringify(grade.analysis))
      .run();
  } catch (err) {
    console.warn("Could not save the grade:", err);
    return grade;
  }
  return (await readSavedGrade(db, key)) ?? grade;
}
