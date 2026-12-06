import React, { useMemo, useState } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import {
  BOARD_COLS,
  GameMode,
  HeatmapData,
  PIECE_COLORS,
  PIECE_TYPES,
  PieceType,
  RunRecord,
  VISIBLE_ROWS,
} from '../game/types';
import { aggregateFaultsByPiece } from '../game/storage';
import { computeCareerRank, getRunRank, RANK_META, RANK_ORDER } from '../game/ranking';

interface AnalyticsModalProps {
  open: boolean;
  onClose: () => void;
  liveHeatmap: HeatmapData;
  history: RunRecord[];
  onClearHistory: () => void;
  onRestoreDemo: () => void;
}

type HeatmapLayer = 'locks' | 'holes' | 'faults';
type HeatmapSource = 'combined' | 'session';

function buildCombinedLocks(history: RunRecord[], liveHeatmap: HeatmapData): number[][] {
  const mat = Array.from({ length: VISIBLE_ROWS }, () => Array(BOARD_COLS).fill(0));
  for (const run of history) {
    if (!run.heatmapSummary) continue;
    for (let r = 0; r < VISIBLE_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        mat[r][c] += run.heatmapSummary[r]?.[c] ?? 0;
      }
    }
  }
  for (let r = 0; r < VISIBLE_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS; c++) {
      mat[r][c] += liveHeatmap.totalLocks[r][c];
    }
  }
  return mat;
}

function formatModeName(mode: GameMode): string {
  switch (mode) {
    case 'sprint40':
      return '40 LINES';
    case 'blitz':
      return 'BLITZ';
    case 'zen':
      return 'ZEN';
    case 'spins':
      return 'SPIN DOJO';
    case 'bot':
      return 'VS BOT';
    case 'royale99':
      return 'MODO 99';
    case 'allclear':
      return 'ALL CLEAR';
    case 'finesse':
      return 'FINESSE';
  }
}

export function AnalyticsModal({
  open,
  onClose,
  liveHeatmap,
  history,
  onClearHistory,
  onRestoreDemo,
}: AnalyticsModalProps) {
  const [layer, setLayer] = useState<HeatmapLayer>('locks');
  const [pieceFilter, setPieceFilter] = useState<'ALL' | PieceType>('ALL');
  const [source, setSource] = useState<HeatmapSource>('combined');
  const [modeFilter, setModeFilter] = useState<'all' | GameMode>('all');
  const [hoveredCell, setHoveredCell] = useState<{ r: number; c: number; val: number } | null>(null);

  const sprintRuns = useMemo(
    () => history.filter((r) => r.mode === 'sprint40' && r.completed),
    [history]
  );

  const filteredRuns = useMemo(() => {
    const list = modeFilter === 'all' ? history : history.filter((r) => r.mode === modeFilter);
    return [...list].reverse();
  }, [history, modeFilter]);

  const heatmapMatrix = useMemo(() => {
    if (layer === 'holes') {
      return liveHeatmap.holesCreated;
    }
    if (layer === 'faults') {
      // Expand column faults vertically so player sees hot columns clearly
      return Array.from({ length: VISIBLE_ROWS }, () => [...liveHeatmap.faultsByCol]);
    }
    if (pieceFilter !== 'ALL') {
      return liveHeatmap.byPiece[pieceFilter];
    }
    if (source === 'session') {
      return liveHeatmap.totalLocks;
    }
    return buildCombinedLocks(history, liveHeatmap);
  }, [layer, pieceFilter, source, history, liveHeatmap]);

  const heatmapMax = useMemo(() => {
    let m = 0;
    for (let r = 0; r < VISIBLE_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        if (heatmapMatrix[r][c] > m) m = heatmapMatrix[r][c];
      }
    }
    return Math.max(1, m);
  }, [heatmapMatrix]);

  const faultsByPiece = useMemo(() => {
    const histFaults = aggregateFaultsByPiece(history);
    const out = {} as Record<PieceType, number>;
    for (const p of PIECE_TYPES) {
      out[p] =
        (source === 'combined' ? histFaults[p] : 0) + (liveHeatmap.faultsByPiece[p] ?? 0);
    }
    return out;
  }, [history, liveHeatmap, source]);

  const maxPieceFault = Math.max(1, ...Object.values(faultsByPiece));
  const careerRank = useMemo(() => computeCareerRank(history), [history]);
  const careerMeta = RANK_META[careerRank.rank];

  if (!open) return null;

  // Chart calculations (Sprint Time + PPS / Finesse)
  const chartW = 520;
  const chartH = 165;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const bestSprint =
    sprintRuns.length > 0 ? Math.min(...sprintRuns.map((r) => r.durationMs)) : null;
  const avgPps =
    history.length > 0
      ? history.reduce((sum, r) => sum + r.pps, 0) / history.length
      : 0;
  const avgFinesse =
    history.length > 0
      ? history.reduce((sum, r) => sum + r.finessePercent, 0) / history.length
      : 0;
  const totalAllClears = history.reduce((sum, r) => sum + r.allClears, 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Analytics, Placement Heatmap, and Performance History"
    >
      <div className="w-full max-w-6xl max-h-[90vh] bg-[#0F141E] border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              className="text-lg font-bold text-slate-50"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Performance Analytics &amp; Piece Placement Heatmap
            </h2>
            <p className="text-xs text-slate-400">
              Track Sprint speed, 2-step Finesse accuracy, KPP efficiency, and spatial board tendencies.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Analytics Panel"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {/* TETRA RANKINGS (C- to SS) Career Banner & Ladder */}
          <section
            data-testid="rankings-career-panel"
            className="p-5 rounded-xl bg-[#0b0e18] border border-zinc-700/80 space-y-4"
            style={{ borderLeftWidth: 4, borderLeftColor: careerMeta.border }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div
                  className="w-16 h-16 flex items-center justify-center font-display text-3xl font-black border-2 shrink-0"
                  style={{
                    color: careerMeta.color,
                    backgroundColor: careerMeta.bg,
                    borderColor: careerMeta.border,
                    boxShadow: `0 0 22px ${careerMeta.glow}`,
                  }}
                >
                  {careerRank.rank}
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-400">
                    RANKING GERAL (ESCALA C– ATÉ SS)
                  </div>
                  <div
                    className="font-display text-xl font-black uppercase tracking-wide"
                    style={{ color: careerMeta.color }}
                  >
                    {careerMeta.title} · {careerRank.tr.toLocaleString()} TR
                  </div>
                  <div className="text-xs font-mono text-zinc-400 mt-0.5">
                    Melhor partida:{' '}
                    <strong style={{ color: RANK_META[careerRank.bestRank].color }}>
                      {careerRank.bestRank}
                    </strong>{' '}
                    ({careerRank.bestTr.toLocaleString()} TR) · {careerRank.totalGames} partidas ranqueadas
                  </div>
                </div>
              </div>

              <div className="w-full sm:w-64 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">
                    {careerRank.nextRank
                      ? `PROGRESSO PARA ${careerRank.nextRank}`
                      : 'RANK MÁXIMO SS ALCANÇADO'}
                  </span>
                  <span className="text-white font-bold tabular-nums">{careerRank.progressPct}%</span>
                </div>
                <div className="h-2 bg-zinc-900 border border-zinc-800 overflow-hidden">
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${careerRank.progressPct}%`,
                      backgroundColor: careerMeta.color,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Full C- .. SS Rank Tier Ladder with match counts */}
            <div className="grid grid-cols-7 sm:grid-cols-13 gap-1 pt-1">
              {RANK_ORDER.map((tier) => {
                const m = RANK_META[tier];
                const isCurrent = careerRank.rank === tier;
                const count = careerRank.rankCounts[tier];
                return (
                  <div
                    key={tier}
                    className="p-1.5 text-center border transition-colors"
                    style={{
                      borderColor: isCurrent ? m.border : 'rgba(63,63,70,0.65)',
                      backgroundColor: isCurrent ? m.bg : 'rgba(9,11,17,0.85)',
                    }}
                  >
                    <div
                      className="font-display text-xs font-black leading-none"
                      style={{ color: isCurrent || count > 0 ? m.color : '#52525B' }}
                    >
                      {tier}
                    </div>
                    <div className="text-[9px] font-mono text-zinc-400 mt-1 tabular-nums">
                      {count}×
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Top KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-[#131926] border border-slate-800/80">
              <div className="text-xs text-slate-400 mb-1">40L Personal Best</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-400">
                {bestSprint ? `${(bestSprint / 1000).toFixed(2)}s` : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {sprintRuns.length} completed sprint{sprintRuns.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#131926] border border-slate-800/80">
              <div className="text-xs text-slate-400 mb-1">Average Speed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-400">
                {avgPps.toFixed(2)} <span className="text-sm font-normal text-slate-400">PPS</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">X-Rank target: 2.80+ PPS</div>
            </div>
            <div className="p-4 rounded-xl bg-[#131926] border border-slate-800/80">
              <div className="text-xs text-slate-400 mb-1">Avg Finesse Accuracy</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                {avgFinesse.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Optimal target: ≥ 95.0%</div>
            </div>
            <div className="p-4 rounded-xl bg-[#131926] border border-slate-800/80">
              <div className="text-xs text-slate-400 mb-1">Total All Clears</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-violet-400">
                {totalAllClears}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Across {history.length} logged runs</div>
            </div>
          </div>

          {/* Middle Split: Left = 10x20 Interactive Heatmap, Right = Performance History SVG Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Heatmap Section */}
            <section className="lg:col-span-5 p-5 rounded-xl bg-[#131926] border border-slate-800/80 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  10×20 Piece Placement Heatmap
                </h3>
                <div className="flex items-center gap-1 p-0.5 bg-[#0B0E14] rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSource('combined')}
                    className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      source === 'combined'
                        ? 'bg-slate-800 text-slate-100 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All Runs
                  </button>
                  <button
                    type="button"
                    onClick={() => setSource('session')}
                    className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      source === 'session'
                        ? 'bg-slate-800 text-slate-100 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Current
                  </button>
                </div>
              </div>

              {/* Layer Tabs */}
              <div className="flex items-center gap-1 p-1 bg-[#0B0E14] rounded-lg border border-slate-800/90">
                {(
                  [
                    { id: 'locks', label: 'Locked Cells' },
                    { id: 'holes', label: 'Holes Created' },
                    { id: 'faults', label: 'Fault Columns' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLayer(item.id)}
                    className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      layer === item.id
                        ? 'bg-amber-400/15 text-amber-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Piece Type Filter (when viewing Locked Cells) */}
              {layer === 'locks' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPieceFilter('ALL')}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                      pieceFilter === 'ALL'
                        ? 'bg-slate-200 text-slate-950 font-semibold'
                        : 'bg-[#0B0E14] text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    All
                  </button>
                  {PIECE_TYPES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPieceFilter(p);
                        setSource('session');
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors border ${
                        pieceFilter === p
                          ? 'text-slate-950 font-bold border-transparent'
                          : 'bg-[#0B0E14] text-slate-300 border-slate-800 hover:border-slate-600'
                      }`}
                      style={
                        pieceFilter === p
                          ? { backgroundColor: PIECE_COLORS[p].base }
                          : undefined
                      }
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}

              {/* 10x20 Matrix Grid */}
              <div className="flex items-start gap-5">
                <div className="bg-[#090D14] p-2 rounded-lg border border-slate-800 shrink-0">
                  <div className="grid grid-cols-10 gap-[2px]">
                    {heatmapMatrix.map((row, r) =>
                      row.map((val, c) => {
                        const intensity = val / heatmapMax;
                        let bg = '#121824';
                        if (val > 0) {
                          if (layer === 'holes') {
                            bg = `rgba(248, 113, 113, ${0.2 + intensity * 0.78})`;
                          } else if (layer === 'faults') {
                            bg = `rgba(251, 146, 60, ${0.15 + intensity * 0.75})`;
                          } else if (intensity > 0.7) {
                            bg = `rgba(239, 68, 68, ${0.35 + intensity * 0.6})`;
                          } else if (intensity > 0.35) {
                            bg = `rgba(245, 158, 11, ${0.25 + intensity * 0.65})`;
                          } else {
                            bg = `rgba(56, 189, 248, ${0.18 + intensity * 0.5})`;
                          }
                        }
                        return (
                          <div
                            key={`${r}-${c}`}
                            onMouseEnter={() => setHoveredCell({ r, c, val })}
                            onMouseLeave={() => setHoveredCell(null)}
                            className="w-[18px] h-[14px] rounded-[2px] transition-colors"
                            style={{ backgroundColor: bg }}
                            title={`Row ${VISIBLE_ROWS - r}, Col ${c + 1}: ${val}`}
                          />
                        );
                      })
                    )}
                  </div>
                  {/* Column numbers 1..10 */}
                  <div className="grid grid-cols-10 gap-[2px] mt-1.5 text-center text-[10px] font-mono text-slate-500">
                    {Array.from({ length: BOARD_COLS }, (_, i) => (
                      <span key={i}>{i + 1}</span>
                    ))}
                  </div>
                </div>

                {/* Right side of Heatmap: Faults by Piece + Hover Readout */}
                <div className="flex-1 min-w-0 space-y-4">
                  <div className="text-xs text-slate-400 min-h-[38px]">
                    {hoveredCell ? (
                      <div className="font-mono tabular-nums text-slate-200">
                        Row {VISIBLE_ROWS - hoveredCell.r} · Col {hoveredCell.c + 1}
                        <div className="text-amber-400 font-semibold">
                          {hoveredCell.val} {layer === 'locks' ? 'locks' : layer === 'holes' ? 'holes' : 'faults'}
                        </div>
                      </div>
                    ) : (
                      <span>
                        Hover any cell to inspect density. A clean dark column indicates a disciplined 6-3 (Col 7) or 9-0 (Col 10) Quad well.
                      </span>
                    )}
                  </div>

                  {/* Finesse Faults By Piece */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">Finesse Faults by Piece</div>
                    {PIECE_TYPES.map((p) => {
                      const count = faultsByPiece[p];
                      const pct = (count / maxPieceFault) * 100;
                      return (
                        <div key={p} className="flex items-center gap-2 text-xs font-mono">
                          <span
                            className="w-4 font-bold"
                            style={{ color: PIECE_COLORS[p].base }}
                          >
                            {p}
                          </span>
                          <div className="flex-1 h-2 bg-[#0B0E14] rounded-sm overflow-hidden">
                            <div
                              className="h-full rounded-sm"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: PIECE_COLORS[p].base,
                              }}
                            />
                          </div>
                          <span className="w-7 text-right text-slate-400 tabular-nums">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Performance History SVG Charts */}
            <section className="lg:col-span-7 space-y-5">
              {/* Chart 1: 40L Sprint Time Progression */}
              <div className="p-5 rounded-xl bg-[#131926] border border-slate-800/80">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      40L Sprint Time Progression (Lower is Faster)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Tracks improvement across completed 40-line sprints.
                    </p>
                  </div>
                  {bestSprint && (
                    <span className="text-xs font-mono text-amber-400 tabular-nums">
                      PB {(bestSprint / 1000).toFixed(2)}s
                    </span>
                  )}
                </div>

                {sprintRuns.length < 2 ? (
                  <div className="h-36 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
                    Complete at least 2 40L Sprints to plot your time improvement curve.
                  </div>
                ) : (
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="w-full h-auto overflow-visible"
                    role="img"
                    aria-label="40L Sprint Time improvement line chart"
                  >
                    {(() => {
                      const secs = sprintRuns.map((r) => r.durationMs / 1000);
                      const minS = Math.max(10, Math.floor(Math.min(...secs) - 5));
                      const maxS = Math.ceil(Math.max(...secs) + 5);
                      const range = Math.max(1, maxS - minS);

                      const pts = sprintRuns.map((r, i) => {
                        const x =
                          padL +
                          (sprintRuns.length === 1
                            ? innerW / 2
                            : (i / (sprintRuns.length - 1)) * innerW);
                        const y = padT + ((maxS - r.durationMs / 1000) / range) * innerH;
                        return { x, y, val: r.durationMs / 1000, pps: r.pps };
                      });

                      const pathD = pts
                        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                        .join(' ');
                      const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

                      return (
                        <>
                          {/* Horizontal grid */}
                          {[0, 0.5, 1].map((t) => {
                            const y = padT + t * innerH;
                            const label = (maxS - t * range).toFixed(0);
                            return (
                              <g key={t}>
                                <line
                                  x1={padL}
                                  x2={chartW - padR}
                                  y1={y}
                                  y2={y}
                                  stroke="#1E293B"
                                  strokeDasharray="3 3"
                                />
                                <text
                                  x={padL - 8}
                                  y={y + 4}
                                  textAnchor="end"
                                  fill="#64748B"
                                  fontSize="10"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {label}s
                                </text>
                              </g>
                            );
                          })}
                          <path d={areaD} fill="rgba(245, 158, 11, 0.12)" />
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#F59E0B"
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                          />
                          {pts.map((pt, idx) => (
                            <g key={idx}>
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r="3.8"
                                fill="#0F141E"
                                stroke="#F59E0B"
                                strokeWidth="2"
                              />
                              <text
                                x={pt.x}
                                y={pt.y - 9}
                                textAnchor="middle"
                                fill="#FDE68A"
                                fontSize="9.5"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {pt.val.toFixed(1)}s
                              </text>
                              <text
                                x={pt.x}
                                y={chartH - 6}
                                textAnchor="middle"
                                fill="#64748B"
                                fontSize="9.5"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                #{idx + 1}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                )}
              </div>

              {/* Chart 2: PPS Speed & Finesse Accuracy Dual Trend */}
              <div className="p-5 rounded-xl bg-[#131926] border border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Speed (PPS) &amp; Finesse Accuracy (%) Over Sessions
                    </h3>
                    <p className="text-xs text-slate-400">
                      Watch PPS climb alongside clean 2-step Finesse mastery.
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono">
                    <span className="text-sky-400">― PPS</span>
                    <span className="text-emerald-400">― Finesse %</span>
                  </div>
                </div>

                {history.length < 2 ? (
                  <div className="h-36 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
                    Log at least 2 runs to visualize PPS and Finesse progression.
                  </div>
                ) : (
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="w-full h-auto overflow-visible"
                    role="img"
                    aria-label="PPS and Finesse accuracy progression chart"
                  >
                    {(() => {
                      const recent = history.slice(-12);
                      const maxPps = Math.max(3.0, Math.ceil(Math.max(...recent.map((r) => r.pps)) + 0.5));
                      const ppsPts = recent.map((r, i) => ({
                        x: padL + (i / (recent.length - 1)) * innerW,
                        y: padT + (1 - r.pps / maxPps) * innerH,
                        val: r.pps,
                      }));
                      const finPts = recent.map((r, i) => ({
                        x: padL + (i / (recent.length - 1)) * innerW,
                        y: padT + (1 - Math.max(0, Math.min(100, r.finessePercent)) / 100) * innerH,
                        val: r.finessePercent,
                      }));

                      const ppsPath = ppsPts
                        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                        .join(' ');
                      const finPath = finPts
                        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                        .join(' ');

                      return (
                        <>
                          {[0, 0.5, 1].map((t) => {
                            const y = padT + t * innerH;
                            const finLabel = Math.round((1 - t) * 100);
                            return (
                              <g key={t}>
                                <line
                                  x1={padL}
                                  x2={chartW - padR}
                                  y1={y}
                                  y2={y}
                                  stroke="#1E293B"
                                  strokeDasharray="3 3"
                                />
                                <text
                                  x={padL - 8}
                                  y={y + 4}
                                  textAnchor="end"
                                  fill="#64748B"
                                  fontSize="10"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {finLabel}%
                                </text>
                              </g>
                            );
                          })}
                          <path
                            d={finPath}
                            fill="none"
                            stroke="#34D399"
                            strokeWidth="2"
                            strokeDasharray="4 2"
                          />
                          <path d={ppsPath} fill="none" stroke="#38BDF8" strokeWidth="2.4" />
                          {ppsPts.map((pt, idx) => (
                            <g key={idx}>
                              <circle cx={pt.x} cy={pt.y} r="3.2" fill="#38BDF8" />
                              <circle cx={finPts[idx].x} cy={finPts[idx].y} r="3" fill="#34D399" />
                              <text
                                x={pt.x}
                                y={chartH - 6}
                                textAnchor="middle"
                                fill="#64748B"
                                fontSize="9.5"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                R{idx + 1}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                )}
              </div>
            </section>
          </div>

          {/* Run History Table */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-semibold text-slate-100">Session History Log</h3>
                <div className="flex items-center gap-1 p-0.5 bg-[#131926] rounded-lg border border-slate-800">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'sprint40', label: '40 Lines' },
                      { id: 'blitz', label: 'Blitz' },
                      { id: 'royale99', label: 'Modo 99' },
                      { id: 'bot', label: 'VS Bot' },
                      { id: 'allclear', label: 'All Clear' },
                      { id: 'finesse', label: 'Finesse' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setModeFilter(f.id)}
                      className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        modeFilter === f.id
                          ? 'bg-slate-800 text-slate-100 font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRestoreDemo}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-[#131926] border border-slate-800 hover:border-slate-700 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Load Sample Trend
                </button>
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-rose-300 bg-[#131926] border border-slate-800 hover:border-rose-500/40 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear History
                </button>
              </div>
            </div>

            {filteredRuns.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-[#131926] border border-slate-800 text-xs text-slate-400">
                No runs logged for this mode yet. Finish a 40L Sprint, All Clear session, or Finesse Drill to record your first entry.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#131926]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-medium">
                      <th className="py-2.5 px-4">Rank</th>
                      <th className="py-2.5 px-3">Mode</th>
                      <th className="py-2.5 px-3 text-right">TR / Info</th>
                      <th className="py-2.5 px-3 text-right">Time</th>
                      <th className="py-2.5 px-3 text-right">Score</th>
                      <th className="py-2.5 px-3 text-right">PPS</th>
                      <th className="py-2.5 px-3 text-right">Finesse</th>
                      <th className="py-2.5 px-3 text-right">APM</th>
                      <th className="py-2.5 px-4 text-right">PC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                    {filteredRuns.slice(0, 20).map((run) => {
                      const rEval = getRunRank(run);
                      const rm = RANK_META[rEval.rank];
                      return (
                        <tr key={run.id} className="hover:bg-slate-800/35 transition-colors">
                          <td className="py-2.5 px-4">
                            <span
                              className="inline-flex items-center justify-center w-9 py-0.5 font-display font-black text-xs border"
                              style={{
                                color: rm.color,
                                backgroundColor: rm.bg,
                                borderColor: rm.border,
                              }}
                            >
                              {rEval.rank}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-sans font-medium text-slate-200 whitespace-nowrap">
                            {formatModeName(run.mode)}
                            {run.mode === 'royale99' && run.placement ? (
                              <span className="ml-1.5 text-[10px] font-mono text-[#F5C438]">
                                #{run.placement}
                              </span>
                            ) : null}
                            {run.mode === 'bot' && typeof run.won === 'boolean' ? (
                              <span
                                className={`ml-1.5 text-[10px] font-mono ${
                                  run.won ? 'text-[#52BD93]' : 'text-[#FF5D7E]'
                                }`}
                              >
                                {run.won ? 'WIN' : 'LOSS'}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-300">
                            {rEval.tr.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right text-amber-300">
                            {(run.durationMs / 1000).toFixed(2)}s
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-100">
                            {(run.score ?? 0).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right text-sky-300">{run.pps.toFixed(2)}</td>
                          <td className="py-2.5 px-3 text-right text-emerald-300">
                            {run.finessePercent.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-rose-300">
                            {run.apm.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-4 text-right text-violet-300">
                            {run.allClears}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
