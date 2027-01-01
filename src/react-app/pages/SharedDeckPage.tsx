import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Copy, Crosshair, Download, Image as ImageIcon } from "lucide-react";
import { Seo } from "../components/Seo";
import { CopyDecklistButton } from "../components/CopyDecklistButton";
import { PageViewMetrics } from "../components/PageViewMetrics";
import { ErrorCard } from "../components/ErrorCard";
import { INVALID_DECK_METRICS_SLUG, SilentPageView } from "../components/SilentPageView";
import { type CardCache, type Deck } from "../../lib/decks";
import { InvalidDeckLinkError, decodeDeckLinkToken } from "../../lib/deckProto";
import {
  type DeckImages,
  renderDeckImages,
  revokeDeckImages,
} from "../../lib/deckImage";
import { PHONE_MAX_WIDTH } from "../../lib/deckLayout";
import mopAltLogo from "../../../content/blog/assets/mop_alt_logo.jpeg";
import cardCache from "../../data/card-cache.json";

const CACHE = (cardCache || {}) as CardCache;

export default function SharedDeckPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("d") || "";
  const shared = useMemo(() => {
    try {
      return decodeDeckLinkToken(token, CACHE);
    } catch (err) {
      console.warn("Could not open the deck link:", err);
      return null;
    }
  }, [token]);

  if (!shared) {
    return (
      <>
        <SilentPageView slug={INVALID_DECK_METRICS_SLUG} />
        <Seo title="Invalid link" path="/deck" noIndex />
        <ErrorCard
          title="Invalid link"
          links={[
            { to: "/deckgrader", label: "Deck Grader" },
            { to: "/synergy", label: "Leader Synergy Finder" },
          ]}
        >
          {new InvalidDeckLinkError().message}
        </ErrorCard>
      </>
    );
  }
  return <SharedDeck key={token} token={token} deck={shared.deck} seed={shared.seed} />;
}

function SharedDeck({ token, deck, seed }: { token: string; deck: Deck; seed: number }) {
  const deckName = `${deck.leader.name || "Shared"} Deck`;
  const [images, setImages] = useState<DeckImages | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let rendered: DeckImages | null = null;

    (async () => {
      try {
        rendered = await renderDeckImages({ deck, deckName, seed, logoUrl: mopAltLogo });
        if (cancelled) revokeDeckImages(rendered);
        else setImages(rendered);
      } catch (err) {
        console.warn("Could not draw the deck image:", err);
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      revokeDeckImages(rendered);
    };
  }, [deck, deckName, seed]);

  const safeFileName = `${deckName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.png`;

  return (
    <>
      <Seo
        title={`${deckName} | Murder of Porgs`}
        description="View and import a shared Star Wars: Unlimited deck list."
        path="/deck"
      />
      <div className="w-full max-w-6xl mx-auto space-y-5 text-left text-slate-100">
        <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 backdrop-blur-md p-4 sm:p-5 rounded-2xl border border-slate-800/80 shadow-xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-gradient-to-br from-cyan-500 to-blue-600 p-2.5 rounded-xl shrink-0">
              <ImageIcon className="w-5 h-5 text-slate-950" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-100 truncate">
                {deckName}
              </h1>
              <p className="text-xs text-slate-400 truncate">
                {deck.leader.name} · {deck.base.name}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {token && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(window.location.href);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-xl text-xs border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copied ? "Copied!" : "Copy Link"}
                </button>
                <CopyDecklistButton deck={deck} />
                <Link
                  to={`/deckgrader?d=${encodeURIComponent(token)}`}
                  state={{ autoGrade: true }}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold rounded-xl text-xs border border-slate-700 transition inline-flex items-center gap-1.5"
                >
                  <Crosshair size={14} />
                  Grade This Deck
                </Link>
              </>
            )}
            {images && (
              <a
                href={images.url}
                download={safeFileName}
                className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold rounded-xl text-xs transition inline-flex items-center gap-1.5"
              >
                <Download size={14} />
                Download PNG
              </a>
            )}
          </div>
        </header>

        <div className="bg-slate-900/80 border border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-2xl flex items-center justify-center min-h-[320px]">
          {!images && !failed ? (
            <div className="py-16 text-center space-y-3">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-cyan-400 border-t-transparent" />
              <p className="text-xs text-slate-400">Rendering deck image...</p>
            </div>
          ) : failed ? (
            <p className="text-xs text-red-400 py-10">The deck image couldn't be drawn. Try reloading the page.</p>
          ) : images ? (
            <picture className="w-full">
              {images.phoneUrl && (
                <source media={`(max-width: ${PHONE_MAX_WIDTH}px)`} srcSet={images.phoneUrl} />
              )}
              <img
                src={images.url}
                alt={deckName}
                className="w-full h-auto rounded-xl shadow-lg"
              />
            </picture>
          ) : null}
        </div>
        <PageViewMetrics route="deck" />
      </div>
    </>
  );
}
