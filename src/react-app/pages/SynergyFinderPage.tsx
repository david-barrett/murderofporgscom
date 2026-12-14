import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Compass,
  Cpu,
  Crown,
  Layers,
  RotateCw,
  Search,
  Sparkles,
} from "lucide-react";
import { Seo } from "../components/Seo";
import {
  CardPreviewModal,
  type CardPreviewState,
} from "../components/CardPreviewModal";
import { ASPECT_CONFIG } from "../lib/consts";
import { type CardCache, getCardImageUrl } from "../../lib/decks";
import {
  type SynergyAnalysisResult,
  type SynergyFormat,
  buildHeuristicSynergies,
  filterLeadersByFormat,
  filterLegalSynergyPool,
  getAvailableSets,
  getLeadersFromCache,
} from "../../lib/synergyFinder";
import { findCardData } from "../../lib/deckGrader";
import cardCache from "../../data/card-cache.json";

const CACHE = (cardCache || {}) as CardCache;

const BASE_COLORS = ["Any", "Aggression", "Command", "Cunning", "Vigilance"] as const;

const FORMAT_OPTIONS: Array<{
  id: SynergyFormat;
  label: string;
  description: string;
}> = [
  {
    id: "single_set",
    label: "Single Set",
    description: "Prerelease / Draft pool",
  },
  {
    id: "premier",
    label: "Premier",
    description: "Rotated-in & non-banned",
  },
  {
    id: "eternal",
    label: "Eternal",
    description: "All non-banned sets",
  },
];

export default function SynergyFinderPage() {
  const leaders = useMemo(() => getLeadersFromCache(CACHE), []);
  const sets = useMemo(() => getAvailableSets(CACHE), []);

  const [leaderSearch, setLeaderSearch] = useState("");
  const [selectedLeaderId, setSelectedLeaderId] = useState<string>(
    () => leaders[0]?.id ?? ""
  );
  const [baseAspect, setBaseAspect] = useState<string>("Any");
  const [format, setFormat] = useState<SynergyFormat>("premier");
  const [selectedSet, setSelectedSet] = useState<string>(
    () => sets[sets.length - 1]?.code ?? "HMW"
  );

  const [isLoading, setIsLoading] = useState(false);
  const [source, setSource] = useState<"gemini" | "heuristic" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SynergyAnalysisResult | null>(null);
  const [previewCard, setPreviewCard] = useState<CardPreviewState | null>(null);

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
      formatFilteredLeaders.find((l) => l.id === selectedLeaderId) ??
      filteredLeaders[0] ??
      formatFilteredLeaders[0] ??
      null,
    [formatFilteredLeaders, filteredLeaders, selectedLeaderId]
  );

  const legalPool = useMemo(() => {
    if (!selectedLeader) return [];
    return filterLegalSynergyPool({
      cardCache: CACHE,
      leader: selectedLeader,
      baseAspect,
      format,
      selectedSet,
      maxCandidates: 180,
    });
  }, [selectedLeader, baseAspect, format, selectedSet]);

  const handleFindSynergies = async () => {
    if (!selectedLeader) return;
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/synergy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          leaderId: selectedLeader.id,
          baseAspect,
          format,
          selectedSet: format === "single_set" ? selectedSet : undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.analysis) {
        setResult(data.analysis as SynergyAnalysisResult);
        setSource("gemini");
        setIsLoading(false);
        return;
      }

      if (data.error && data.configured) {
        setErrorMsg(data.error);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not reach /api/synergy"
      );
    }

    // Fallback to deterministic keyword/trait synergy engine
    setResult(
      buildHeuristicSynergies({
        leader: selectedLeader,
        baseAspect,
        format,
        selectedSet,
        candidates: legalPool,
      })
    );
    setSource("heuristic");
    setIsLoading(false);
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
                Pick a Leader, Base color, and format pool to uncover high-synergy cards.
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-300 bg-slate-950/80 px-4 py-2.5 rounded-xl border border-slate-800/80 shadow-inner">
            Candidate Pool: <span className="font-bold text-cyan-400">{legalPool.length}</span> legal cards
          </div>
        </header>

        {/* CONTROLS & LEADER PREVIEW */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* LEFT: SELECTORS */}
          <div className="bg-slate-900/80 backdrop-blur-md p-4 sm:p-6 rounded-2xl border border-slate-800/80 space-y-5 shadow-xl min-w-0">
            {/* Format / Card Pool (first, filters available leaders) */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-400" /> Format / Card Pool
              </label>
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                      format === opt.id
                        ? "bg-cyan-950/70 border-cyan-500 text-cyan-300"
                        : "bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-600"
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] opacity-75 leading-tight mt-0.5">
                      {opt.description}
                    </div>
                  </button>
                ))}
              </div>

              {format === "single_set" && (
                <select
                  value={selectedSet}
                  onChange={(e) => setSelectedSet(e.target.value)}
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
                  onChange={(e) => setLeaderSearch(e.target.value)}
                  placeholder="Filter leaders by name or set..."
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 placeholder:text-slate-600"
                />
              </div>
              <select
                value={selectedLeader?.id ?? ""}
                onChange={(e) => setSelectedLeaderId(e.target.value)}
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

            {/* Base Color */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400" /> Base Color
              </label>
              <div className="flex flex-wrap gap-2">
                {BASE_COLORS.map((color) => {
                  const cfg = ASPECT_CONFIG[color];
                  const active = baseAspect === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setBaseAspect(color)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                        active
                          ? "bg-cyan-600 text-slate-950 border-cyan-400 font-bold shadow-sm"
                          : "bg-slate-950/80 text-slate-300 border-slate-800 hover:border-slate-600"
                      }`}
                    >
                      {cfg && <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />}
                      {color}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleFindSynergies}
              disabled={isLoading || !selectedLeader}
              className="w-full py-3 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-60 text-slate-950 font-bold rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/30 transition-all text-xs tracking-wide cursor-pointer"
            >
              <Cpu size={16} className={isLoading ? "animate-spin" : ""} />
              {isLoading ? "Scanning Synergies..." : "Find Synergizing Cards"}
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

        {/* RESULTS SECTION */}
        {errorMsg && (
          <div className="bg-red-950/60 border border-red-800/80 rounded-xl p-3.5 text-xs text-red-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-red-300 block">
                AI Synergy Lookup Error (fell back to Heuristic Synergy Scan):
              </span>
              <span className="font-mono text-[11px]">{errorMsg}</span>
            </div>
          </div>
        )}

        {result && (
          <section className="bg-slate-900/80 backdrop-blur-md border border-slate-800/80 rounded-2xl p-4 sm:p-6 shadow-xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" /> Recommended Synergy Package
              </h3>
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
                            : ""}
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
          </section>
        )}

        <CardPreviewModal
          preview={previewCard}
          onClose={() => setPreviewCard(null)}
        />
      </div>
    </>
  );
}
