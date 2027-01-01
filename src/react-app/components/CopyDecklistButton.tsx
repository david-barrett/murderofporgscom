import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { getMeleeDecklist } from "../../lib/deckText";
import type { Deck } from "../../lib/decks";

const LABELS = {
  ready: "Copy Decklist",
  copied: "Copied!",
  failed: "Couldn't copy. Your browser blocked it.",
};

/** Copies the deck as text that melee.gg can import. */
export function CopyDecklistButton({ deck }: { deck: Deck }) {
  const [status, setStatus] = useState<keyof typeof LABELS>("ready");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getMeleeDecklist(deck));
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    setTimeout(() => setStatus("ready"), 3000);
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-xl text-xs border border-slate-700 transition cursor-pointer inline-flex items-center gap-1.5"
    >
      {status === "copied" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
      <span aria-live="polite">{LABELS[status]}</span>
    </button>
  );
}
