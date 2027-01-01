import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Copy, Crosshair, Download, Image as ImageIcon } from "lucide-react";
import { Seo } from "../components/Seo";
import { PageViewMetrics } from "../components/PageViewMetrics";
import { type CardCache, type Deck } from "../../lib/decks";
import { decodeDeckLinkToken } from "../../lib/deckProto";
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

  const [deck, setDeck] = useState<Deck | null>(null);
  const [deckName, setDeckName] = useState("Shared SWU Deck");
  const [images, setImages] = useState<DeckImages | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [errorMsg, setErrorMsg] = useState<string | null>(
    token ? null : "No deck link token (?d=...) provided."
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!token) {
      setIsLoading(false);
      setErrorMsg("No deck link token (?d=...) provided.");
      return;
    }

    let cancelled = false;
    let rendered: DeckImages | null = null;
    setImages(null);
    setIsLoading(true);
    setErrorMsg(null);

    (async () => {
      try {
        const decoded = decodeDeckLinkToken(token, CACHE);
        const resolvedName = `${decoded.deck.leader.name || "Shared"} Deck`;
        setDeck(decoded.deck);
        setDeckName(resolvedName);

        rendered = await renderDeckImages({
          deck: decoded.deck,
          deckName: resolvedName,
          seed: decoded.seed,
          logoUrl: mopAltLogo,
        });
        if (cancelled) revokeDeckImages(rendered);
        else setImages(rendered);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to decode shared deck."
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      revokeDeckImages(rendered);
    };
  }, [token]);

  const safeFileName = `${(deckName || "swu-deck")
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
              {deck && (
                <p className="text-xs text-slate-400 truncate">
                  {deck.leader.name} · {deck.base.name}
                </p>
              )}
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
                <Link
                  to={`/deckgrader?d=${encodeURIComponent(token)}`}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold rounded-xl text-xs border border-slate-700 transition inline-flex items-center gap-1.5"
                >
                  <Crosshair size={14} />
                  Open in Grader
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
          {isLoading ? (
            <div className="py-16 text-center space-y-3">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-cyan-400 border-t-transparent" />
              <p className="text-xs text-slate-400">Rendering deck image...</p>
            </div>
          ) : errorMsg ? (
            <p className="text-xs text-red-400 py-10">{errorMsg}</p>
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
        {deck && !errorMsg && <PageViewMetrics route="deck" />}
      </div>
    </>
  );
}
