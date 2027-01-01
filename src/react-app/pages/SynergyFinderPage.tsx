import { Link } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  Cpu,
  Crown,
  Hammer,
  Layers,
  RotateCw,
  Search,
  Share2,
  Sparkles,
} from "lucide-react";
import { Seo } from "../components/Seo";
import {
  CardPreviewModal,
  type CardPreviewState,
} from "../components/CardPreviewModal";
import { DeckShareModal } from "../components/DeckShareModal";
import { DeckGallery } from "../components/DeckGallery";
import { AiFeedback } from "../components/AiFeedback";
import { PageViewMetrics } from "../components/PageViewMetrics";
import { Switch } from "../components/Switch";
import { TabBar } from "../components/TabBar";
import { ASPECT_CONFIG } from "../lib/consts";
import { scrollBelowHeader } from "../lib/scrollBelowHeader";
import { useDeckAddress } from "../lib/useDeckAddress";
import {
  type CardCache,
  type Deck,
  getCardImageUrl,
  getLeaderBackImageUrl,
  parseSWUDBDeck,
} from "../../lib/decks";
import {
  BASE_ASPECTS,
  type BuiltDeckResult,
  type SynergyAnalysisResult,
  type SynergyFormat,
  buildHeuristicSynergies,
  buildSynergyDeck,
  describeLinkedDeck,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getAspectPenalty,
  getAvailableSets,
  getBasePlanetsFromCache,
  getCommonTraits,
  getLeadersFromCache,
  hasNextPremierPool,
  pickLegalBase,
  readSynergyOptions,
} from "../../lib/synergyFinder";
import { InvalidDeckLinkError, decodeDeckLinkToken, encodeDeckLinkToken } from "../../lib/deckProto";
import { findCardData } from "../../lib/deckGrader";
import { buildMetaStats } from "../../lib/metaStats";
import cardCache from "../../data/card-cache.json";
import metaDecksCache from "../../data/meta-decks-v2.json";

const CACHE = (cardCache || {}) as CardCache;
const META_STATS = buildMetaStats(metaDecksCache, CACHE);

const BASE_ASPECT_OPTIONS = [
  { id: "Any", label: "AI picks" },
  ...BASE_ASPECTS.map((id) => ({ id, label: id === "None" ? "No aspect" : id })),
];
const SELECT_CLASS =
  "w-full bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50";

const BASE_FORMAT_OPTIONS: Array<{
  id: SynergyFormat;
  label: string;
  description: string;
}> = [
  {
    id: "single_set",
    label: "Single Set",
    description: "Prerelease / Draft",
  },
  {
    id: "premier",
    label: "Premier",
    description: "Current legal sets",
  },
  // {
  //   id: "next_premier",
  //   label: "Next Premier",
  //   description: "Post-rotation (no 4/5/6)",
  // },
  {
    id: "eternal",
    label: "Eternal",
    description: "All non-banned sets",
  },
];

/** The built deck on screen. The token is null if it has a card that links can't hold. */
interface BuiltDeckView {
  result: BuiltDeckResult;
  deck: Deck;
  token: string | null;
  /** Why the AI chose the base. */
  baseReason?: string;
}

function createDeckView(result: BuiltDeckResult, deck: Deck): BuiltDeckView {
  try {
    return { result, deck, token: encodeDeckLinkToken(deck).token };
  } catch {
    return { result, deck, token: null };
  }
}

export default function SynergyFinderPage() {
  const leaders = useMemo(() => getLeadersFromCache(CACHE), []);
  const sets = useMemo(() => getAvailableSets(CACHE), []);
  const nextPremierAvailable = useMemo(() => hasNextPremierPool(CACHE), []);

  const [leaderSearch, setLeaderSearch] = useState("");
  const [selectedLeaderId, setSelectedLeaderId] = useState<string>(
    () => leaders[0]?.id ?? ""
  );
  const [baseAspect, setBaseAspect] = useState<string>("Any");
  const [aiMode, setAiMode] = useState(true);
  const [allowSplash, setAllowSplash] = useState(false);
  const [useForce, setUseForce] = useState(false);
  const [baseTrait, setBaseTrait] = useState("");
  const [basePlanet, setBasePlanet] = useState("");
  const [format, setFormat] = useState<SynergyFormat>("premier");
  const [selectedSet, setSelectedSet] = useState<string>(
    () => sets[sets.length - 1]?.code ?? "HMW"
  );

  const [busy, setBusy] = useState<"search" | "build" | null>(null);
  const [source, setSource] = useState<"gemini" | "heuristic" | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SynergyAnalysisResult | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [built, setBuilt] = useState<BuiltDeckView | null>(null);
  const builtDeck = built?.result;
  const shareableBuiltDeck = built?.deck;
  const [tab, setTab] = useState<"cards" | "deck">("cards");
  // A new object each time the page should scroll to the results
  const [reveal, setReveal] = useState<{ always: boolean } | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [copiedDeck, setCopiedDeck] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [previewCard, setPreviewCard] = useState<CardPreviewState | null>(null);

  // Counts searches, so a reply that arrives after the options changed is ignored.
  const searchRun = useRef(0);

  const { updateAddress } = useDeckAddress((token) => {
    if (token) openLinkedDeck(token);
    // The page's own menu link has no deck, so put the one on screen back
    else if (built?.token) updateAddress(built.token);
  });

  useEffect(() => {
    if (!reveal || !resultsRef.current) return;
    const { top } = resultsRef.current.getBoundingClientRect();
    const inView = top >= 0 && top < window.innerHeight / 2;
    if (reveal.always || !inView) scrollBelowHeader(resultsRef.current);
  }, [reveal]);

  const clearScreen = () => {
    searchRun.current++;
    setBusy(null);
    setResult(null);
    setSource(null);
    setErrorMsg(null);
    setLinkError(null);
    setBuilt(null);
    setCopiedDeck(false);
    setShowShareModal(false);
  };

  const clearResults = () => {
    clearScreen();
    updateAddress(null);
  };

  /** Show the deck from a link as it is, and select its leader and base aspect. */
  const openLinkedDeck = (token: string) => {
    clearScreen();
    try {
      const { deck } = decodeDeckLinkToken(token, CACHE);
      const leader = leaders.find((l) => l.id === deck.leader.id);
      if (!leader) throw new InvalidDeckLinkError();

      const isIn = (f: SynergyFormat) => filterLeadersByFormat([leader], f, selectedSet).length > 0;
      const nextFormat = [format, "premier" as const, "eternal" as const].find(isIn);
      setFormat(nextFormat ?? "single_set");
      if (!nextFormat) setSelectedSet(leader.set);
      setLeaderSearch("");
      setSelectedLeaderId(leader.id);
      setBaseAspect(deck.base.aspects[0] ?? "None");
      setAiMode(true);
      setAllowSplash(false);
      setUseForce(false);
      setBaseTrait("");
      setBasePlanet("");
      setBuilt({ result: describeLinkedDeck(deck, META_STATS), deck, token });
      setTab("deck");
    } catch (err) {
      console.warn("Could not open the deck link:", err);
      setLinkError(new InvalidDeckLinkError().message);
    }
  };

  const formatFilteredLeaders = useMemo(
    () => filterLeadersByFormat(leaders, format, selectedSet),
    [leaders, format, selectedSet]
  );

  const filteredLeaders = useMemo(() => {
    const q = leaderSearch.trim().toLowerCase();
    if (!q) return formatFilteredLeaders;
    return formatFilteredLeaders.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        (l.subtitle ?? "").toLowerCase().includes(q) ||
        l.set.toLowerCase().includes(q)
    );
  }, [formatFilteredLeaders, leaderSearch]);

  const selectedLeader = useMemo(
    () =>
      filteredLeaders.find((l) => l.id === selectedLeaderId) ??
      filteredLeaders[0] ??
      formatFilteredLeaders[0] ??
      null,
    [filteredLeaders, formatFilteredLeaders, selectedLeaderId]
  );

  const basePlanets = useMemo(
    () => getBasePlanetsFromCache(CACHE, format, selectedSet),
    [format, selectedSet]
  );
  const showBasePlanetDropdown = basePlanets.length > 0;
  const effectiveBasePlanet = showBasePlanetDropdown ? basePlanet : "";

  const graderLink = built?.token ? `/deckgrader?d=${built.token}` : null;

  // Some formats have no base without an aspect
  const baseAspects = useMemo(
    () =>
      BASE_ASPECTS.filter((baseColor) =>
        pickLegalBase({ cardCache: CACHE, baseColor, format, selectedSet })
      ),
    [format, selectedSet]
  );
  const effectiveBaseAspect = baseAspects.includes(baseAspect) ? baseAspect : "Any";

  const traits = useMemo(() => {
    if (aiMode || !selectedLeader) return [];
    const playable = filterLegalSynergyPool({
      cardCache: CACHE,
      leader: selectedLeader,
      baseAspect: effectiveBaseAspect,
      format,
      selectedSet,
    });
    return getCommonTraits(playable);
  }, [aiMode, selectedLeader, effectiveBaseAspect, format, selectedSet]);
  const effectiveBaseTrait = traits.includes(baseTrait) ? baseTrait : "";

  const options = useMemo(
    () =>
      readSynergyOptions({
        aiMode,
        baseAspect: effectiveBaseAspect,
        allowSplash,
        useForce,
        baseTrait: effectiveBaseTrait,
        basePlanet: effectiveBasePlanet,
      }),
    [aiMode, effectiveBaseAspect, allowSplash, useForce, effectiveBaseTrait, effectiveBasePlanet]
  );

  const legalPool = useMemo(() => {
    if (!selectedLeader) return [];
    return filterLegalSynergyPool({
      cardCache: CACHE,
      leader: selectedLeader,
      baseAspect: options.baseAspect,
      baseOptions: options,
      metaStats: META_STATS,
      format,
      selectedSet,
    });
  }, [selectedLeader, options, format, selectedSet]);

  /** Ask for synergy cards and, with `thenBuild`, go straight on to a deck made from them. */
  const findSynergies = async (thenBuild: boolean) => {
    if (!selectedLeader) return;
    clearResults();
    setBusy(thenBuild ? "build" : "search");
    const run = searchRun.current;
    const showAnswer = (answer: SynergyAnalysisResult, from: "gemini" | "heuristic") => {
      const analysis = { ...answer, baseRoll: Math.random() };
      setResult(analysis);
      setSource(from);
      setBusy(null);
      if (thenBuild) {
        buildDeck(analysis, from);
      } else {
        setTab("cards");
        setReveal({ always: false });
      }
    };

    try {
      const res = await fetch("/api/synergy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          leaderId: selectedLeader.id,
          ...(aiMode ? { aiMode, baseAspect: options.baseAspect } : options),
          format,
          selectedSet: format === "single_set" ? selectedSet : undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (run !== searchRun.current) return;
      if (res.ok && data.success && data.analysis) {
        setTraceId(data.traceId ?? null);
        showAnswer(data.analysis as SynergyAnalysisResult, "gemini");
        return;
      }

      if (data.error && data.configured) {
        setErrorMsg(data.error);
      }
    } catch (err) {
      if (run !== searchRun.current) return;
      setErrorMsg(
        err instanceof Error ? err.message : "Could not reach /api/synergy"
      );
    }

    // Fallback to deterministic keyword/trait synergy engine
    showAnswer(
      buildHeuristicSynergies({
        leader: selectedLeader,
        baseAspect: options.baseAspect,
        aspects: baseAspects,
        format,
        selectedSet,
        candidates: legalPool,
        metaStats: META_STATS,
      }),
      "heuristic"
    );
  };

  const handleBuildDeck = () => {
    // Results are cleared when an option changes, so any on screen fit the options
    if (result && source) buildDeck(result, source);
    else void findSynergies(true);
  };

  const buildDeck = (analysis: SynergyAnalysisResult, from: "gemini" | "heuristic") => {
    if (!selectedLeader) return;
    const deckResult = buildSynergyDeck({
      recommendedCards: analysis.recommendedCards,
      legalPool,
      leader: selectedLeader,
      leaderAspects: selectedLeader.aspects,
      baseAspect: options.baseAspect,
      recommendedBaseColor: analysis.recommendedBaseColor,
      metaStats: META_STATS,
      allowSplash: options.allowSplash,
    });
    const baseId = pickLegalBase({
      cardCache: CACHE,
      baseColor: deckResult.chosenBaseColor || options.baseAspect,
      basePlanet: options.basePlanet,
      useForce: options.useForce,
      // A base that ignores a penalty is wasted on a deck without splash cards
      allowSplash: deckResult.cards.some((c) => c.isSplash),
      format,
      selectedSet,
      leader: selectedLeader,
      metaStats: META_STATS,
      recommendedBaseId: analysis.recommendedBase?.id,
      random: () => analysis.baseRoll ?? 0,
    });
    const toEntry = (c: { id: string; count: number }) => ({ id: c.id, count: c.count });
    const deck = parseSWUDBDeck(
      {
        leader: { id: selectedLeader.id, count: 1 },
        base: { id: baseId, count: 1 },
        deck: deckResult.cards.map(toEntry),
        sideboard: deckResult.sideboard.map(toEntry),
      },
      CACHE
    );
    if (from === "gemini") deck.builtByAi = true;
    const view = createDeckView(deckResult, deck);
    const { recommendedBase } = analysis;
    setBuilt({
      ...view,
      baseReason: recommendedBase?.id === baseId ? recommendedBase.reason : undefined,
    });
    updateAddress(view.token);
    setTab("deck");
    setReveal({ always: true });
  };

  return (
    <>
      <Seo
        title="Leader Synergy Finder | Murder of Porgs"
        description="Discover Star Wars: Unlimited cards that synergize with your Leader and Base color across Single Set, Premier, or Eternal."
        path="/synergy"
      />
      <div className="w-full max-w-7xl mx-auto space-y-6 text-left text-slate-100 selection:bg-cyan-500 selection:text-slate-950">
        {/* HEADER */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-900/80 backdrop-blur-md p-4 sm:p-6 rounded-2xl border border-slate-800/80 shadow-xl">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="bg-gradient-to-br from-cyan-500 to-blue-600 p-3 rounded-xl shadow-lg shadow-cyan-500/20 shrink-0">
              <Sparkles className="w-6 h-6 text-slate-950 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-wider text-slate-100 flex flex-wrap items-center gap-2 sm:gap-3">
                LEADER SYNERGY FINDER
                <span className="text-[10px] px-2.5 py-1 rounded-full bg-cyan-950/80 text-cyan-400 border border-cyan-800/60 font-semibold tracking-wide">
                  AI CARD DISCOVERY
                </span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Pick a leader and format, and the AI finds cards that work together and builds a deck.
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-300 bg-slate-950/80 px-4 py-2.5 rounded-xl border border-slate-800/80 shadow-inner">
            Candidate Pool: <span className="font-bold text-cyan-400">{legalPool.length}</span> legal cards
          </div>
        </header>

        {linkError && (
          <div
            role="alert"
            className="bg-red-950/60 border border-red-800/80 rounded-xl p-3.5 text-xs text-red-200 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            {linkError}
          </div>
        )}

        {/* CONTROLS & LEADER PREVIEW */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* LEFT: SELECTORS */}
          <div className="bg-slate-900/80 backdrop-blur-md p-4 sm:p-6 rounded-2xl border border-slate-800/80 space-y-5 shadow-xl min-w-0">
            {/* Format / Card Pool (first, filters available leaders) */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-400" /> Format / Card Pool
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                {BASE_FORMAT_OPTIONS.map((opt) => {
                  const isDisabled =
                    opt.id === "next_premier" && !nextPremierAvailable;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isDisabled}
                      title={
                        isDisabled
                          ? "No future set cards in card cache yet"
                          : undefined
                      }
                      onClick={() => {
                        if (isDisabled) return;
                        setFormat(opt.id);
                        clearResults();
                      }}
                      className={`p-2 rounded-xl border text-left transition ${
                        isDisabled
                          ? "bg-slate-950/40 border-slate-800/60 text-slate-600 opacity-50 cursor-not-allowed"
                          : format === opt.id
                            ? "bg-cyan-950/70 border-cyan-500 text-cyan-300 cursor-pointer"
                            : "bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-600 cursor-pointer"
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className="text-[10px] opacity-75 leading-tight mt-0.5">
                        {isDisabled ? "No future sets yet" : opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>

              {format === "single_set" && (
                <select
                  value={selectedSet}
                  onChange={(e) => {
                    setSelectedSet(e.target.value);
                    clearResults();
                  }}
                  className="w-full mt-2 bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                >
                  {sets.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Leader Search & Select */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-400" /> Select Leader
                </label>
                <span className="text-[10px] text-slate-400">
                  {filteredLeaders.length} available
                </span>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={leaderSearch}
                  onChange={(e) => {
                    const q = e.target.value;
                    setLeaderSearch(q);
                    const qLower = q.trim().toLowerCase();
                    const nextFiltered = qLower
                      ? formatFilteredLeaders.filter(
                          (l) =>
                            l.name.toLowerCase().includes(qLower) ||
                            (l.subtitle ?? "").toLowerCase().includes(qLower) ||
                            l.set.toLowerCase().includes(qLower)
                        )
                      : formatFilteredLeaders;
                    if (
                      nextFiltered.length > 0 &&
                      !nextFiltered.some((l) => l.id === selectedLeaderId)
                    ) {
                      setSelectedLeaderId(nextFiltered[0].id);
                    }
                    clearResults();
                  }}
                  placeholder="Filter leaders by name or set..."
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 placeholder:text-slate-600"
                />
              </div>
              <select
                value={selectedLeader?.id ?? ""}
                onChange={(e) => {
                  setSelectedLeaderId(e.target.value);
                  clearResults();
                }}
                className="w-full bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
              >
                {filteredLeaders.map((leader) => (
                  <option key={leader.id} value={leader.id}>
                    {leader.name}
                    {leader.subtitle ? ` — ${leader.subtitle}` : ""} ({leader.set})
                  </option>
                ))}
              </select>
            </div>

            {/* Base aspect */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400" /> Base aspect
              </label>
              <div className="flex flex-wrap gap-2">
                {BASE_ASPECT_OPTIONS.filter((o) => o.id === "Any" || baseAspects.includes(o.id)).map((color) => {
                  const cfg = ASPECT_CONFIG[color.id];
                  const active = effectiveBaseAspect === color.id;
                  return (
                    <button
                      key={color.id}
                      type="button"
                      onClick={() => {
                        setBaseAspect(color.id);
                        clearResults();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                        active
                          ? "bg-cyan-600 text-slate-950 border-cyan-400 font-bold shadow-sm"
                          : "bg-slate-950/80 text-slate-300 border-slate-800 hover:border-slate-600"
                      }`}
                    >
                      {cfg && <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />}
                      {color.label}
                    </button>
                  );
                })}
              </div>

            </div>

            {/* Options */}
            <div className="space-y-2 border-t border-slate-800/70 pt-3">
              <Switch
                label="AI mode"
                checked={aiMode}
                onChange={(on) => {
                  setAiMode(on);
                  clearResults();
                }}
                className="w-full justify-between"
              />
              <p className="px-1 text-xs text-slate-400">
                {aiMode
                  ? "The AI picks the base, splash, Force, trait and planet."
                  : "Set these yourself. The AI follows them."}
              </p>
              {!aiMode && (
                <div className="space-y-2">
                  <Switch
                    label="Allow +2 splash"
                    checked={allowSplash}
                    onChange={(on) => {
                      setAllowSplash(on);
                      clearResults();
                    }}
                    className="w-full justify-between"
                  />
                  <Switch
                    label="Build around the Force"
                    checked={useForce}
                    onChange={(on) => {
                      setUseForce(on);
                      clearResults();
                    }}
                    className="w-full justify-between"
                  />
                  <label className="block space-y-1 px-1 text-xs font-semibold text-slate-300">
                    <span>Trait</span>
                    <select
                      value={effectiveBaseTrait}
                      onChange={(e) => {
                        setBaseTrait(e.target.value);
                        clearResults();
                      }}
                      className={SELECT_CLASS}
                    >
                      <option value="">None</option>
                      {traits.map((trait) => (
                        <option key={trait} value={trait}>
                          {trait}
                        </option>
                      ))}
                    </select>
                  </label>
                  {showBasePlanetDropdown && (
                    <label className="block space-y-1 px-1 text-xs font-semibold text-slate-300">
                      <span>Planet</span>
                      <select
                        value={basePlanet}
                        onChange={(e) => {
                          setBasePlanet(e.target.value);
                          clearResults();
                        }}
                        className={SELECT_CLASS}
                      >
                        <option value="">Any</option>
                        {basePlanets.map((planet) => (
                          <option key={planet} value={planet}>
                            {planet}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => findSynergies(false)}
              disabled={busy !== null || !selectedLeader}
              className="w-full py-3 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-60 text-slate-950 font-bold rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/30 transition-all text-xs tracking-wide cursor-pointer"
            >
              <Cpu size={16} className={busy === "search" ? "animate-spin" : ""} />
              {busy === "search" ? "Scanning Synergies..." : "Find Synergizing Cards"}
            </button>
            <button
              type="button"
              onClick={handleBuildDeck}
              disabled={busy !== null || !selectedLeader}
              className="w-full -mt-2 py-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 font-bold rounded-xl border border-slate-700 flex items-center justify-center gap-2 transition text-xs tracking-wide cursor-pointer"
            >
              <Hammer size={16} className={busy === "build" ? "animate-pulse" : ""} />
              {busy === "build" ? "Building Deck..." : "Build Deck"}
            </button>
          </div>

          {/* RIGHT: LEADER CARD DETAILS & ART */}
          <div className="lg:col-span-2 bg-slate-900/80 backdrop-blur-md border border-slate-800/80 rounded-2xl p-4 sm:p-6 shadow-xl space-y-5 min-w-0">
            {selectedLeader ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-100">
                        {selectedLeader.name}
                      </h2>
                      {selectedLeader.subtitle && (
                        <span className="text-xs text-slate-400 italic">
                          · {selectedLeader.subtitle}
                        </span>
                      )}
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-950 text-slate-300 border border-slate-800 font-semibold">
                        {selectedLeader.set}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedLeader.aspects.map((asp) => {
                        const cfg = ASPECT_CONFIG[asp];
                        return (
                          <span
                            key={asp}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                              cfg?.badge ?? "bg-slate-900 text-slate-300 border-slate-700"
                            }`}
                          >
                            {cfg && <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />}
                            {asp}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Leader Front & Back Images */}
                <div className="flex flex-wrap items-end gap-4">
                  {selectedLeader.imageUrl && (
                    <div
                      onClick={() =>
                        setPreviewCard({
                          name: selectedLeader.name,
                          url: selectedLeader.imageUrl!,
                          orientation: "horizontal",
                          backUrl: selectedLeader.backImageUrl,
                          initialSide: "front",
                        })
                      }
                      className="group relative h-36 sm:h-44 aspect-[7/5] bg-slate-950 border border-slate-800 rounded-xl overflow-hidden hover:border-cyan-500/70 transition cursor-pointer shadow-md"
                    >
                      <img
                        src={selectedLeader.imageUrl}
                        alt={`${selectedLeader.name} (Front)`}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent p-2 pt-5">
                        <span className="text-[10px] font-semibold text-amber-400">
                          Leader · Front
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedLeader.backImageUrl && selectedLeader.imageUrl && (
                    <div
                      onClick={() =>
                        setPreviewCard({
                          name: selectedLeader.name,
                          url: selectedLeader.imageUrl!,
                          orientation: "horizontal",
                          backUrl: selectedLeader.backImageUrl,
                          initialSide: "back",
                        })
                      }
                      className="group relative h-36 sm:h-44 aspect-[5/7] bg-slate-950 border border-slate-800 rounded-xl overflow-hidden hover:border-amber-500/70 transition cursor-pointer shadow-md"
                    >
                      <img
                        src={selectedLeader.backImageUrl}
                        alt={`${selectedLeader.name} (Back)`}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent p-2 pt-5 flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-amber-400">
                          Deployed · Back
                        </span>
                        <RotateCw size={10} className="text-amber-400" />
                      </div>
                    </div>
                  )}
                </div>

                {/* Leader Ability Text */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-3.5 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                      Front Ability
                    </span>
                    <p className="text-slate-300 leading-relaxed whitespace-pre-line">
                      {selectedLeader.text || "No front ability text cached."}
                    </p>
                  </div>
                  <div className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-3.5 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                      Deployed Unit Ability (Back)
                    </span>
                    <p className="text-slate-300 leading-relaxed whitespace-pre-line">
                      {selectedLeader.back_text || "No back ability text cached."}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400">No leaders found in card cache.</p>
            )}
          </div>
        </div>

        {/* RESULTS: both panels stay mounted, so switching tabs keeps ratings and the comments switch */}
        {(result || builtDeck) && (
          // A full screen high, so the page doesn't shift when switching to a short tab
          <div ref={resultsRef} className="min-h-screen">
            <section
              className="bg-slate-900/80 backdrop-blur-md border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl"
            >
              <TabBar
                name="synergy"
                label="Results"
                tabs={[
                  { id: "cards", label: "Synergy Cards", icon: Sparkles },
                  { id: "deck", label: "Built Deck", icon: Hammer },
                ]}
                active={tab}
                onSelect={setTab}
              />

              {errorMsg && (
                <div className="bg-red-950/60 border border-red-800/80 rounded-xl m-4 sm:m-6 mb-0 sm:mb-0 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-red-300 block">
                      AI Synergy Lookup Error (fell back to Heuristic Synergy Scan):
                    </span>
                    <span className="font-mono text-[11px]">{errorMsg}</span>
                  </div>
                </div>
              )}

              <div
                role="tabpanel"
                id="synergy-panel-cards"
                aria-labelledby="synergy-tab-cards"
                hidden={tab !== "cards"}
                className="p-4 sm:p-6"
              >
                {result ? (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-cyan-400" /> Recommended Synergy Package
                        </h3>
                        {result.recommendedBaseColor && (
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800 font-semibold">
                            Base: {result.recommendedBaseColor === "None" ? "no aspect" : result.recommendedBaseColor}
                          </span>
                        )}
                        {source === "gemini" ? (
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 font-semibold">
                            Powered by Gemini Edge LLM
                          </span>
                        ) : (
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800 font-semibold">
                            Heuristic Synergy Engine
                          </span>
                        )}
                      </div>
                      {!built && (
                        <button
                          type="button"
                          onClick={handleBuildDeck}
                          className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs transition shadow-md cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Hammer size={14} />
                          Build 50-Card Deck
                        </button>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed bg-slate-950/80 border border-slate-800/80 rounded-xl p-4">
                      {result.strategy}
                    </p>

                    {result.synergyThemes.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {result.synergyThemes.map((t, idx) => (
                          <div
                            key={idx}
                            className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-4 space-y-1"
                          >
                            <h4 className="text-xs font-bold text-cyan-400">{t.theme}</h4>
                            <p className="text-xs text-slate-300 leading-relaxed">
                              {t.explanation}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {result.recommendedCards.map((rec, idx) => {
                        const cached = findCardData(rec.id || rec.name, CACHE); 
                        const imgUrl = getCardImageUrl(cached, { id: rec.id });
                        return (
                          <div
                            key={`${rec.id}-${idx}`}
                            className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-3 flex gap-3 hover:border-cyan-500/60 transition"
                          >
                            <div
                              onClick={() =>
                                imgUrl &&
                                setPreviewCard({
                                  name: rec.name,
                                  url: imgUrl,
                                  orientation: "vertical",
                                })
                              }
                              className="w-20 shrink-0 aspect-[5/7] rounded-lg overflow-hidden bg-slate-900 border border-slate-800 cursor-pointer"
                            >
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={rec.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center p-1 text-[10px] text-slate-500 text-center">
                                  {rec.name}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <h5 className="text-xs font-bold text-slate-100 truncate">
                                  {rec.name}
                                </h5>
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-800/60 font-semibold">
                                  {rec.role}
                                </span>
                              </div>
                              {cached && (
                                <p className="text-[10px] text-slate-400">
                                  {cached.type} · {cached.cost ?? 0}c
                                  {Array.isArray(cached.aspects) && cached.aspects.length > 0
                                    ? ` · ${cached.aspects.join(" / ")}`
                                    : ""} · {cached.set}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-300 leading-relaxed">
                                {rec.reason}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {source === "gemini" && traceId && (
                      <AiFeedback key={traceId} traceId={traceId} />
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    This deck was opened from a link. Press "Find Synergizing Cards" to see cards for its leader.
                  </p>
                )}
              </div>

              <div
                role="tabpanel"
                id="synergy-panel-deck"
                aria-labelledby="synergy-tab-deck"
                hidden={tab !== "deck"}
                className="p-4 sm:p-6"
              >
                {builtDeck ? (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
                          <Hammer className="w-4 h-4 text-emerald-400" /> Built Deck ({builtDeck.totalCards} cards)
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                          {shareableBuiltDeck?.base.name && (
                            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                              Base: <strong className="text-slate-100">{shareableBuiltDeck.base.name}</strong>
                              {builtDeck.chosenBaseColor === "None" && ", no aspect"}
                            </span>
                          )}
                          {builtDeck.chosenBaseColor && builtDeck.chosenBaseColor !== "None" && (
                            <span className="px-2 py-0.5 rounded bg-cyan-950/80 border border-cyan-800/60 text-cyan-300 font-semibold">
                              Base aspect: {builtDeck.chosenBaseColor}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                            Units: <strong className="text-cyan-400">{builtDeck.unitCount}</strong>
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                            Events: <strong className="text-amber-400">{builtDeck.eventCount}</strong>
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                            Upgrades: <strong className="text-purple-400">{builtDeck.upgradeCount}</strong>
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400">
                            Curve:{" "}
                            {Object.entries(builtDeck.curve)
                              .map(([k, v]) => `${k}c:${v}`)
                              .join(" · ")}
                          </span>
                        </div>
                        {built.baseReason && (
                          <p className="text-[11px] text-slate-400">Why this base: {built.baseReason}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(builtDeck.exportText);
                            setCopiedDeck(true);
                            setTimeout(() => setCopiedDeck(false), 2000);
                          }}
                          className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-xl text-xs border border-slate-700 transition cursor-pointer inline-flex items-center gap-1.5"
                        >
                          {copiedDeck ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                          {copiedDeck ? "Copied!" : "Copy Decklist"}
                        </button>
                        {graderLink && (
                          <Link
                            to={graderLink}
                            state={{ autoGrade: true }}
                            className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs transition inline-flex items-center gap-1.5"
                          >
                            <Sparkles size={14} />
                            Grade This Deck
                          </Link>
                        )}
                        {shareableBuiltDeck && (
                          <button
                            type="button"
                            onClick={() => setShowShareModal(true)}
                            className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <Share2 size={14} />
                            Share / Image
                          </button>
                        )}
                      </div>
                    </div>

                    {shareableBuiltDeck && (
                      <DeckGallery
                        leader={{
                          name: shareableBuiltDeck.leader.name,
                          frontUrl: getCardImageUrl(shareableBuiltDeck.leader),
                          backUrl: getLeaderBackImageUrl(shareableBuiltDeck.leader),
                        }}
                        base={{
                          name: shareableBuiltDeck.base.name || "Base",
                          frontUrl: getCardImageUrl(shareableBuiltDeck.base),
                        }}
                        main={shareableBuiltDeck.main}
                        side={shareableBuiltDeck.side}
                        comments={builtDeck.cardComments}
                        extraCost={(card) =>
                          getAspectPenalty(card.aspects, [
                            ...shareableBuiltDeck.leader.aspects,
                            ...shareableBuiltDeck.base.aspects,
                          ])
                        }
                        onPreview={setPreviewCard}
                      />
                    )}
                    {source === "gemini" && traceId && (
                      <AiFeedback
                        key={`${traceId}-deck`}
                        traceId={traceId}
                        builtDeck={[
                          `Leader: ${selectedLeader?.name} (${selectedLeader?.id})`,
                          `Base: ${shareableBuiltDeck?.base.name || "Any"} (${shareableBuiltDeck?.base.id || "none"})`,
                          "",
                          builtDeck.exportText,
                        ].join("\n")}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-400">No deck yet. Build one from the synergy cards.</p>
                    <button
                      type="button"
                      onClick={handleBuildDeck}
                      className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs transition shadow-md cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Hammer size={14} />
                      Build 50-Card Deck
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        <CardPreviewModal
          preview={previewCard}
          onClose={() => setPreviewCard(null)}
        />

        {shareableBuiltDeck && (
          <DeckShareModal
            open={showShareModal}
            deck={shareableBuiltDeck}
            deckName={`${selectedLeader?.name || "Synergy"} (${shareableBuiltDeck.base.aspects[0] ?? shareableBuiltDeck.base.name})`}
            onClose={() => setShowShareModal(false)}
          />
        )}
        <PageViewMetrics route="synergy" />
      </div>
    </>
  );
}
