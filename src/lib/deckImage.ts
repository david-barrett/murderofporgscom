import {
  type Card,
  type Deck,
  getCardImageUrl,
  getLeaderBackImageUrl,
} from "./decks";
import {
  DECK_COLUMNS,
  DECK_CONTENT_WIDTH,
  LEADER_ROW,
  PHONE_MAX_WIDTH,
  buildDeckSections,
} from "./deckLayout";
import { createSeededRng } from "./deckProto";

export interface RenderDeckImageOptions {
  deck: Deck;
  deckName: string;
  seed: number;
  logoUrl: string;
  /** "phone" draws 4 cards per row with larger text, for narrow screens. */
  layout?: "wide" | "phone";
}

function getProxiedCardImageUrl(
  card: Pick<Card, "id" | "set" | "number" | "imageUrl">,
  back = false
): string | null {
  let set = card.set;
  let number = card.number;
  if ((!set || !number) && card.id) {
    const m = card.id.match(/^([A-Za-z0-9]+)_(\d+)$/);
    if (m) {
      set = m[1];
      number = m[2];
    }
  }
  if (set && number) {
    return `/api/card-image/${set.toLowerCase()}/${number}${back ? "?face=back" : ""}`;
  }
  return back ? getLeaderBackImageUrl(card) : getCardImageUrl(card);
}

function loadImageSafe(
  url: string | null | undefined,
  fallbackUrl?: string | null
): Promise<HTMLImageElement | null> {
  const tryLoad = (src: string | null | undefined, useCors: boolean) => {
    if (!src) return Promise.resolve<HTMLImageElement | null>(null);
    return new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (useCors) img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 5000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  };

  return tryLoad(url, false).then((img) => {
    if (img) return img;
    if (fallbackUrl && fallbackUrl !== url) {
      return tryLoad(fallbackUrl, true);
    }
    return null;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
): void {
  let out = text;
  while (out.length > 1 && ctx.measureText(out).width > maxWidth) {
    out = out.slice(0, -1);
  }
  if (out !== text && out.length > 2) {
    out = `${out.slice(0, -1)}…`;
  }
  ctx.fillText(out, x, y);
}

function drawStarfield(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number
): void {
  const rng = createSeededRng(seed);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#020617");
  bg.addColorStop(0.5, "#091226");
  bg.addColorStop(1, "#020617");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Seeded nebula glows
  const nebulaColors = [
    "rgba(6, 182, 212, 0.10)",
    "rgba(59, 130, 246, 0.08)",
    "rgba(168, 85, 247, 0.07)",
  ];
  for (let i = 0; i < 3; i++) {
    const nx = rng() * width;
    const ny = rng() * height;
    const nr = (0.28 + rng() * 0.25) * width;
    const grad = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
    grad.addColorStop(0, nebulaColors[i % nebulaColors.length]);
    grad.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Seeded stars
  const starCount = Math.min(480, Math.max(240, Math.floor((width * height) / 7500)));
  const tints = ["#ffffff", "#bae6fd", "#e2e8f0", "#fde68a"];
  for (let i = 0; i < starCount; i++) {
    const sx = rng() * width;
    const sy = rng() * height;
    const r = 0.6 + rng() * 1.7;
    const alpha = 0.25 + rng() * 0.7;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = tints[Math.floor(rng() * tints.length)];
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();

    // Occasional 4-point sparkle
    if (i % 24 === 0) {
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 1;
      const arm = r * 3.2;
      ctx.beginPath();
      ctx.moveTo(sx - arm, sy);
      ctx.lineTo(sx + arm, sy);
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx, sy + arm);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawCardTile(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  fallbackTitle: string
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 12);
  ctx.clip();

  if (img) {
    ctx.drawImage(img, x, y, w, h);
  } else {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    drawTruncatedText(ctx, fallbackTitle, x + w / 2, y + h / 2, w - 16);
    ctx.textAlign = "left";
  }

  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(51, 65, 85, 0.9)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, x, y, w, h, 12);
  ctx.stroke();
  ctx.restore();
}

/** Draw a card's quantity as a pill centered in the strip above the card. */
function drawCountStrip(
  ctx: CanvasRenderingContext2D,
  count: number,
  x: number,
  y: number,
  w: number,
  stripH: number,
  color: string
): void {
  const text = `×${count}`;
  const pillH = stripH - 4; // leaves a small gap above the card
  ctx.save();
  ctx.font = `800 ${Math.round(pillH * 0.72)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const pillW = ctx.measureText(text).width + pillH * 0.8;
  ctx.fillStyle = color;
  drawRoundedRect(ctx, x + (w - pillW) / 2, y, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.fillStyle = "#020617";
  ctx.fillText(text, x + w / 2, y + pillH / 2 + 1);
  ctx.restore();
}

export async function renderDeckImageCanvas(
  options: RenderDeckImageOptions
): Promise<HTMLCanvasElement> {
  const { deck, deckName, seed, logoUrl, layout = "wide" } = options;
  const isPhone = layout === "phone";

  const sections = buildDeckSections(deck.main, deck.side);

  const PAD = isPhone ? 24 : 48;
  const WIDTH = DECK_CONTENT_WIDTH[layout] + PAD * 2;
  const COLS = DECK_COLUMNS[layout];
  const TITLE_FONT = `800 ${isPhone ? 38 : 32}px system-ui, sans-serif`;
  const SUBTITLE_FONT = `500 ${isPhone ? 24 : 16}px system-ui, sans-serif`;
  const SECTION_FONT = `700 ${isPhone ? 22 : 14}px system-ui, sans-serif`;
  const SITE_FONT = `600 ${isPhone ? 19 : 15}px system-ui, sans-serif`;
  const GAP = 16;
  const CARD_W = Math.floor((WIDTH - PAD * 2 - GAP * (COLS - 1)) / COLS);
  const CARD_H = Math.round(CARD_W * (7 / 5));
  const STRIP_H = isPhone ? 34 : 28; // card count, above each card
  const CELL_H = STRIP_H + CARD_H;

  const HEADER_H = isPhone ? 128 : 88;
  const SECTION_TITLE_H = 34;
  const SECTION_GAP = 38;
  const sectionBodyH = (cardCount: number) => {
    const rows = Math.max(1, Math.ceil(cardCount / COLS));
    return rows * CELL_H + (rows - 1) * GAP;
  };

  // The leader row and each section have a title; gaps go between them only
  const HEIGHT =
    PAD +
    HEADER_H +
    SECTION_TITLE_H +
    LEADER_ROW.height +
    sections.reduce(
      (sum, s) => sum + SECTION_GAP + SECTION_TITLE_H + sectionBodyH(s.cards.length),
      0
    ) +
    PAD;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // 1. Seeded Starfield Background
  drawStarfield(ctx, WIDTH, HEIGHT, seed);

  // 2. Load all images in parallel via same-origin proxy (with direct fallback)
  const leaderFrontProxy = getProxiedCardImageUrl(deck.leader, false);
  const leaderFrontDirect = getCardImageUrl(deck.leader);
  const leaderBackProxy = getProxiedCardImageUrl(deck.leader, true);
  const leaderBackDirect = getLeaderBackImageUrl(deck.leader);
  const baseFrontProxy = getProxiedCardImageUrl(deck.base, false);
  const baseFrontDirect = getCardImageUrl(deck.base);

  const [leaderFrontImg, leaderBackImg, baseImg, logoImg, sectionImgs] =
    await Promise.all([
      loadImageSafe(leaderFrontProxy, leaderFrontDirect),
      loadImageSafe(leaderBackProxy, leaderBackDirect),
      loadImageSafe(baseFrontProxy, baseFrontDirect),
      loadImageSafe(logoUrl),
      Promise.all(
        sections.map((section) =>
          Promise.all(
            section.cards.map(({ card }) =>
              loadImageSafe(
                getProxiedCardImageUrl(card, false),
                card.imageUrl || getCardImageUrl(card)
              )
            )
          )
        )
      ),
    ]);

  // 3. MOP Logo in upper-right corner, with the site address below it
  const LOGO_H = 84;
  const LOGO_W = logoImg
    ? Math.round(LOGO_H * (logoImg.naturalWidth / logoImg.naturalHeight))
    : LOGO_H * 2;
  const logoX = WIDTH - PAD - LOGO_W;
  const logoY = PAD;

  if (logoImg) {
    ctx.save();
    // The logo is white on black: "screen" drops the black box around it
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(logoImg, logoX, logoY, LOGO_W, LOGO_H);
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = SITE_FONT;
  ctx.textAlign = "center";
  ctx.fillText("murderofporgs.com", logoX + LOGO_W / 2, logoY + LOGO_H + 24);
  ctx.restore();

  // 4. Header
  let cursorY = PAD;
  ctx.fillStyle = "#f8fafc";
  ctx.font = TITLE_FONT;
  const headerTextW = logoX - 32 - PAD;
  drawTruncatedText(ctx, deckName || deck.leader.name || "SWU Deck", PAD, cursorY + 34, headerTextW);

  ctx.fillStyle = "#94a3b8";
  ctx.font = SUBTITLE_FONT;
  const identity = `${deck.leader.name || "Leader"}  ·  ${deck.base.name || "Base"}`;
  const totals = sections
    .map((s) => `${s.total} ${s.id === "main" ? "Main" : "Sideboard"}`)
    .join(" · ");
  const subtitleLines = isPhone ? [identity, totals] : [`${identity}  ·  ${totals}`];
  subtitleLines.forEach((line, i) => {
    drawTruncatedText(ctx, line, PAD, cursorY + (isPhone ? 72 : 66) + i * 32, headerTextW);
  });

  cursorY += HEADER_H;

  // 5. Leader & Base Section
  const drawSectionTitle = (title: string, color: string) => {
    ctx.fillStyle = color;
    ctx.font = SECTION_FONT;
    ctx.fillText(title, PAD, cursorY + 18);
    cursorY += SECTION_TITLE_H;
  };

  drawSectionTitle(LEADER_ROW.title, LEADER_ROW.accent);
  const leaderName = deck.leader.name || "Leader";
  const baseName = deck.base.name || "Base";
  let tileX = PAD;
  for (const [img, width, title] of [
    [leaderFrontImg, LEADER_ROW.frontWidth, leaderName],
    [leaderBackImg, LEADER_ROW.backWidth, leaderName],
    [baseImg, LEADER_ROW.baseWidth, baseName],
  ] as const) {
    drawCardTile(ctx, img, tileX, cursorY, width, LEADER_ROW.height, title);
    tileX += width + LEADER_ROW.gap;
  }
  cursorY += LEADER_ROW.height;

  // 6. Main Deck and Sideboard Sections
  sections.forEach((section, sectionIdx) => {
    cursorY += SECTION_GAP;
    drawSectionTitle(section.title, section.accent);

    section.cards.forEach(({ card, count }, idx) => {
      const x = PAD + (idx % COLS) * (CARD_W + GAP);
      const y = cursorY + Math.floor(idx / COLS) * (CELL_H + GAP);
      drawCountStrip(ctx, count, x, y, CARD_W, STRIP_H, section.accent);
      drawCardTile(
        ctx,
        sectionImgs[sectionIdx][idx],
        x,
        y + STRIP_H,
        CARD_W,
        CARD_H,
        card.name || card.id
      );
    });

    cursorY += sectionBodyH(section.cards.length);
  });

  return canvas;
}

async function renderDeckImageUrl(
  options: RenderDeckImageOptions
): Promise<{ blob: Blob; url: string }> {
  const canvas = await renderDeckImageCanvas(options);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) throw new Error("Failed to generate deck image.");
  return { blob, url: URL.createObjectURL(blob) };
}

export interface DeckImages {
  /** The 8-across image, used for downloads and sharing on every device. */
  blob: Blob;
  url: string;
  /** The 4-across image, drawn only for devices that can be phone width. */
  phoneUrl: string | null;
}

export async function renderDeckImages(
  options: Omit<RenderDeckImageOptions, "layout">
): Promise<DeckImages> {
  const canBePhoneWidth =
    Math.min(window.innerWidth, window.screen.width, window.screen.height) <=
    PHONE_MAX_WIDTH;
  const { blob, url } = await renderDeckImageUrl(options);
  const phone = canBePhoneWidth
    ? await renderDeckImageUrl({ ...options, layout: "phone" })
    : null;
  return { blob, url, phoneUrl: phone?.url ?? null };
}

export function revokeDeckImages(images: DeckImages | null): void {
  if (!images) return;
  URL.revokeObjectURL(images.url);
  if (images.phoneUrl) URL.revokeObjectURL(images.phoneUrl);
}
