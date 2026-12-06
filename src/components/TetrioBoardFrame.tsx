import React, { useRef } from 'react';
import { LiveStats, PieceType } from '../game/types';
import { BoardVisualState, TetrisBoardCanvas } from './TetrisBoardCanvas';
import { MiniPiecePreview } from './MiniPiecePreview';
import { B2BChargeBadge } from './B2BChargeBadge';

export interface SideCalloutData {
  id: number;
  title: string;
  b2bText?: string;
  comboText?: string;
  subtext?: string;
  tone: 'gold' | 'violet' | 'sky' | 'emerald' | 'rose';
}

interface TetrioBoardFrameProps {
  visualRef: React.MutableRefObject<BoardVisualState>;
  cellSize?: number;
  paused?: boolean;
  hold: PieceType | null;
  canHold: boolean;
  queue: PieceType[];
  stats: LiveStats;
  sideCallout: SideCalloutData | null;
  primaryCounterLabel: string; // e.g., '40L', 'BLITZ', 'ZEN', 'BOT', 'SPINS'
  primaryCounterValue: string; // Big center number beneath the board (e.g. '43', '01:56')
  bottomTopStat: string; // Small mono score/time above big center number (e.g. '3,489,078')
  progressPips?: number; // 0..5 diamond/square progress pips beneath board (Image 1!)
  vsLabel?: string; // Bottom-right label (e.g. 'VS SCORE', 'PPS', 'APM')
  vsValue?: string; // Bottom-right bold value
  vsSub?: string; // Optional secondary right readout
  testId?: string;
  boardTag?: string; // Optional subtle tag above board (e.g. 'YOU' or 'VINCEHD BOT')
  footerExtra?: React.ReactNode;
  countdownLabel?: '3' | '2' | '1' | 'GO!' | null;
  countdownKey?: number;
  levelUpBanner?: { id: number; level: number } | null;
  boardAppearKey?: number;
}

/**
 * Authentic TETR.IO Playfield Assembly modeled directly after Image 1:
 * - Solid white top bars for HOLD (chamfered bottom-left) and NEXT (chamfered bottom-right)
 *   attached flush to the left and right edges of the 10x20 white-bordered playfield.
 * - Bottom-left right-aligned INPUTS & FINESSE telemetry.
 * - Bottom-right left-aligned VS SCORE / APM telemetry.
 * - Bottom-center score, large line/level counter, and 5 diamond/square progress pips.
 */
export function TetrioBoardFrame({
  visualRef,
  cellSize = 28,
  paused = false,
  hold,
  canHold,
  queue,
  stats,
  sideCallout,
  primaryCounterLabel,
  primaryCounterValue,
  bottomTopStat,
  progressPips = 2,
  vsLabel = 'VS SCORE',
  vsValue,
  vsSub,
  testId = 'tetris-board-canvas',
  boardTag,
  footerExtra,
  countdownLabel = null,
  countdownKey = 0,
  levelUpBanner = null,
  boardAppearKey = 0,
}: TetrioBoardFrameProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const miniSize = Math.max(11, Math.round(cellSize * 0.54));
  const sideWidth = Math.max(88, Math.round(cellSize * 3.85));
  const peekPx = 2 * cellSize + 10; // Aligns HOLD & NEXT headers flush with skyline

  return (
    <div
      key={boardAppearKey > 0 ? `appear-${boardAppearKey}` : undefined}
      className={boardAppearKey > 0 ? 'animate-board-appear inline-flex' : 'inline-flex'}
    >
      <div
        ref={frameRef}
        className="inline-flex flex-col items-center select-none will-change-transform"
      >
        {boardTag && (
          <div className="mb-1 text-[11px] font-mono font-bold uppercase tracking-[0.22em] text-zinc-400">
            {boardTag}
          </div>
        )}

      <div className="flex items-stretch justify-center">
        {/* LEFT WING: Attached Chamfered HOLD Box + Callouts + Bottom-Left INPUTS / FINESSE (Image 1) */}
        <div
          className="flex flex-col justify-between items-end pr-0"
          style={{ width: sideWidth + 24, paddingTop: peekPx, paddingBottom: 10 }}
        >
          {/* HOLD Box — crisp white header bar + chamfered bottom-left corner */}
          <div className="w-full flex flex-col items-end">
            <div
              className="relative bg-black"
              style={{ width: sideWidth }}
            >
              {/* Solid white header bar with bold black HOLD text */}
              <div className="bg-white text-black px-2 py-0.5 text-[11px] font-display font-black tracking-wider uppercase leading-tight flex items-center justify-between">
                <span>HOLD</span>
                {!canHold && <span className="text-[9px] font-mono opacity-60">LOCK</span>}
              </div>
              {/* Chamfered bottom-left SVG border + centered beveled piece */}
              <div
                className="relative flex items-center justify-center bg-black"
                style={{
                  height: Math.round(cellSize * 2.55),
                  clipPath: 'polygon(0 0, 100% 0, 100% 100%, 14px 100%, 0 calc(100% - 14px))',
                }}
              >
                <MiniPiecePreview type={hold} cellSize={miniSize} dimmed={!canHold} />
                <svg
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polyline
                    points="1,0 1,81 15,99 100,99"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              </div>
            </div>

            {/* Animated Left-Side TETR.IO Callout Stage */}
            <div
              className="mt-4 w-full min-h-[78px] pr-2.5 flex flex-col items-end justify-center text-right"
              data-testid="callout-stage"
            >
              {sideCallout ? (
                <div key={sideCallout.id} className="animate-callout-pop space-y-0.5">
                  <div
                    className={`font-display font-black uppercase tracking-tight leading-none ${
                      cellSize >= 26 ? 'text-lg' : 'text-sm'
                    } ${
                      sideCallout.tone === 'gold'
                        ? 'text-[#EAD477]'
                        : sideCallout.tone === 'violet'
                          ? 'text-[#D581D3]'
                          : sideCallout.tone === 'emerald'
                            ? 'text-[#8CE5C2]'
                            : sideCallout.tone === 'rose'
                              ? 'text-[#E67A7C]'
                              : 'text-white'
                    }`}
                  >
                    {sideCallout.title}
                  </div>
                  {sideCallout.b2bText && (
                    <div
                      className={`text-[11px] font-mono font-bold uppercase ${
                        sideCallout.b2bText === 'B2B BROKEN' ? 'text-[#E67A7C]' : 'text-[#EAD477]'
                      }`}
                    >
                      {sideCallout.b2bText}
                    </div>
                  )}
                  {sideCallout.comboText && (
                    <div className="text-[11px] font-mono font-bold text-[#8CE5C2]">
                      {sideCallout.comboText}
                    </div>
                  )}
                  {sideCallout.subtext && (
                    <div className="text-[10px] font-mono text-zinc-400">{sideCallout.subtext}</div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Escalating TETR.IO B2B Charge Badge flush against the playfield left border */}
            {stats.b2b >= 2 && (
              <div className="mt-2 w-full">
                <B2BChargeBadge b2bCount={stats.b2b - 1} compact={cellSize < 26} />
              </div>
            )}
          </div>

          {/* Bottom-Left Flush Telemetry (Exact Image 1 style: INPUTS + KPP, FINESSE + % + Faults) */}
          <div className="pr-2.5 text-right space-y-2 tabular-nums">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 leading-none">
                INPUTS
              </div>
              <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                <span className="text-lg font-display font-extrabold text-white leading-none">
                  {stats.keysPressed}
                </span>
                <span className="text-[11px] font-mono text-zinc-300 leading-none">
                  {stats.kpp.toFixed(2)}/P
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 leading-none">
                FINESSE
              </div>
              <div className="flex items-baseline justify-end gap-1 mt-0.5">
                <span className="text-base font-display font-extrabold text-white leading-none" data-testid="hud-finesse">
                  {stats.finessePercent.toFixed(0)}%
                </span>
                <span className="text-[10px] font-mono text-zinc-400 leading-none">
                  {stats.finesseFaults}F
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 leading-none">
                PPS
              </div>
              <div
                className="text-base font-display font-extrabold text-[#52BD93] leading-none mt-0.5"
                data-testid="hud-pps"
              >
                {stats.pps.toFixed(2)}
              </div>
            </div>
          </div>
        </div>

        {/* CENTER: 10x20 High-DPI TETR.IO Playfield Canvas (pulled flush via negative horizontal pad) */}
        <div className="relative -mx-[10px] z-10">
          <TetrisBoardCanvas
            visualRef={visualRef}
            frameRef={frameRef}
            cellSize={cellSize}
            paused={paused}
            testId={testId}
          />

          {/* Centered STATE_COUNTDOWN 3-2-1-GO! Zoom-Out Overlay */}
          {countdownLabel && (
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
              style={{ paddingTop: peekPx }}
              data-testid="countdown-overlay"
            >
              <div
                key={`${countdownKey}-${countdownLabel}`}
                className={`animate-countdown-zoom font-display font-black tracking-tight select-none ${
                  countdownLabel === 'GO!'
                    ? 'text-6xl text-[#52BD93] drop-shadow-[0_0_24px_rgba(82,189,147,0.85)]'
                    : 'text-7xl text-white drop-shadow-[0_0_22px_rgba(255,255,255,0.65)]'
                }`}
              >
                {countdownLabel}
              </div>
            </div>
          )}

          {/* Crisp Blitz LEVEL UP Banner */}
          {levelUpBanner && (
            <div
              key={levelUpBanner.id}
              className="pointer-events-none absolute left-0 right-0 flex flex-col items-center z-20 animate-levelup-pop"
              style={{ top: peekPx + cellSize * 3.2 }}
              data-testid="levelup-banner"
            >
              <div className="px-4 py-1 bg-black/90 border border-[#EAD477] text-center">
                <div className="font-display font-black text-lg tracking-[0.2em] text-[#EAD477] leading-none">
                  LEVEL UP
                </div>
                <div className="font-mono text-[10px] font-bold tracking-[0.24em] text-white mt-0.5">
                  LEVEL {levelUpBanner.level}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT WING: Attached Chamfered NEXT 5 Box + Bottom-Right VS SCORE / APM (Image 1) */}
        <div
          className="flex flex-col justify-between items-start pl-0"
          style={{ width: sideWidth + 24, paddingTop: peekPx, paddingBottom: 10 }}
        >
          {/* NEXT Box — crisp white header bar + 5 pieces + chamfered bottom-right corner */}
          <div className="relative bg-black" style={{ width: sideWidth }}>
            <div className="bg-white text-black px-2 py-0.5 text-[11px] font-display font-black tracking-wider uppercase leading-tight flex items-center justify-between">
              <span>NEXT</span>
              <span className="text-[9px] font-mono opacity-60">7-BAG</span>
            </div>
            <div
              className="relative flex flex-col items-center justify-evenly py-2 bg-black gap-1.5"
              style={{
                minHeight: Math.round(cellSize * 11.4),
                clipPath:
                  'polygon(0 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%)',
              }}
            >
              {queue.slice(0, 5).map((piece, idx) => (
                <div
                  key={`${piece}-${idx}`}
                  className={`flex items-center justify-center ${idx === 0 ? 'opacity-100' : 'opacity-90'}`}
                >
                  <MiniPiecePreview
                    type={piece}
                    cellSize={idx === 0 ? miniSize : Math.max(10, miniSize - 1)}
                  />
                </div>
              ))}
              <svg
                className="pointer-events-none absolute inset-0 w-full h-full"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <polyline
                  points="99,0 99,95 85,99.6 0,99.6"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>
          </div>

          {/* Bottom-Right Flush Telemetry (Image 1: VS SCORE / APM / PIECES) */}
          <div className="pl-2.5 text-left space-y-2 tabular-nums">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 leading-none">
                {vsLabel}
              </div>
              <div className="text-xl font-display font-black text-white leading-tight mt-0.5">
                {vsValue ?? stats.apm.toFixed(0)}
              </div>
              {vsSub && (
                <div className="text-[10px] font-mono text-zinc-400 leading-none mt-0.5">
                  {vsSub}
                </div>
              )}
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 leading-none">
                PIECES
              </div>
              <div
                className="text-sm font-mono font-bold text-zinc-200 leading-none mt-0.5"
                data-testid="hud-pieces"
              >
                {stats.pieces}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CENTERED BOTTOM FOOTER DIRECTLY UNDERNEATH MATRIX (Exact Image 1 Detail!) */}
      <div className="-mt-1 flex flex-col items-center text-center tabular-nums">
        <div className="text-[11px] font-mono text-zinc-300 tracking-wider leading-tight">
          {bottomTopStat}
        </div>
        <div className="flex items-baseline gap-1.5 leading-none mt-0.5">
          <span className="text-2xl font-display font-black text-white tracking-tight">
            {primaryCounterValue}
          </span>
          <span className="text-[10px] font-mono uppercase text-zinc-400">
            {primaryCounterLabel}
          </span>
        </div>
        {/* 5 TETR.IO diamond/square progress pips (matching Image 1's ◇ ◆ □ □ □) */}
        <div className="mt-1 flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((pip) => {
            const active = pip < progressPips;
            const isDiamond = pip < 2;
            return (
              <span
                key={pip}
                className={`inline-block w-2 h-2 border ${
                  isDiamond ? 'rotate-45' : ''
                } ${
                  active
                    ? 'bg-white border-white'
                    : 'bg-transparent border-zinc-500'
                }`}
              />
            );
          })}
        </div>
        {footerExtra && <div className="mt-2">{footerExtra}</div>}
      </div>
      </div>
    </div>
  );
}
