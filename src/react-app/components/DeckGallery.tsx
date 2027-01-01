import { type CSSProperties, useState } from "react";
import { type DeckCard, getCardImageUrl, normalizeCardId } from "../../lib/decks";
import {
  DECK_COLUMNS,
  DECK_CONTENT_WIDTH,
  LEADER_ROW,
  buildDeckSections,
} from "../../lib/deckLayout";
import type { CardPreviewState } from "./CardPreviewModal";
import { Switch } from "./Switch";

interface DeckGalleryProps {
  leader: { name: string; frontUrl: string | null; backUrl: string | null };
  base: { name: string; frontUrl: string | null };
  main: DeckCard[];
  side: DeckCard[];
  /** A short comment for some or all of the cards, by card id, such as "HMW_008". */
  comments?: Record<string, string>;
  /** What a card costs on top for its aspects. Cards with any get a label such as "+2". */
  extraCost?: (card: DeckCard) => number;
  onPreview: (preview: CardPreviewState) => void;
  /** Styles for the box around the cards, below the hint. */
  className?: string;
}

const LEADER_ROW_WIDTH =
  LEADER_ROW.frontWidth + LEADER_ROW.backWidth + LEADER_ROW.baseWidth + LEADER_ROW.gap * 2;

/** The layout's numbers, as CSS variables, because the screen picks the layout. */
const LAYOUT_VARS = {
  "--phone-cols": DECK_COLUMNS.phone,
  "--wide-cols": DECK_COLUMNS.wide,
  "--phone-leader-row": `${(LEADER_ROW_WIDTH / DECK_CONTENT_WIDTH.phone) * 100}%`,
  "--wide-leader-row": `${(LEADER_ROW_WIDTH / DECK_CONTENT_WIDTH.wide) * 100}%`,
} as CSSProperties;

function CardTile({
  label,
  url,
  onClick,
  className,
  style,
}: {
  label: string;
  url: string | null;
  onClick: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!url}
      title={label}
      style={style}
      className={`block overflow-hidden rounded-md sm:rounded-lg border border-slate-700/90 bg-slate-900 shadow-md transition-all enabled:cursor-pointer enabled:hover:scale-[1.03] enabled:hover:border-cyan-500/70 ${className ?? ""}`}
    >
      {url ? (
        <img src={url} alt={label} loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] font-medium text-slate-400">
          {label}
        </span>
      )}
    </button>
  );
}

function SectionTitle({ title, accent }: { title: string; accent: string }) {
  return (
    <h3 className="mb-3 text-xs font-bold" style={{ color: accent }}>
      {title}
    </h3>
  );
}

/**
 * The deck laid out like the shared deck image, with cards that open a preview.
 * With comments showing, cards keep their order but get wider cells, because
 * text doesn't fit beside or below a card at 8 across.
 */
export function DeckGallery({
  leader,
  base,
  main,
  side,
  comments = {},
  extraCost,
  onPreview,
  className = "",
}: DeckGalleryProps) {
  const [commentsOn, setCommentsOn] = useState(true);
  const commentFor = (card: DeckCard) => comments[normalizeCardId(card.id)]?.trim() ?? "";
  const hasComments = [...main, ...side].some((card) => commentFor(card) !== "");
  const showComments = hasComments && commentsOn;

  const previewLeader = (initialSide: "front" | "back") => () => {
    if (!leader.frontUrl) return;
    onPreview({
      name: leader.name,
      url: leader.frontUrl,
      orientation: "horizontal",
      backUrl: leader.backUrl,
      initialSide,
    });
  };

  return (
    <div className="space-y-2">
      <p className="text-right text-[11px] italic text-slate-400">Click any card to enlarge it</p>
      <div style={LAYOUT_VARS} className={`space-y-7 ${className}`}>
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <SectionTitle title={LEADER_ROW.title} accent={LEADER_ROW.accent} />
            {hasComments && (
              <Switch
                label="Card comments"
                checked={commentsOn}
                onChange={setCommentsOn}
                className="-mt-3 mb-0.5"
              />
            )}
          </div>
          <div className="flex w-[var(--phone-leader-row)] gap-2 min-[641px]:w-[var(--wide-leader-row)] sm:gap-3">
            <CardTile
              label={`${leader.name} (leader front)`}
              url={leader.frontUrl}
              onClick={previewLeader("front")}
              className="aspect-[7/5] min-w-0"
              style={{ flex: LEADER_ROW.frontWidth }}
            />
            <CardTile
              label={`${leader.name} (leader back)`}
              url={leader.backUrl}
              onClick={previewLeader("back")}
              className="aspect-[5/7] min-w-0"
              style={{ flex: LEADER_ROW.backWidth }}
            />
            <CardTile
              label={base.name}
              url={base.frontUrl}
              onClick={() =>
                base.frontUrl &&
                onPreview({ name: base.name, url: base.frontUrl, orientation: "horizontal" })
              }
              className="aspect-[7/5] min-w-0"
              style={{ flex: LEADER_ROW.baseWidth }}
            />
          </div>
        </div>

        {buildDeckSections(main, side).map((section) => (
          <div key={section.id}>
            <SectionTitle title={section.title} accent={section.accent} />
            <div
              className={
                showComments
                  ? "grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3"
                  : "grid grid-cols-[repeat(var(--phone-cols),minmax(0,1fr))] gap-2 min-[641px]:grid-cols-[repeat(var(--wide-cols),minmax(0,1fr))] sm:gap-3"
              }
            >
              {section.cards.map(({ card, count }, idx) => {
                const url = card.imageUrl || getCardImageUrl(card);
                const extra = extraCost?.(card) ?? 0;
                return (
                  <div
                    key={`${card.id || card.name}-${idx}`}
                    className={showComments ? "flex gap-3" : undefined}
                  >
                    <div className={showComments ? "w-24 shrink-0" : undefined}>
                      <div className="mb-1 flex justify-center gap-1">
                        <span
                          className="rounded-full px-2 text-xs font-extrabold leading-5 text-slate-950"
                          style={{ backgroundColor: section.accent }}
                        >
                          ×{count}
                        </span>
                        {extra > 0 && (
                          <span
                            title={`Costs ${extra} more, because the leader and base don't have its aspects`}
                            className="rounded-full bg-slate-700 px-1.5 text-xs font-bold leading-5 text-amber-300"
                          >
                            +{extra}
                          </span>
                        )}
                      </div>
                      <CardTile
                        label={card.name || card.id}
                        url={url}
                        onClick={() => url && onPreview({ name: card.name, url })}
                        className="aspect-[5/7] w-full"
                      />
                    </div>
                    {showComments && (
                      <div className="min-w-0 flex-1 pt-6">
                        <p className="text-xs font-bold text-slate-100">{card.name || card.id}</p>
                        {commentFor(card) && (
                          <p className="mt-1 text-xs leading-relaxed text-slate-300">
                            {commentFor(card)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
