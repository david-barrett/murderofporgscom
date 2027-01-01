import { describe, expect, it } from "vitest";
import { MAX_FEEDBACK_COMMENT_LENGTH, parseAiFeedback } from "./aiFeedback";

const traceId = "0123456789abcdef0123456789abcdef";
const visitorId = "01234567-89ab-4cde-8f01-23456789abcd";
const ids = { traceId, visitorId };

describe("parseAiFeedback", () => {
  it("accepts a rating with or without a comment", () => {
    expect(parseAiFeedback({ ...ids, rating: "good" })).toEqual({ ...ids, rating: "good" });
    expect(parseAiFeedback({ ...ids, rating: "bad", comment: "  Wrong curve " })).toEqual({
      ...ids,
      rating: "bad",
      comment: "Wrong curve",
    });
  });

  it("drops blank comments and shortens long ones", () => {
    expect(parseAiFeedback({ ...ids, rating: "good", comment: "  " })).not.toHaveProperty("comment");
    const long = parseAiFeedback({ ...ids, rating: "good", comment: "x".repeat(2000) });
    expect(long?.comment).toHaveLength(MAX_FEEDBACK_COMMENT_LENGTH);
  });

  it("rejects a missing or malformed visitor ID", () => {
    expect(parseAiFeedback({ traceId, rating: "good" })).toBeNull();
    expect(parseAiFeedback({ traceId, visitorId: "nope", rating: "good" })).toBeNull();
    expect(parseAiFeedback({ traceId, visitorId: 5, rating: "good" })).toBeNull();
  });

  it("keeps the list of a built deck, and rejects an empty one", () => {
    const builtDeck = "Leader: A (HMW_003)\n\n3x B (HMW_008)";
    expect(parseAiFeedback({ ...ids, rating: "good", builtDeck })?.builtDeck).toBe(builtDeck);
    expect(parseAiFeedback({ ...ids, rating: "good" })).not.toHaveProperty("builtDeck");
    expect(parseAiFeedback({ ...ids, rating: "good", builtDeck: " " })).toBeNull();
    expect(parseAiFeedback({ ...ids, rating: "good", builtDeck: 5 })).toBeNull();
  });

  it("rejects anything else", () => {
    expect(parseAiFeedback(null)).toBeNull();
    expect(parseAiFeedback({ ...ids, traceId: "nope", rating: "good" })).toBeNull();
    expect(parseAiFeedback({ ...ids, rating: "great" })).toBeNull();
    expect(parseAiFeedback({ ...ids, rating: "good", comment: 5 })).toBeNull();
  });
});
