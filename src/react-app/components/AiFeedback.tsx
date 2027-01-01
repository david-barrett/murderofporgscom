import { useState } from "react";
import { Check, ThumbsDown, ThumbsUp } from "lucide-react";
import { type AiFeedbackRating, MAX_FEEDBACK_COMMENT_LENGTH } from "../../lib/aiFeedback";

const VISITOR_ID_KEY = "feedback_visitor_id";
let fallbackVisitorId: string | null = null;

/** This browser's random ID, or one that lasts until the page closes if storage is blocked. */
function getVisitorId(): string {
  try {
    const stored = localStorage.getItem(VISITOR_ID_KEY);
    if (stored) return stored;
    const created = crypto.randomUUID();
    localStorage.setItem(VISITOR_ID_KEY, created);
    return created;
  } catch {
    fallbackVisitorId ??= crypto.randomUUID();
    return fallbackVisitorId;
  }
}

/**
 * A yes/no question and an optional comment for one AI answer. Yes is saved as a
 * "good" rating and no as "bad". Give it
 * `key={traceId}` so that it resets when a new answer arrives. With `builtDeck`,
 * the rating is for the deck built from that answer, and is saved with its list.
 */
export function AiFeedback({
  traceId,
  question,
  builtDeck,
}: {
  traceId: string;
  question: string;
  builtDeck?: string;
}) {
  const [rating, setRating] = useState<AiFeedbackRating | null>(null);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "rated" | "commented" | "error">("idle");

  const save = async (nextRating: AiFeedbackRating, withComment: boolean) => {
    setRating(nextRating);
    setStatus("saving");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Langfuse replaces this visitor's earlier score, so always send the whole feedback.
        body: JSON.stringify({ traceId, visitorId: getVisitorId(), rating: nextRating, comment, builtDeck }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatus(withComment ? "commented" : "rated");
    } catch {
      setStatus("error");
    }
  };

  const saving = status === "saving";
  const ratingButton = (value: AiFeedbackRating, label: string, active: string) => {
    const Icon = value === "good" ? ThumbsUp : ThumbsDown;
    return (
      <button
        type="button"
        aria-pressed={rating === value}
        disabled={saving}
        onClick={() => save(value, false)}
        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 ${
          rating === value
            ? active
            : "bg-slate-950/80 text-slate-300 border-slate-800 hover:border-slate-600"
        }`}
      >
        <Icon size={13} />
        {label}
      </button>
    );
  };

  return (
    <div className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-slate-300 font-semibold mr-1">{question}</span>
        {ratingButton("good", "Yes", "bg-emerald-950 text-emerald-300 border-emerald-700")}
        {ratingButton("bad", "No", "bg-red-950 text-red-300 border-red-700")}
        <span role="status" className="text-[11px]">
          {status === "saving" && <span className="text-slate-400">Saving...</span>}
          {(status === "rated" || status === "commented") && (
            <span className="text-emerald-400 inline-flex items-center gap-1">
              <Check size={12} /> Saved, thanks!
            </span>
          )}
          {status === "error" && (
            <span className="text-red-400">Couldn't save your feedback. Please try again.</span>
          )}
        </span>
      </div>

      {rating && status !== "commented" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(rating, true);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={MAX_FEEDBACK_COMMENT_LENGTH}
            aria-label={builtDeck ? "Comment on the deck" : "Feedback comment"}
            placeholder={rating === "good" ? "What was useful? (optional)" : "What was wrong? (optional)"}
            className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 placeholder:text-slate-600"
          />
          <button
            type="submit"
            disabled={saving || !comment.trim()}
            className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold rounded-lg text-xs transition cursor-pointer"
          >
            Send Comment
          </button>
        </form>
      )}
    </div>
  );
}
