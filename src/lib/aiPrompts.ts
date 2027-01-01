import { type CardCache, CardType, type Deck, type DeckCard, type RawCard } from "./decks";
import { type DeckAnalysis, FALLBACK_CURVES } from "./deckGrader";
import {
  type MetaStats,
  getBaseAspectUse,
  getClosestDecks,
  getDeckProfile,
  getLeaderShares,
  getSplashUse,
} from "./metaStats";
import {
  type BaseOption,
  type SynergyCandidate,
  type SynergyFormat,
  type SynergyOptions,
  type SynergyPool,
  BASE_ASPECTS,
  filterLegalSynergyPool,
} from "./synergyFinder";

// The prompts for /api/coach and /api/synergy, and the reply format Gemini must
// follow. aiResponses.ts reads the replies, so change the two files together.

/**
 * Saved grades are reused while this stays the same. Raise it after changing the
 * coach prompt, or to grade every deck again once the meta has moved.
 */
export const COACH_PROMPT_VERSION = 1;

const COACH_POOL_SIZE = 80;

// Shared by both prompts, so card comments read the same on every page. Changing
// either one changes the coach prompt, so raise COACH_PROMPT_VERSION too.
const cardCommentStyle = (content: string) =>
  `In one sentence of up to 20 words, say ${content}. Be specific to this deck and its leader, and don't just repeat the card text.`;
const CARD_TEXT_RULE =
  "Base every claim on the card text given here. Don't rely on memory for what a card does.";

const text = { type: "STRING" };
const textList = { type: "ARRAY", items: text };
const cardRefs = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { name: text, count: { type: "INTEGER" } },
    required: ["name", "count"],
  },
};

export const COACH_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    assessment: text,
    strengths: textList,
    weaknesses: textList,
    score: { type: "INTEGER" },
    summary: text,
    mulligan: textList,
    tactics: textList,
    sideboardPlan: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { matchup: text, out: cardRefs, in: cardRefs, reason: text },
        required: ["matchup", "out", "in", "reason"],
      },
    },
    suggestedChanges: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { cut: cardRefs, add: cardRefs, reason: text },
        required: ["cut", "add", "reason"],
      },
    },
    cardComments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: text, comment: text },
        required: ["name", "comment"],
      },
    },
  },
  // Gemini writes the fields in this order, so it weighs the deck before scoring it.
  propertyOrdering: [
    "assessment", "strengths", "weaknesses", "score", "summary", "mulligan", "tactics", "sideboardPlan", "suggestedChanges", "cardComments",
  ],
  required: ["assessment", "strengths", "weaknesses", "score", "summary", "mulligan", "tactics", "sideboardPlan", "suggestedChanges", "cardComments"],
};

export const SYNERGY_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    strategy: text,
    synergyThemes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { theme: text, explanation: text },
        required: ["theme", "explanation"],
      },
    },
    baseAspect: { type: "STRING", enum: BASE_ASPECTS },
    recommendedCards: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { id: text, name: text, role: text, copies: { type: "INTEGER" }, reason: text },
        required: ["id", "name", "role", "copies", "reason"],
      },
    },
    recommendedBase: {
      type: "OBJECT",
      properties: { id: text, reason: text },
      required: ["id", "reason"],
    },
  },
  // The aspect comes before the cards that depend on it, and the base after them.
  propertyOrdering: ["strategy", "synergyThemes", "baseAspect", "recommendedCards", "recommendedBase"],
  required: ["strategy", "synergyThemes", "baseAspect", "recommendedCards", "recommendedBase"],
};

const percent = (share = 0) => `${Math.round(share * 100)}%`;

function getTitle(card: { name?: unknown; subtitle?: unknown }): string {
  const [name, inlineSubtitle = ""] = String(card.name ?? "").split("|").map((s) => s.trim());
  const subtitle = card.subtitle ? String(card.subtitle) : inlineSubtitle;
  return subtitle ? `${name}, ${subtitle}` : name;
}

const oneLine = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

function describeDeckCard(card: DeckCard): string {
  const stats = card.type === CardType.UNIT ? `${card.power ?? "?"}/${card.hp ?? "?"} ${card.arena}` : "";
  return [
    `${card.count}x ${getTitle(card)}`,
    CardType[card.type]?.toLowerCase(),
    `${card.cost}c`,
    stats,
    card.aspects.join("/") || "no aspect",
    card.traits.join(", "),
    oneLine(card.text),
  ]
    .filter(Boolean)
    .join(" | ");
}

function listCards(cards: DeckCard[]): string {
  return cards.map((c) => `${c.count}x ${getTitle(c)}`).join("; ") || "None";
}

/** The best cards the deck could add: in its colours, most played in top 8 decks first. */
export function getCoachCardPool(params: {
  deck: Deck;
  aspects: string[];
  cardCache: CardCache;
  metaStats: MetaStats;
  format: SynergyFormat;
  limit?: number;
}): SynergyCandidate[] {
  const { deck, aspects, cardCache, metaStats, format, limit = COACH_POOL_SIZE } = params;
  const full = new Set(deck.main.filter((c) => c.count >= 3).map((c) => getTitle(c)));
  return filterLegalSynergyPool({
    cardCache,
    leader: { ...deck.leader, aspects },
    baseAspect: aspects[0],
    format,
    metaStats,
  })
    .filter((c) => !full.has(getTitle(c)))
    .slice(0, limit);
}

export function buildCoachPrompt(params: {
  deck: Deck;
  aspects: string[];
  analysis: DeckAnalysis;
  cardCache: CardCache;
  metaStats: MetaStats;
  format: SynergyFormat;
}): string {
  const { deck, aspects, analysis, metaStats, format } = params;
  const pool = getCoachCardPool(params);
  const leaders = getLeaderShares(metaStats);
  const closest = getClosestDecks(deck.main, metaStats, 2);
  const formatName = format === "eternal" ? "Eternal" : "Premier";
  const leaderBack = oneLine(deck.leader.back_text);

  const profile = getDeckProfile(metaStats, deck.leader, deck.base.aspects[0], analysis.totalCards);
  const legal = format === "eternal" ? analysis.validForEternal : analysis.validForPremier;
  const issues = format === "eternal" ? analysis.eternalIssues : analysis.premierIssues;

  return `You are an expert Star Wars: Unlimited judge of deck strength and a deck coach. Grade this ${formatName} deck, then help the player improve it and play it better.

## How to grade
Judge how well the deck would do at a competitive tournament. Work out its plan first, then ask how well these 50 or so cards carry it out:
- Plan: does the leader, base and card choice add up to a clear way to win?
- Card quality and synergy: do the cards support each other and the leader?
- Curve: can it act every round, given how fast or slow the plan is?
- Interaction: can it deal with what opponents do, or win before it matters?
- Consistency: will it draw what it needs, and can it pay for its cards?

Score scale:
- 90 to 100: ready to reach the top 8 of a large tournament.
- 80 to 89: strong, with one or two clear improvements to make.
- 70 to 79: a sound plan with real weaknesses.
- 60 to 69: a real plan and mostly good cards, but loose or untested. It would struggle against tuned decks.
- 50 to 59: a plan can be seen, but about half the cards are filler.
- 30 to 49: playable cards in the right colours, but picked without a plan. A random pile of in-colour cards belongs here.
- Below 30: no plan, and many cards cost extra because of their aspects.

Use judgement, not a checklist:
- There are no required numbers. Few 2-drops, few space units, many events or a few extra cards are fine when the plan covers for them.
- The tournament data is evidence, not a requirement. When the deck shares nearly all its cards with a top 8 deck, it has already proven itself, so score it 85 or more unless a changed card breaks it. An unusual card is fine if it does its job here. A new mix of proven cards has good card quality, so judge how well they work together. If most of the deck is unusual, look hard at whether it really works.
- Judge the deck in front of you, not the leader's reputation.
- Cards in the right colours with a normal curve are not enough for a good score. They must work together.
- A few strong cards, or a theme that only a handful of cards share, don't make a plan. Don't invent a plan for a deck that has none.
- Most decks that players build on purpose belong between 55 and 85. Look at how many cards serve the plan, and choose a number inside the band, not always the same one.
- Use the whole scale, and give the same deck the same score every time.

## How to fill in each field
- assessment: your working notes, which the player doesn't see. In under 120 words: name the plan, name the main deck cards that don't serve it or that cost extra, say roughly how many of the cards that is, and say which band of the scale fits.
- strengths: 1 to 4 short points about this deck, naming cards.
- weaknesses: 1 to 4 short points about this deck, naming cards. Only real ones.
- score: a whole number from 0 to 100 that fits the scale and the points above.
- summary: 2 to 3 sentences on the deck's plan and why it got this score.
- mulligan: exactly 3 short notes: cards to keep, curve or synergy pieces to look for, and cards to send back. Name cards from the main deck.
- tactics: exactly 3 short notes: when and how to deploy the leader, how to split ground and space, and how to use resources each round.
- sideboardPlan: one entry each for "vs. Aggro", "vs. Control" and "vs. Midrange". List the cards to take out and bring in, and a one-sentence reason.
- suggestedChanges: up to 3 main deck swaps, most useful first, each with a one-sentence reason. Return an empty list if the deck doesn't need any.
- cardComments: one entry for every card in the main deck and sideboard. ${cardCommentStyle("what the card does for this deck, or why it is out of place")}

## Rules for card swaps
- Cards in "out" and "cut" must be in the main deck, with no more copies than it has.
- ${
    deck.side.length > 0
      ? 'Cards in "in" must be in the sideboard, with no more copies than it has.'
      : 'The sideboard is empty, so choose cards for "in" from the card pool.'
  }
- Cards in "add" must come from the card pool.
- Every swap adds as many cards as it removes. The limit is 3 copies per card across the main deck and sideboard, unless the card says otherwise.
- Use the card names exactly as written here.
- ${CARD_TEXT_RULE}
- A card costs 2 more for each of its aspect icons that the leader and base don't have. It is still legal.
- Never advise skipping resources before the leader can be deployed.

## Deck facts
- Rough style from its costs: ${analysis.inferredArchetype}
- ${legal ? `Legal in ${formatName}` : `Not legal in ${formatName}: ${issues.join("; ")}. Mention this, but grade the deck's strength.`}
- Main deck cards that appear in recent Premier top 8 decks: ${analysis.provenPercent === null ? "can't be compared" : `${analysis.provenPercent}%. Winning decks are near 100%, and random piles of in-colour cards are around 25%.`}
- Cards with an aspect the leader and base don't have: ${analysis.outOfAspect}
- ${analysis.totalCards} cards: ${analysis.totalUnits} units (${analysis.groundRatio}% ground, ${analysis.spaceRatio}% space), ${analysis.events} events, ${analysis.upgrades} upgrades
- Cards by cost: ${JSON.stringify(analysis.curve)}
${
    profile
      ? `- For comparison, the average of ${profile.sampleSize} top 8 decks ${profile.sameLeader ? "with this leader" : "in similar colours"}: ${profile.units} units, ${profile.events} events, ${profile.upgrades} upgrades, by cost ${JSON.stringify(profile.curve)}`
      : ""
  }

## Deck
Aspects: ${aspects.join(", ") || "None"}
Leader: ${getTitle(deck.leader)} | deploys at ${deck.leader.cost} resources
- Front: ${oneLine(deck.leader.text) || "None"}
- Deployed: ${leaderBack || "None"}
Base: ${getTitle(deck.base)} | ${oneLine(deck.base.text) || "no ability"}

Main deck:
${deck.main.map(describeDeckCard).join("\n")}

Sideboard:
${deck.side.map(describeDeckCard).join("\n") || "Empty"}

## Card pool
Legal cards in the deck's aspects, most played in recent top 8 decks first.
${pool
  .map(
    (c) =>
      `${getTitle(c)} | ${c.type} | ${c.cost}c | ${c.arena} | in ${percent(c.overallShare)} of top 8 decks | ${oneLine(c.text)}`
  )
  .join("\n")}

## Tournament field
From ${metaStats.deckCount} recent Premier top 8 decks.
Most common leaders: ${leaders.slice(0, 8).map((l) => `${l.name} (${l.percent}%)`).join("; ")}

Top 8 decks most like this one:
${closest.map((d) => `- Shares ${d.shared} of this deck's ${analysis.totalCards} cards. ${d.name} with ${getTitle(d.deck.base)}: ${listCards(d.deck.main)}`).join("\n") || "None"}

Decks to expect as opponents:
${leaders.slice(0, 3).map((l) => `- ${l.name}: ${listCards(l.decks[0].deck.main)}`).join("\n")}
`;
}

const SCOPE_LABELS: Record<SynergyFormat, string> = {
  single_set: "Single set, for a prerelease or draft",
  premier: "Premier",
  next_premier: "Premier after the next rotation",
  eternal: "Eternal",
};

const ASPECT_LABELS: Record<string, string> = { None: "a base with no aspect" };
const describeAspect = (aspect: string) => ASPECT_LABELS[aspect] ?? `${aspect}`;

/** What the player set, or that it is up to the AI. */
function describeOptions(options: SynergyOptions): string[] {
  const { aiMode, baseTrait, basePlanet, useForce, allowSplash } = options;
  if (aiMode) {
    return [
      "The player leaves the base, splashing, the Force, and any trait or planet theme to you. Build around a trait, a planet or the Force only if enough good cards support it.",
    ];
  }
  return [
    allowSplash ? "Splashing is allowed." : "Don't splash: use only cards in the deck's aspects.",
    baseTrait && `The player wants the ${baseTrait} trait to matter.`,
    basePlanet && `The base is on ${basePlanet}, so cards that care about that are live.`,
    useForce
      ? "The base gives the Force, so favour cards that use it."
      : "The base doesn't give the Force.",
  ].filter((line): line is string => Boolean(line));
}

function describeSplashUse(metaStats: MetaStats, leader: RawCard): string {
  const all = getSplashUse(metaStats);
  const own = getSplashUse(metaStats, leader);
  const ownText =
    own.decks === 0
      ? "None of them use this leader."
      : own.splashing === 0
        ? `With this leader, none of ${own.decks} do.`
        : `With this leader, ${own.splashing} of ${own.decks} do, with about ${own.copies.toFixed(1)} copies in all: ${own.cards.slice(0, 5).map((c) => `${c.id} ${c.name} (${c.decks} decks)`).join(", ")}.`;
  const advice =
    own.splashing > own.decks / 2
      ? "Most of them do, so splash the same few cards unless your plan doesn't need them."
      : "Not splashing is a good answer for many decks.";
  return `${all.splashing} of ${all.decks} recent top 8 decks splash, with about ${all.copies.toFixed(1)} copies in all. ${ownText} ${advice}`;
}

/** The reply format, with the base limited to those on offer. */
export function getSynergySchema(bases: BaseOption[]) {
  const { recommendedBase, ...properties } = SYNERGY_RESPONSE_SCHEMA.properties;
  const id = { type: "STRING", enum: bases.map((b) => b.id) };
  return {
    ...SYNERGY_RESPONSE_SCHEMA,
    properties: {
      ...properties,
      recommendedBase: { ...recommendedBase, properties: { ...recommendedBase.properties, id } },
    },
  };
}

export function buildSynergyPrompt(params: {
  leader: RawCard;
  options: SynergyOptions;
  /** The base aspects to choose from. Just one if the player set it. */
  aspects: string[];
  format: SynergyFormat;
  selectedSet?: string;
  pool: SynergyPool;
  /** From getBaseOptions. */
  bases: BaseOption[];
  metaStats: MetaStats;
}): string {
  const { leader, options, aspects, format, selectedSet, pool, bases, metaStats } = params;
  const settled = aspects.length === 1 ? aspects[0] : undefined;
  const profile = getDeckProfile(metaStats, leader, settled, 50);
  const aspectUse = getBaseAspectUse(metaStats, leader);
  const { allowSplash } = options;
  const listPool = (cards: SynergyCandidate[], extraCost = "") =>
    cards
      .map((c) =>
        [
          c.id,
          getTitle(c),
          c.type,
          `${c.cost}c${extraCost}`,
          c.arena,
          c.aspects.join("/") || "none",
          c.traits.join(", ") || "none",
          c.leaderDecks
            ? `${percent(c.leaderShare)} with this leader, ${percent(c.overallShare)} overall`
            : `${percent(c.overallShare)} overall`,
          oneLine(c.text),
        ].join(" | ")
      )
      .join("\n");

  return `You are an expert Star Wars: Unlimited deck builder. Design a 50-card deck for this leader.

First settle on one plan for winning that this leader supports: fast, midrange or slow. Then choose cards that all serve that plan. Don't mix cheap aggressive units with slow, expensive ones.

The site builds the deck from your picks: it adds them in the order you list them, then fills any slots left with cards from recent top 8 decks. So list the most important cards first.

How to fill in each field:
- strategy: 2 to 3 sentences on how the deck wins and how the leader supports that.
- synergyThemes: 2 to 4 themes, each with one sentence of explanation.
- baseAspect: ${
    settled
      ? `"${settled}". This is settled.`
      : `the aspect of the base that gives this plan its best cards: ${aspects.join(", ")}.`
  }
- recommendedCards: 17 to 20 different cards, and about 50 cards counting copies.
  - role: "Early Curve", "Core Synergy", "Interaction" or "Finisher".
  - copies: 3 for cards you want every game, 2 for situational or expensive ones, 1 rarely.
  - reason: ${cardCommentStyle("why you picked the card and how it works with the leader")}
- recommendedBase: the id of a base from the list below.${settled ? "" : " It must be in the group for the baseAspect you chose."} Take the one that helps the cards you picked most.
  - reason: ${cardCommentStyle("why this base suits the deck")}

Rules:
- Only use cards from the card pool, with their exact id and name.
- ${
    profile?.sameLeader
      ? "Follow the target curve, which comes from decks with this leader."
      : "Follow the typical curve below for the plan you chose, and no other."
  } Include enough cheap plays and some removal.
- Cards that win tournaments are a strong signal, but choose a less played card when it clearly works better with this leader.
- ${CARD_TEXT_RULE}
${
  settled
    ? ""
    : `- Pick one base aspect, then use the cards for any base, those for that aspect, and a base of that aspect.${allowSplash ? " Anything else is a splash." : ""}
`
}- HP is how much damage the base can take before you lose, so an ability is only worth giving up HP for if the leader or several of your picks make use of it. Otherwise take the base with no ability. 30 HP is normal for one of those, so only call HP extra above 30.
- A base that gives the Force only helps if the leader or your picks say "use the Force". Being a Force unit isn't enough.
${
  aspects.includes("None")
    ? "- A base with no aspect has more HP but gives up a whole aspect of cards. It suits a leader whose own aspects already have enough good cards.\n"
    : ""
}${
    allowSplash
      ? `- A splash card has one aspect icon that the leader and base don't have, so every copy costs 2 more. Never use a card with two such icons. Splash only for a card that does something your own aspects can't do nearly as well at that cost, and say so in its reason. ${describeSplashUse(metaStats, leader)}
- Take a base that ignores an aspect penalty only if you splash. It works once per game, on one card.
`
      : ""
  }
## Leader
${getTitle(leader)} | ${(leader.aspects ?? []).join(", ") || "no aspects"} | ${(leader.traits ?? []).join(", ") || "no traits"} | deploys at ${leader.cost ?? "?"} resources
- Front: ${oneLine(leader.text) || "None"}
- Deployed: ${oneLine(leader.back_text) || "None"}

Base aspect: ${settled ? describeAspect(settled) : "your choice"}
Format: ${SCOPE_LABELS[format]}${format === "single_set" && selectedSet ? ` (${selectedSet})` : ""}
${describeOptions(options).map((line) => `- ${line}`).join("\n")}
${
  aspectUse.length > 0
    ? `- Base aspects in this leader's recent top 8 decks: ${aspectUse.map(([aspect, decks]) => `${aspect} ${decks}`).join(", ")}\n`
    : ""
}
## Bases
id | name | planet | HP | top 8 decks with this leader that use it | ability
${aspects
  .map((aspect) => {
    const rows = bases
      .filter((b) => b.aspect === aspect)
      .map((b) =>
        [b.id, b.name, b.planet || "none", b.hp, b.leaderDecks, b.text || "no ability"].join(" | ")
      );
    return `\n### If baseAspect is ${aspect}\n${rows.join("\n")}\n`;
  })
  .join("")}
## Target for the full 50 cards
${
  profile?.sameLeader
    ? `From ${profile.sampleSize} recent top 8 decks with this leader:
- ${profile.units} units, ${profile.events} events, ${profile.upgrades} upgrades
- Cards by cost: ${JSON.stringify(profile.curve)}`
    : `No recent top 8 decks use this leader. Typical curves by plan, as cards by cost:
${Object.entries(FALLBACK_CURVES).map(([plan, curve]) => `- ${plan}: ${JSON.stringify(curve)}`).join("\n")}
Most decks play 32 to 40 units. Slow decks play more events.`
}

## Card pool, best first
id | name | type | cost | arena | aspects | traits | top 8 use | text
${settled ? "" : "\n### Playable with any base\n"}${listPool(pool.shared)}
${pool.byAspect
  .map(({ aspect, cards }) => `\n### Only with a base of ${aspect}\n${listPool(cards)}\n`)
  .join("")}${
    allowSplash && pool.splash.length > 0
      ? `\n### Only as a splash\nThe 2 extra is shown.${settled ? "" : " Cards for another aspect can be splashed too, also at 2 extra."}\n${listPool(pool.splash, " +2")}\n`
      : ""
  }`;
}
