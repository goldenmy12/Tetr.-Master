import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Send, Sparkles, Target, X } from 'lucide-react';
import {
  AICoachAnalysis,
  BoardDiagnostics,
  GameMode,
  LiveStats,
  MoveHint,
  PieceType,
  RunRecord,
} from '../game/types';

interface AICoachModalProps {
  open: boolean;
  onClose: () => void;
  mode: GameMode;
  boardAscii: string;
  activePiece: PieceType;
  holdPiece: PieceType | null;
  nextQueue: PieceType[];
  stats: LiveStats;
  diagnostics: BoardDiagnostics;
  faultsByPiece: Record<PieceType, number>;
  history: RunRecord[];
  localMoveHint: MoveHint | null;
}

const QUICK_QUESTIONS = [
  'How do I break sub-40s in 40L Sprint?',
  'When should I use 180° rotation kicks?',
  'How can I fix my S and Z finesse faults?',
  'How do I improve my All Clear chain rate?',
];

export function AICoachModal({
  open,
  onClose,
  mode,
  boardAscii,
  activePiece,
  holdPiece,
  nextQueue,
  stats,
  diagnostics,
  faultsByPiece,
  history,
  localMoveHint,
}: AICoachModalProps) {
  const [analysis, setAnalysis] = useState<AICoachAnalysis | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [qaMessages, setQaMessages] = useState<Array<{ role: 'user' | 'coach'; text: string }>>([]);
  const [loadingQa, setLoadingQa] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);

  if (!open) return null;

  const runAnalysis = async () => {
    setLoadingAnalysis(true);
    setAnalysisError(null);
    try {
      const res = await fetch('/api/coach/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          boardAscii,
          activePiece,
          holdPiece: holdPiece ?? 'None',
          nextQueue: nextQueue.slice(0, 5),
          stats: {
            elapsedSec: Number((stats.elapsedMs / 1000).toFixed(2)),
            lines: stats.lines,
            pieces: stats.pieces,
            pps: Number(stats.pps.toFixed(2)),
            kpp: Number(stats.kpp.toFixed(2)),
            finessePercent: Number(stats.finessePercent.toFixed(1)),
            finesseFaults: stats.finesseFaults,
            tspins: stats.tspins,
            spins180: stats.spins180,
            allClears: stats.allClears,
            maxB2B: stats.maxB2B,
            maxCombo: stats.maxCombo,
          },
          diagnostics: {
            holes: diagnostics.holes,
            bumpiness: diagnostics.bumpiness,
            maxHeight: diagnostics.maxHeight,
            wellCol: diagnostics.wellCol + 1,
            wellDepth: diagnostics.wellDepth,
            parityDiff: diagnostics.parityDiff,
            cellsMod4: diagnostics.cellsMod4,
          },
          faultsByPiece,
          recentHistory: history.slice(-5).map((r) => ({
            mode: r.mode,
            sec: Number((r.durationMs / 1000).toFixed(2)),
            pps: Number(r.pps.toFixed(2)),
            finesse: Number(r.finessePercent.toFixed(1)),
            kpp: Number(r.kpp.toFixed(2)),
            faults: r.finesseFaults,
            spins180: r.spins180,
            allClears: r.allClears,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Server responded with ${res.status}`);
      }
      setAnalysis(data.analysis);
    } catch (err: unknown) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to reach AI Coach.');
    } finally {
      setLoadingAnalysis(false);
    }
  };

  const askCoach = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setQuestion('');
    setQaError(null);
    setQaMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setLoadingQa(true);
    try {
      const res = await fetch('/api/coach/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          context: {
            mode,
            pps: Number(stats.pps.toFixed(2)),
            finessePercent: Number(stats.finessePercent.toFixed(1)),
            kpp: Number(stats.kpp.toFixed(2)),
            holes: diagnostics.holes,
            wellCol: diagnostics.wellCol + 1,
            faultsByPiece,
            recentSprintTimesSec: history
              .filter((r) => r.mode === 'sprint40' && r.completed)
              .slice(-4)
              .map((r) => Number((r.durationMs / 1000).toFixed(2))),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Server responded with ${res.status}`);
      }
      setQaMessages((prev) => [...prev, { role: 'coach', text: data.answer }]);
    } catch (err: unknown) {
      setQaError(err instanceof Error ? err.message : 'Unable to reach AI Coach.');
    } finally {
      setLoadingQa(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="TETR.LAB AI Coach"
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-[#0F141E] border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              className="text-lg font-bold text-slate-50"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              AI Performance Coach
            </h2>
            <p className="text-xs text-slate-400">
              Analyzes your live board, Finesse fault profile, and Sprint progression to tell you what you did right and how to climb TETR.IO ranks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Coach"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Deep AI Session & Board Review */}
          <div className="lg:col-span-7 space-y-4">
            {/* Instant On-Board Local Move Finder Summary */}
            <div className="p-4 rounded-xl bg-[#131926] border border-slate-800/90 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" />
                  Live Board Move Recommendation
                </span>
                <span className="font-mono text-slate-400 tabular-nums">
                  Holes: {diagnostics.holes} · Bumpiness: {diagnostics.bumpiness} · Well: Col {diagnostics.wellCol + 1}
                </span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">
                {localMoveHint
                  ? localMoveHint.reason
                  : 'Place a few pieces to see real-time optimal placement suggestions.'}
              </p>
            </div>

            {/* Deep AI Coaching Action */}
            <div className="p-5 rounded-xl bg-[#131926] border border-slate-800/90 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Deep Run &amp; Board Critique
                  </h3>
                  <p className="text-xs text-slate-400">
                    Sends your board, PPS/KPP/Finesse telemetry, and recent trend for personalized X-Rank coaching.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={runAnalysis}
                  disabled={loadingAnalysis}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {loadingAnalysis ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Analyzing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Analyze My Play
                    </>
                  )}
                </button>
              </div>

              {analysisError && (
                <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{analysisError}</span>
                </div>
              )}

              {!analysis && !loadingAnalysis && !analysisError && (
                <div className="p-6 rounded-lg border border-dashed border-slate-800 text-center space-y-1.5">
                  <div className="text-xs font-medium text-slate-300">
                    Ready to review your current stack and session telemetry
                  </div>
                  <div className="text-xs text-slate-500">
                    Click &ldquo;Analyze My Play&rdquo; to see what you did right, your #1 rank bottleneck, and a tailored 10-minute drill.
                  </div>
                </div>
              )}

              {analysis && (
                <div className="space-y-4 pt-2 border-t border-slate-800/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">Estimated TETR.IO Band</span>
                    <span className="text-sm font-bold font-mono text-amber-300">
                      {analysis.rankEstimate}
                    </span>
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed">{analysis.summary}</p>

                  {/* What You Did Right */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      What You Did Right
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside">
                      {analysis.whatYouDidRight.map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Top Bottleneck */}
                  <div className="p-3.5 rounded-lg bg-[#0D121B] border border-amber-500/30 space-y-1">
                    <div className="text-xs font-semibold text-amber-300">Top Bottleneck</div>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {analysis.topBottleneck}
                    </p>
                  </div>

                  {/* Actionable Fixes */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-sky-300">
                      High-Impact Technical Fixes
                    </div>
                    <ol className="space-y-1.5 text-xs text-slate-300 list-decimal list-inside">
                      {analysis.actionableFixes.map((fix, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {fix}
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Recommended Drill & Milestone */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="p-3 rounded-lg bg-[#0D121B] border border-slate-800 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400">
                        Recommended 10-Min Drill
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {analysis.recommendedDrill}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#0D121B] border border-slate-800 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400">
                        Next Rank Milestone
                      </div>
                      <p className="text-xs text-amber-300 font-mono leading-relaxed">
                        {analysis.nextMilestone}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Interactive Q&A Coach */}
          <div className="lg:col-span-5 p-5 rounded-xl bg-[#131926] border border-slate-800/90 flex flex-col min-h-[420px]">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-100">Ask Your TETR.IO Coach</h3>
              <p className="text-xs text-slate-400">
                Ask about 180° kicks, 6-3 stacking, PCO setups, DAS/ARR, or your fault profile.
              </p>
            </div>

            {/* Quick Question Chips */}
            <div className="flex flex-wrap gap-1.5 mb-3">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loadingQa}
                  onClick={() => askCoach(q)}
                  className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-800 text-slate-300 hover:border-amber-400/50 hover:text-amber-200 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Conversation Feed */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1 mb-3">
              {qaMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 text-center px-4">
                  Pick a quick topic above or ask a specific question about your gameplay.
                </div>
              ) : (
                qaMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-amber-400/10 border border-amber-400/25 text-amber-100 ml-6'
                        : 'bg-[#0D121B] border border-slate-800 text-slate-200 mr-4'
                    }`}
                  >
                    <div className="text-[10px] font-mono text-slate-400 mb-1">
                      {msg.role === 'user' ? 'You' : 'AI Coach'}
                    </div>
                    {msg.text}
                  </div>
                ))
              )}
              {loadingQa && (
                <div className="flex items-center gap-2 text-xs text-slate-400 px-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  Coach is analyzing your question…
                </div>
              )}
              {qaError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                  {qaError}
                </div>
              )}
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askCoach(question);
              }}
              className="flex items-center gap-2 pt-2 border-t border-slate-800"
            >
              <label htmlFor="coach-question-input" className="sr-only">
                Ask the AI Coach a question
              </label>
              <input
                id="coach-question-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about 180° spins, finesse, 6-3…"
                className="flex-1 bg-[#0B0E14] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={loadingQa || !question.trim()}
                aria-label="Send question to AI Coach"
                className="p-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
