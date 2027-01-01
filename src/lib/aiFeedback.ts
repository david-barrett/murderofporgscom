export type AiFeedbackRating = "good" | "bad";

export interface AiFeedback {
  /** Langfuse trace of the AI answer, returned by /api/coach and /api/synergy. */
  traceId: string;
  /** Random ID for this browser, so that visitors rating the same answer don't replace each other. */
  visitorId: string;
  rating: AiFeedbackRating;
  comment?: string;
}

export const MAX_FEEDBACK_COMMENT_LENGTH = 500;

/** Check a feedback request body. Returns null if it isn't valid. */
export function parseAiFeedback(body: unknown): AiFeedback | null {
  if (typeof body !== "object" || body === null) return null;
  const { traceId, visitorId, rating, comment } = body as Record<string, unknown>;
  if (typeof traceId !== "string" || !/^[0-9a-f]{32}$/.test(traceId)) return null;
  if (typeof visitorId !== "string" || !/^[0-9a-f-]{36}$/.test(visitorId)) return null;
  if (rating !== "good" && rating !== "bad") return null;
  if (comment !== undefined && typeof comment !== "string") return null;

  const text = comment?.trim().slice(0, MAX_FEEDBACK_COMMENT_LENGTH);
  return { traceId, visitorId, rating, ...(text ? { comment: text } : {}) };
}
