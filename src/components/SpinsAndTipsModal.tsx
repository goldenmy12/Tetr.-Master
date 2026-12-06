import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { BOARD_COLS, PIECE_COLORS, PieceType } from '../game/types';
import {
  DRILL_CATEGORIES,
  DrillCategory,
  IMPROVEMENT_TIPS,
  SPIN_PATTERNS,
  SpinGuidePattern,
} from '../game/spinsData';
import { getPieceCells } from '../game/srs';
import { drawTetrioMino, ensureMinoAtlasLoaded } from '../game/minoAtlas';
import { subscribeCustomization } from '../game/customization';
import { IconSpins } from './TetrioIcons';

interface SpinsAndTipsModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'spins' | 'tips';
  onPracticeSpin?: (patternId: string) => void;
}

function SpinDiagramCanvas({
  pattern,
  stepIndex,
}: {
  pattern: SpinGuidePattern;
  stepIndex: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const step = pattern.steps[Math.min(stepIndex, pattern.steps.length - 1)];

  useEffect(() => {
    const renderDiagram = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cell = 28;
      const rows = pattern.grid.length;
      const w = BOARD_COLS * cell;
      const h = rows * cell;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Pitch-black TETR.IO matrix background
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (let c = 0; c <= BOARD_COLS; c++) {
        ctx.beginPath();
        ctx.moveTo(c * cell + 0.5, 0);
        ctx.lineTo(c * cell + 0.5, h);
        ctx.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * cell + 0.5);
        ctx.lineTo(w, r * cell + 0.5);
        ctx.stroke();
      }

      // Draw board setup blocks
      for (let r = 0; r < rows; r++) {
        const line = pattern.grid[r];
        for (let c = 0; c < BOARD_COLS; c++) {
          const ch = line[c];
          if (ch === '.' || !ch) continue;
          const tileKey =
            ch === 'I' || ch === 'O' || ch === 'T' || ch === 'S' || ch === 'Z' || ch === 'J' || ch === 'L'
              ? (ch as PieceType)
              : 'G';
          drawTetrioMino(ctx, tileKey, c * cell, r * cell, cell, 0.92);
        }
      }

      const activeStepPiece = step.pieceOverride ?? pattern.piece;

      // Draw ghost of final target pocket if single-piece and not on final step
      if (!pattern.multiSteps && stepIndex < pattern.steps.length - 1) {
        const targetCells = getPieceCells(
          pattern.piece,
          pattern.targetX,
          pattern.targetY,
          pattern.targetRotation
        );
        for (const tc of targetCells) {
          if (tc.x < 0 || tc.x >= BOARD_COLS || tc.y < 0 || tc.y >= rows) continue;
          drawTetrioMino(ctx, 'GHOST', tc.x * cell, tc.y * cell, cell, 0.8, pattern.piece);
        }
      }

      // Draw active piece for current step using beveled TETR.IO sprite + bright white outline
      const cells = getPieceCells(activeStepPiece, step.pieceX, step.pieceY, step.rotation);
      for (const cellPos of cells) {
        if (cellPos.x < 0 || cellPos.x >= BOARD_COLS || cellPos.y < 0 || cellPos.y >= rows) continue;
        drawTetrioMino(ctx, activeStepPiece, cellPos.x * cell, cellPos.y * cell, cell, 1);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cellPos.x * cell + 1, cellPos.y * cell + 1, cell - 2, cell - 2);
      }

      // White TETR.IO open-top outer frame
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(1, h - 1);
      ctx.lineTo(w - 1, h - 1);
      ctx.lineTo(w - 1, 0);
      ctx.stroke();
    };

    renderDiagram();
    ensureMinoAtlasLoaded(renderDiagram);
    return subscribeCustomization(renderDiagram);
  }, [pattern, step, stepIndex]);

  return <canvas ref={canvasRef} className="block bg-black" />;
}

export function SpinsAndTipsModal({
  open,
  onClose,
  initialTab = 'spins',
  onPracticeSpin,
}: SpinsAndTipsModalProps) {
  const [tab, setTab] = useState<'spins' | 'tips'>(initialTab);
  const [categoryFilter, setCategoryFilter] = useState<'all' | DrillCategory>('all');
  const [selectedId, setSelectedId] = useState<string>(SPIN_PATTERNS[0].id);
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  const filteredPatterns =
    categoryFilter === 'all'
      ? SPIN_PATTERNS
      : SPIN_PATTERNS.filter((p) => p.category === categoryFilter);

  const pattern =
    filteredPatterns.find((p) => p.id === selectedId) ??
    SPIN_PATTERNS.find((p) => p.id === selectedId) ??
    filteredPatterns[0] ??
    SPIN_PATTERNS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="four.lol Openers, Spins Guide and Improvement Tips"
    >
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-black border-2 border-white shadow-2xl overflow-hidden">
        {/* Sharp White-Accented TETR.IO Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 shrink-0 gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <IconSpins className="w-5 h-5 text-[#52BD93]" />
            <div>
              <h2 className="font-display text-lg font-black uppercase tracking-wide text-white">
                GUIA FOUR.LOL: ABERTURAS, JOGADAS, ALL CLEAR &amp; SPINS
              </h2>
              <p className="text-xs text-zinc-400">
                TKI-3, DT Cannon, Imperial Cross, SDPC, MKO, STMB Cave, 2nd Bag PC e All-Spins (Z/S/I/L/J/T/180°).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center border border-zinc-700 bg-black p-0.5">
              <button
                type="button"
                onClick={() => setTab('spins')}
                className={`px-3 py-1.5 text-xs font-mono uppercase cursor-pointer transition-colors ${
                  tab === 'spins'
                    ? 'bg-white text-black font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                four.lol &amp; Spins ({SPIN_PATTERNS.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('tips')}
                className={`px-3 py-1.5 text-xs font-mono uppercase cursor-pointer transition-colors ${
                  tab === 'tips'
                    ? 'bg-white text-black font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Dicas Pro ({IMPROVEMENT_TIPS.length})
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Spins Guide"
              className="p-2 border border-zinc-700 text-zinc-300 hover:text-white hover:border-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Category Filter Strip (when on Spins/Openers tab) */}
        {tab === 'spins' && (
          <div className="px-6 py-2.5 border-b border-zinc-800 bg-zinc-950 flex items-center gap-1.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-2.5 py-1 text-[10px] font-mono uppercase border cursor-pointer transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-white text-black border-white font-bold'
                  : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
              }`}
            >
              Todos ({SPIN_PATTERNS.length})
            </button>
            {DRILL_CATEGORIES.map((cat) => {
              const count = SPIN_PATTERNS.filter((p) => p.category === cat).length;
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(cat);
                    const first = SPIN_PATTERNS.find((p) => p.category === cat);
                    if (first) {
                      setSelectedId(first.id);
                      setStepIdx(0);
                    }
                  }}
                  className={`px-2.5 py-1 text-[10px] font-mono uppercase border cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-black border-white font-bold'
                      : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'spins' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left list of filtered patterns */}
              <div className="lg:col-span-4 space-y-1.5 max-h-[500px] overflow-y-auto pr-1">
                {filteredPatterns.map((item) => {
                  const active = item.id === pattern.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setStepIdx(0);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-zinc-900 border-white text-white'
                          : 'bg-black border-zinc-800 text-zinc-300 hover:border-zinc-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm truncate">
                          {item.shortTitle}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.multiSteps && (
                            <span className="text-[9px] font-mono px-1 py-0.5 border border-[#52BD93]/60 text-[#52BD93]">
                              {item.multiSteps.length}P
                            </span>
                          )}
                          <span
                            className="text-xs font-mono font-black px-1.5 py-0.5 text-black"
                            style={{ backgroundColor: PIECE_COLORS[item.piece].base }}
                          >
                            {item.piece}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-zinc-400 uppercase">
                        <span>{item.category}</span>
                        <span>{item.difficulty}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Interactive Step-by-Step Diagram + Direct Practice CTA */}
              <div className="lg:col-span-8 bg-zinc-950 border border-zinc-800 p-5 flex flex-col gap-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#52BD93]">
                      {pattern.category} · {pattern.difficulty}
                      {pattern.multiSteps ? ` · ${pattern.multiSteps.length} PEÇAS SEQUENCIAIS` : ''}
                    </div>
                    <h3 className="font-display text-2xl font-black text-white mt-0.5">
                      {pattern.title}
                    </h3>
                    <p className="text-xs text-zinc-300 mt-1 max-w-xl leading-relaxed">
                      {pattern.summary}
                    </p>
                  </div>
                  {onPracticeSpin && (
                    <button
                      type="button"
                      onClick={() => {
                        onPracticeSpin(pattern.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-white text-black font-display font-black uppercase text-xs tracking-wider hover:bg-[#52BD93] transition-colors cursor-pointer shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Praticar no Dojo
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                  {/* Diagram */}
                  <div className="md:col-span-6 flex flex-col items-center gap-3">
                    <SpinDiagramCanvas pattern={pattern} stepIndex={stepIdx} />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                        disabled={stepIdx === 0}
                        className="px-2.5 py-1.5 border border-zinc-700 text-xs font-mono text-white disabled:opacity-35 hover:border-white cursor-pointer inline-flex items-center gap-1"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Anterior
                      </button>
                      <span className="text-xs font-mono text-zinc-300 px-2 tabular-nums">
                        Passo {stepIdx + 1} / {pattern.steps.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setStepIdx((i) => Math.min(pattern.steps.length - 1, i + 1))
                        }
                        disabled={stepIdx === pattern.steps.length - 1}
                        className="px-2.5 py-1.5 border border-zinc-700 text-xs font-mono text-white disabled:opacity-35 hover:border-white cursor-pointer inline-flex items-center gap-1"
                      >
                        Próximo
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Numbered Step-by-Step Instructions */}
                  <div className="md:col-span-6 space-y-2.5">
                    {pattern.steps.map((st, i) => {
                      const isCurrent = i === stepIdx;
                      return (
                        <button
                          key={st.label}
                          type="button"
                          onClick={() => setStepIdx(i)}
                          className={`w-full text-left p-3 border transition-colors cursor-pointer ${
                            isCurrent
                              ? 'border-white bg-black'
                              : 'border-zinc-800 bg-black/40 hover:border-zinc-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-bold text-xs text-white">
                              {st.label}
                            </span>
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-white text-black shrink-0">
                              {st.keyHint}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{st.note}</p>
                        </button>
                      );
                    })}

                    <div className="p-3 border border-zinc-800 bg-black space-y-1">
                      <div className="text-[10px] font-mono uppercase text-[#EAD477] font-bold">
                        FOUR.LOL / SRS+ NOTE &amp; PRO TIP
                      </div>
                      <p className="text-[11px] font-mono text-zinc-300">{pattern.kickTableNote}</p>
                      <p className="text-xs text-zinc-400 pt-1">{pattern.proTip}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {IMPROVEMENT_TIPS.map((tip) => (
                <div
                  key={tip.id}
                  className="p-5 bg-zinc-950 border border-zinc-800 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-[#52BD93] uppercase">{tip.category}</span>
                      <span className="text-[#EAD477]">{tip.rankTarget}</span>
                    </div>
                    <h3 className="font-display text-base font-black text-white mt-1">
                      {tip.title}
                    </h3>
                    <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                      {tip.metricTarget}
                    </div>
                    <p className="text-xs text-zinc-300 mt-2 leading-relaxed">{tip.summary}</p>
                  </div>
                  <ol className="space-y-1.5 pt-2 border-t border-zinc-800">
                    {tip.drillSteps.map((stepText, idx) => (
                      <li key={idx} className="text-xs text-zinc-300 flex items-start gap-2">
                        <span className="font-mono text-[#52BD93] font-bold">{idx + 1}.</span>
                        <span>{stepText}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
