import {
  type CardCache,
  type Deck,
  normalizeCardId,
  parseSWUDBDeck,
} from "./decks";

/**
 * Append-only enum of SWU set IDs for stable protobuf link encoding.
 * Never renumber existing entries; append new sets at the end.
 */
export enum ProtoSetId {
  UNKNOWN = 0,
  SOR = 1,
  SHD = 2,
  TWI = 3,
  JTL = 4,
  LOF = 5,
  IBH = 6,
  SEC = 7,
  LAW = 8,
  ASH = 9,
  HMW = 10,
  IC27 = 11,
  SKY = 12,
  TS26 = 13,
}

export interface ProtoCardEntry {
  set: ProtoSetId;
  cardNumber: number; // integer card number within set (up to 272+, varint 1-2 bytes)
}

export interface ProtoDeckEntry {
  card: ProtoCardEntry;
  count: number;
}

export interface DeckProtoData {
  leader: ProtoCardEntry;
  base: ProtoCardEntry;
  main: ProtoDeckEntry[];
  side: ProtoDeckEntry[];
  builtByAi?: true;
}

export function cardIdToProtoEntry(rawId: string): ProtoCardEntry {
  const normalized = normalizeCardId(rawId);
  const match = normalized.match(/^([A-Z0-9]+)_(\d+)$/);
  if (match) {
    const [, setCode, numStr] = match;
    const setId = ProtoSetId[setCode.toUpperCase() as keyof typeof ProtoSetId];
    const cardNumber = parseInt(numStr, 10);
    if (typeof setId === "number" && setId > 0 && !Number.isNaN(cardNumber) && cardNumber > 0) {
      return { set: setId, cardNumber };
    }
  }
  return { set: ProtoSetId.UNKNOWN, cardNumber: 0 };
}

export function protoEntryToCardId(entry: ProtoCardEntry): string {
  if (entry.set > 0 && entry.cardNumber > 0) {
    const setCode = ProtoSetId[entry.set];
    if (setCode && setCode !== "UNKNOWN") {
      return `${setCode}_${String(entry.cardNumber).padStart(3, "0")}`;
    }
  }
  return "";
}

// ── Minimal Protobuf Wire-Format Encoder / Decoder (proto3) ─────────
// A card is packed into one uint32: (set << 9) | card_number. Sets up to 31
// and card numbers up to 511 fit in a 2-byte varint.
//
// Cards are grouped by quantity, so the common counts cost nothing per card.
// Each group is sorted and stored as gaps from the previous packed card.
//
// message DeckPayload {
//   uint32 version = 1;
//   uint32 leader = 2;
//   uint32 base = 3;
//   repeated uint32 main_1 = 4;             // 1-ofs, sorted gaps
//   repeated uint32 main_2 = 5;             // 2-ofs, sorted gaps
//   repeated uint32 main_3 = 6;             // 3-ofs, sorted gaps
//   repeated uint32 main_other = 7;         // any other quantity, sorted gaps
//   repeated uint32 main_other_counts = 8;  // quantities matching main_other
//   repeated uint32 side_1 = 9;             // 9-13 repeat 4-8 for the sideboard
//   repeated uint32 side_2 = 10;
//   repeated uint32 side_3 = 11;
//   repeated uint32 side_other = 12;
//   repeated uint32 side_other_counts = 13;
//   bool built_by_ai = 14;                  // left out when false
// }

/** Bump when the layout changes, and keep decoding the older versions. */
const DECK_PROTO_VERSION = 1;
const CARD_NUMBER_BITS = 9;
const MAX_CARD_NUMBER = (1 << CARD_NUMBER_BITS) - 1;
const MAIN_FIRST_FIELD = 4;
const SIDE_FIRST_FIELD = 9;
const BUILT_BY_AI_FIELD = 14;

function packCard(entry: ProtoCardEntry): number {
  if (entry.cardNumber > MAX_CARD_NUMBER) {
    throw new Error(`Card number ${entry.cardNumber} is too large for a share link`);
  }
  return (entry.set << CARD_NUMBER_BITS) | entry.cardNumber;
}

function unpackCard(packed: number): ProtoCardEntry {
  return {
    set: (packed >>> CARD_NUMBER_BITS) as ProtoSetId,
    cardNumber: packed & MAX_CARD_NUMBER,
  };
}

function writeVarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function writeUint32Field(out: number[], fieldNumber: number, value: number): void {
  if (!value) return;
  writeVarint(out, fieldNumber << 3);
  writeVarint(out, value);
}

function writePackedField(out: number[], fieldNumber: number, values: number[]): void {
  if (values.length === 0) return;
  const body: number[] = [];
  for (const value of values) writeVarint(body, value);
  writeVarint(out, (fieldNumber << 3) | 2);
  writeVarint(out, body.length);
  for (const byte of body) out.push(byte);
}

function writeSection(out: number[], firstField: number, entries: ProtoDeckEntry[]): void {
  const sorted = entries
    .map((entry) => ({ packed: packCard(entry.card), count: entry.count }))
    .sort((a, b) => a.packed - b.packed || a.count - b.count);
  const toGaps = (cards: typeof sorted) =>
    cards.map((card, i) => card.packed - (i > 0 ? cards[i - 1].packed : 0));

  for (const count of [1, 2, 3]) {
    writePackedField(
      out,
      firstField + count - 1,
      toGaps(sorted.filter((card) => card.count === count))
    );
  }
  const other = sorted.filter((card) => ![1, 2, 3].includes(card.count));
  writePackedField(out, firstField + 3, toGaps(other));
  writePackedField(out, firstField + 4, other.map((card) => card.count));
}

function readVarint(buf: Uint8Array, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, next: pos };
    }
    shift += 7;
    if (shift > 28) throw new Error("Invalid varint in deck link");
  }
  throw new Error("Deck link is incomplete");
}

function readSection(fields: Map<number, number[]>, firstField: number): ProtoDeckEntry[] {
  const fromGaps = (fieldNumber: number): ProtoCardEntry[] => {
    let packed = 0;
    return (fields.get(fieldNumber) ?? []).map((gap) => {
      packed += gap;
      return unpackCard(packed);
    });
  };

  const entries: ProtoDeckEntry[] = [];
  for (const count of [1, 2, 3]) {
    for (const card of fromGaps(firstField + count - 1)) entries.push({ card, count });
  }
  const other = fromGaps(firstField + 3);
  const counts = fields.get(firstField + 4) ?? [];
  if (other.length !== counts.length) throw new Error("Deck link is damaged");
  other.forEach((card, i) => entries.push({ card, count: counts[i] }));
  return entries;
}

export function encodeDeckProto(data: DeckProtoData): Uint8Array {
  const out: number[] = [];
  writeUint32Field(out, 1, DECK_PROTO_VERSION);
  writeUint32Field(out, 2, packCard(data.leader));
  writeUint32Field(out, 3, packCard(data.base));
  writeSection(out, MAIN_FIRST_FIELD, data.main);
  writeSection(out, SIDE_FIRST_FIELD, data.side);
  writeUint32Field(out, BUILT_BY_AI_FIELD, data.builtByAi ? 1 : 0);
  return new Uint8Array(out);
}

/** Cards come back grouped by quantity, then in set and card number order. */
export function decodeDeckProto(buf: Uint8Array): DeckProtoData {
  const fields = new Map<number, number[]>();
  let pos = 0;

  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    const field = tag.value >>> 3;
    const wire = tag.value & 0x07;
    const head = readVarint(buf, tag.next);
    pos = head.next;

    if (wire === 0) {
      fields.set(field, [head.value]);
    } else if (wire === 2) {
      const end = pos + head.value;
      if (end > buf.length) throw new Error("Deck link is incomplete");
      const body = buf.subarray(0, end);
      const values: number[] = [];
      while (pos < end) {
        const item = readVarint(body, pos);
        values.push(item.value);
        pos = item.next;
      }
      fields.set(field, values);
    } else {
      throw new Error("Deck link is damaged");
    }
  }

  const version = fields.get(1)?.[0];
  if (version !== DECK_PROTO_VERSION) {
    throw new Error(`Unsupported deck link version (${version ?? "none"})`);
  }

  return {
    leader: unpackCard(fields.get(2)?.[0] ?? 0),
    base: unpackCard(fields.get(3)?.[0] ?? 0),
    main: readSection(fields, MAIN_FIRST_FIELD),
    side: readSection(fields, SIDE_FIRST_FIELD),
    ...(fields.get(BUILT_BY_AI_FIELD)?.[0] ? { builtByAi: true } : {}),
  };
}

// ── Deterministic Hash (FNV-1a 32-bit) & PRNG for Starfield Seed ─────
export function hashProtoBytes(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Base64url Link Encoding ─────────────────────────────────────────
// Payloads are too small for deflate to help: it makes real decks longer.
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toProtoDeckEntries(cards: Deck["main"]): ProtoDeckEntry[] {
  return cards.map((c) => {
    const card = cardIdToProtoEntry(c.id);
    // Fail loudly rather than share a deck with cards missing.
    if (card.set === ProtoSetId.UNKNOWN) {
      throw new Error(`Can't make a share link: "${c.name || c.id}" has no known card ID`);
    }
    return { card, count: c.count || c.quantity || 1 };
  });
}

function deckToProtoData(deck: Deck): DeckProtoData {
  return {
    leader: cardIdToProtoEntry(deck.leader.id),
    base: cardIdToProtoEntry(deck.base.id),
    main: toProtoDeckEntries(deck.main),
    side: toProtoDeckEntries(deck.side),
    ...(deck.builtByAi ? { builtByAi: true } : {}),
  };
}

/** The starfield seed comes from the cards alone, so the same deck always gets the same stars. */
function getSeed(data: DeckProtoData): number {
  return hashProtoBytes(encodeDeckProto({ ...data, builtByAi: undefined }));
}

/**
 * Encode a Deck into a base64url protobuf string, and return the deterministic
 * 32-bit proto hash used as the starfield seed. The deck name is not included.
 */
export function encodeDeckLinkToken(deck: Deck): { token: string; seed: number } {
  const data = deckToProtoData(deck);
  return { token: toBase64Url(encodeDeckProto(data)), seed: getSeed(data) };
}

/** What visitors see for any link that doesn't work, whatever is wrong with it. */
export class InvalidDeckLinkError extends Error {
  /** What was wrong, for the console only. */
  readonly reason?: unknown;

  constructor(reason?: unknown) {
    super("This deck link doesn't work. Check that you copied all of it.");
    this.name = "InvalidDeckLinkError";
    this.reason = reason;
  }
}

/** Throws only InvalidDeckLinkError: for damaged links, and those with no cards we know. */
export function decodeDeckLinkToken(
  token: string,
  cardCache: CardCache
): { deck: Deck; seed: number } {
  let parsed: DeckProtoData;
  let seed: number;
  try {
    parsed = decodeDeckProto(fromBase64Url(token.trim()));
    seed = getSeed(parsed);
  } catch (err) {
    throw new InvalidDeckLinkError(err);
  }
  const toRawCard = (entry: ProtoDeckEntry) => ({
    id: protoEntryToCardId(entry.card),
    count: entry.count,
  });

  const deck = parseSWUDBDeck(
    {
      leader: { id: protoEntryToCardId(parsed.leader), count: 1 },
      base: { id: protoEntryToCardId(parsed.base), count: 1 },
      deck: parsed.main.map(toRawCard),
      sideboard: parsed.side.map(toRawCard),
    },
    cardCache
  );
  if (!deck.main.some((card) => card.name)) throw new InvalidDeckLinkError();

  if (parsed.builtByAi) deck.builtByAi = true;
  return { deck, seed };
}

/** Synchronous helper for computing the starfield seed directly from a Deck. */
export function getDeckProtoSeed(deck: Deck): number {
  return getSeed(deckToProtoData(deck));
}
