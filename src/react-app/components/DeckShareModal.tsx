import { useEffect, useState } from "react";
import { Check, Copy, Download, Image as ImageIcon, Share2, X } from "lucide-react";
import { type Deck } from "../../lib/decks";
import { encodeDeckLinkToken } from "../../lib/deckProto";
import {
  type DeckImages,
  renderDeckImages,
  revokeDeckImages,
} from "../../lib/deckImage";
import { PHONE_MAX_WIDTH } from "../../lib/deckLayout";
import mopAltLogo from "../../../content/blog/assets/mop_alt_logo.jpeg";

interface DeckShareModalProps {
  open: boolean;
  deck: Deck;
  deckName: string;
  onClose: () => void;
}

export function DeckShareModal({
  open,
  deck,
  deckName,
  onClose,
}: DeckShareModalProps) {
  const [shareUrl, setShareUrl] = useState("");
  const [images, setImages] = useState<DeckImages | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let rendered: DeckImages | null = null;

    setIsGenerating(true);
    setShareUrl("");
    setImages(null);
    setErrorMsg(null);
    setCopiedLink(false);

    (async () => {
      try {
        const { token, seed } = encodeDeckLinkToken(deck);
        const url = `${window.location.origin}/deck?d=${token}`;
        setShareUrl(url);

        rendered = await renderDeckImages({ deck, deckName, seed, logoUrl: mopAltLogo });
        if (cancelled) revokeDeckImages(rendered);
        else setImages(rendered);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to generate deck image."
          );
        }
      } finally {
        if (!cancelled) setIsGenerating(false);
      }
    })();

    return () => {
      cancelled = true;
      revokeDeckImages(rendered);
    };
  }, [open, deck, deckName]);

  if (!open) return null;

  const safeFileName = `${(deckName || deck.leader.name || "swu-deck")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.png`;

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard?.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleShare = async () => {
    if (navigator.share && images) {
      try {
        const file = new File([images.blob], safeFileName, { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            title: deckName || "SWU Deck",
            text: `Check out this Star Wars: Unlimited deck (${deck.leader.name})`,
            url: shareUrl,
            files: [file],
          });
          return;
        }
      } catch {
        // Fallback to URL share or copy below
      }
    }

    if (navigator.share && shareUrl) {
      try {
        await navigator.share({
          title: deckName || "SWU Deck",
          url: shareUrl,
        });
        return;
      } catch {
        // Ignore user cancel
      }
    }

    await handleCopyLink();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 max-w-4xl w-full max-h-[90vh] flex flex-col gap-4 shadow-2xl cursor-default"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-cyan-400" /> Share Deck &amp; Image
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
            aria-label="Close share modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Shareable Link */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
            Share Link
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl || "Generating link..."}
              onFocus={(e) => e.target.select()}
              className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              disabled={!shareUrl || isGenerating}
              className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold rounded-lg text-xs transition inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedLink ? <Check size={14} /> : <Copy size={14} />}
              {copiedLink ? "Copied!" : "Copy Link"}
            </button>
          </div>
        </div>

        {/* Generated Starfield Deck Image Preview */}
        <div className="flex-1 min-h-0 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-2 flex">
          {isGenerating ? (
            <div className="m-auto py-16 text-center space-y-3">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-cyan-400 border-t-transparent" />
              <p className="text-xs text-slate-400">Rendering starfield deck image...</p>
            </div>
          ) : errorMsg ? (
            <p className="m-auto text-xs text-red-400 py-8">{errorMsg}</p>
          ) : images ? (
            <picture className="m-auto">
              {images.phoneUrl && (
                <source media={`(max-width: ${PHONE_MAX_WIDTH}px)`} srcSet={images.phoneUrl} />
              )}
              <img
                src={images.url}
                alt={`${deckName} preview`}
                className="max-w-full h-auto rounded-lg shadow-lg"
              />
            </picture>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          {images && (
            <a
              href={images.url}
              download={safeFileName}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-xl text-xs border border-slate-700 transition inline-flex items-center gap-1.5"
            >
              <Download size={14} />
              Download PNG
            </a>
          )}
          <button
            type="button"
            onClick={handleShare}
            disabled={!shareUrl || isGenerating}
            className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold rounded-xl text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 size={14} />
            Share
          </button>
        </div>
      </div>
    </div>
  );
}
