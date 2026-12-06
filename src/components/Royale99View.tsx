import React from 'react';
import { Award, Crosshair, Crown, ShieldAlert, Skull, Target, Zap } from 'lucide-react';
import {
  LiveStats,
  PieceType,
  RoyaleDifficulty,
  RoyaleTargetMode,
} from '../game/types';
import {
  getAttackerBonus,
  getPlayerBadgeMultiplier,
  ROYALE_DIFFICULTIES,
  Royale99State,
  RoyaleBot,
} from '../game/royale99';
import { evaluateRunRank, RANK_META } from '../game/ranking';
import { BoardVisualState } from './TetrisBoardCanvas';
import { SideCalloutData, TetrioBoardFrame } from './TetrioBoardFrame';

interface Royale99ViewProps {
  royale: Royale99State;
  playerVisualRef: React.MutableRefObject<BoardVisualState>;
  playerHold: PieceType | null;
  playerCanHold: boolean;
  playerQueue: PieceType[];
  playerStats: LiveStats;
  playerCallout: SideCalloutData | null;
  playerIncomingGarbage: number;
  onChangeDifficulty: (diff: RoyaleDifficulty) => void;
  onChangeTargetMode: (mode: RoyaleTargetMode) => void;
  onRestart: () => void;
  paused: boolean;
  countdownLabel?: '3' | '2' | '1' | 'GO!' | null;
  countdownKey?: number;
  boardAppearKey?: number;
}

const TARGET_MODES: Array<{ id: RoyaleTargetMode; keyNum: string; label: string }> = [
  { id: 'random', keyNum: '1', label: 'RANDOM' },
  { id: 'kos', keyNum: '2', label: 'K.O.s' },
  { id: 'badges', keyNum: '3', label: 'BADGES' },
  { id: 'attackers', keyNum: '4', label: 'ATTACKERS' },
];

function MiniCpuBoard({
  bot,
  isTarget,
}: {
  bot: RoyaleBot;
  isTarget: boolean;
}) {
  const isDanger = bot.alive && bot.height >= 14;
  const borderColor = !bot.alive
    ? 'rgba(39, 39, 42, 0.55)'
    : isTarget
      ? '#F5C438'
      : bot.flashKind === 'hit'
        ? '#52BD93'
        : bot.targetingPlayer
          ? '#FF4F6B'
          : isDanger
            ? '#EF4444'
            : 'rgba(82, 82, 91, 0.7)';

  return (
    <div
      title={`${bot.name}${bot.alive ? ` · H:${Math.round(bot.height)} · ${bot.badges}B` : ' · K.O.'}`}
      className="relative bg-[#07090f] overflow-hidden"
      style={{
        height: 46,
        border: `1.5px solid ${borderColor}`,
        boxShadow: isTarget
          ? '0 0 8px rgba(245, 196, 56, 0.65)'
          : bot.targetingPlayer && bot.alive
            ? '0 0 6px rgba(255, 79, 107, 0.45)'
            : undefined,
      }}
    >
      {bot.alive ? (
        <>
          {/* 10-column live mini stack silhouette */}
          <div className="absolute inset-0 flex items-end gap-[1px] px-[1px] pt-2 pb-[1px]">
            {bot.cols.map((h, idx) => (
              <div
                key={idx}
                className="flex-1"
                style={{
                  height: `${Math.min(100, (h / 20) * 100)}%`,
                  backgroundColor:
                    bot.flashKind === 'hit'
                      ? '#52BD93'
                      : bot.flashKind === 'attack'
                        ? '#FF5D7E'
                        : isDanger
                          ? '#D64550'
                          : '#4C5A72',
                }}
              />
            ))}
          </div>

          {/* Top-left targeting / badge indicator */}
          <div className="absolute top-[1px] left-[2px] right-[2px] flex items-center justify-between text-[7px] font-mono leading-none pointer-events-none">
            <span className={bot.targetingPlayer ? 'text-[#FF5D7E] font-bold' : 'text-zinc-500'}>
              {bot.targetingPlayer ? 'ATK' : ''}
            </span>
            {bot.badges > 0 && (
              <span className="text-[#F5C438] font-bold">
                {'★'.repeat(Math.min(4, bot.badges))}
              </span>
            )}
          </div>

          {/* Active target crosshair reticle */}
          {isTarget && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-3.5 h-3.5 border border-[#F5C438] rotate-45 opacity-90" />
            </div>
          )}
        </>
      ) : (
        <div className="absolute inset-0 bg-black/80 flex items-center justify-center">
          <span className="text-[8px] font-mono font-bold text-zinc-700">KO</span>
        </div>
      )}
    </div>
  );
}

export function Royale99View({
  royale,
  playerVisualRef,
  playerHold,
  playerCanHold,
  playerQueue,
  playerStats,
  playerCallout,
  playerIncomingGarbage,
  onChangeDifficulty,
  onChangeTargetMode,
  onRestart,
  paused,
  countdownLabel = null,
  countdownKey = 0,
  boardAppearKey = 0,
}: Royale99ViewProps) {
  const diffCfg = ROYALE_DIFFICULTIES[royale.difficulty];
  const badgeMult = getPlayerBadgeMultiplier(royale.playerBadges);
  const attackerBonus =
    royale.targetMode === 'attackers' ? getAttackerBonus(royale.attackersCount) : 0;

  const leftBots = royale.bots.slice(0, 49);
  const rightBots = royale.bots.slice(49, 98);
  const targetSet = new Set(royale.currentTargetIds);

  const finalRankEval =
    royale.playerPlacement !== null
      ? evaluateRunRank({
          mode: 'royale99',
          completed: royale.playerPlacement === 1,
          durationMs: playerStats.elapsedMs,
          score: playerStats.score,
          lines: playerStats.lines,
          pps: playerStats.pps,
          finessePercent: playerStats.finessePercent,
          apm: playerStats.apm,
          allClears: playerStats.allClears,
          placement: royale.playerPlacement,
          kos: royale.playerKos,
          difficulty: royale.difficulty,
        })
      : null;

  return (
    <div className="flex-1 flex flex-col justify-between px-3 sm:px-5 py-2 gap-2 overflow-y-auto lg:overflow-hidden">
      {/* Top Mode 99 Status, Difficulty & Targeting Bar */}
      <div className="w-full max-w-[1440px] mx-auto bg-black border border-zinc-800 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Alive / Stage / K.O.s / Badges */}
        <div className="flex items-center gap-3 flex-wrap text-xs font-mono tabular-nums">
          <div className="inline-flex items-center gap-1.5 font-display font-black text-white uppercase tracking-wider">
            <Crown className="w-4 h-4 text-[#FF4F87]" />
            <span>MODO 99</span>
          </div>
          <div className="h-4 w-px bg-zinc-800" />
          <div className="flex items-center gap-1">
            <span className="text-zinc-500">VIVOS</span>
            <span
              data-testid="royale-alive-count"
              className={`font-display font-black text-sm ${
                royale.stage === 'top10'
                  ? 'text-[#FF5D7E]'
                  : royale.stage === 'top50'
                    ? 'text-[#F5C438]'
                    : 'text-[#52BD93]'
              }`}
            >
              {royale.aliveCount}/99
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Skull className="w-3.5 h-3.5 text-[#EAD477]" />
            <span className="text-zinc-400">K.O.s</span>
            <span className="font-bold text-white">{royale.playerKos}</span>
          </div>
          <div className="flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-[#F5C438]" />
            <span className="text-zinc-400">BADGES</span>
            <span className="font-bold text-[#F5C438]">
              {royale.playerBadges} (+{Math.round((badgeMult - 1) * 100)}%)
            </span>
          </div>
          <div className="flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-[#FF5D7E]" />
            <span className="text-zinc-400">MIRANDO EM VOCÊ</span>
            <span className="font-bold text-[#FF5D7E]">
              {royale.attackersCount}
              {attackerBonus > 0 ? ` (+${attackerBonus} ATK)` : ''}
            </span>
          </div>
        </div>

        {/* Center/Right: Targeting Mode Selector (Keys 1-4) + Adjustable Difficulty */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1">
            <Target className="w-3.5 h-3.5 text-[#F5C438] mr-0.5" />
            {TARGET_MODES.map((tm) => {
              const active = royale.targetMode === tm.id;
              return (
                <button
                  key={tm.id}
                  type="button"
                  data-testid={`royale-target-${tm.id}`}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangeTargetMode(tm.id);
                  }}
                  className={`px-2 py-1 text-[10px] font-mono font-bold uppercase border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#F5C438] text-black border-[#F5C438]'
                      : 'bg-black text-zinc-400 border-zinc-800 hover:border-white hover:text-white'
                  }`}
                >
                  [{tm.keyNum}] {tm.label}
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-zinc-800 hidden sm:block" />

          <div className="flex items-center gap-1">
            <span className="text-[10px] font-mono text-zinc-500 uppercase mr-0.5">CPU:</span>
            {(['easy', 'normal', 'hard', 'pro', 'extreme'] as RoyaleDifficulty[]).map((d) => {
              const c = ROYALE_DIFFICULTIES[d];
              const active = royale.difficulty === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangeDifficulty(d);
                  }}
                  className={`px-2 py-1 text-[10px] font-mono font-bold uppercase border cursor-pointer transition-colors ${
                    active
                      ? 'text-black border-white'
                      : 'bg-black text-zinc-400 border-zinc-800 hover:border-white'
                  }`}
                  style={active ? { backgroundColor: c.accent } : undefined}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main 3-Column 99 Battle Royale Arena: 49 Left CPUs | Center Player Board | 49 Right CPUs */}
      <div className="w-full max-w-[1440px] mx-auto flex-1 grid grid-cols-1 xl:grid-cols-12 gap-3 items-center min-h-0">
        {/* LEFT 49 CPU MINI-BOARDS (7x7 Grid) */}
        <section
          aria-label="49 CPU opponents left bracket"
          className="hidden xl:flex xl:col-span-4 flex-col gap-1.5"
        >
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-zinc-500 px-0.5">
            <span>ARENA ESQUERDA (CPUs 01–49)</span>
            <span style={{ color: diffCfg.accent }}>DIFICULDADE: {diffCfg.label}</span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {leftBots.map((bot) => (
              <MiniCpuBoard key={bot.id} bot={bot} isTarget={targetSet.has(bot.id)} />
            ))}
          </div>
        </section>

        {/* CENTER: PLAYER PLAYFIELD + LIVE BATTLE FEED */}
        <section className="xl:col-span-4 flex flex-col items-center justify-center relative">
          <TetrioBoardFrame
            visualRef={playerVisualRef}
            cellSize={24}
            paused={paused}
            hold={playerHold}
            canHold={playerCanHold}
            queue={playerQueue}
            stats={playerStats}
            sideCallout={playerCallout}
            boardTag={`#${royale.aliveCount} RESTANTES · INCOMING ${playerIncomingGarbage}G`}
            bottomTopStat={`K.O.s ${royale.playerKos} · BADGES ×${badgeMult.toFixed(2)}`}
            primaryCounterValue={`#${royale.aliveCount}`}
            primaryCounterLabel={royale.stage.toUpperCase()}
            progressPips={Math.min(5, royale.playerBadges + (royale.stage === 'top10' ? 1 : 0))}
            vsLabel="APM"
            vsValue={playerStats.apm.toFixed(1)}
            vsSub={`${royale.attackersCount} ATKRS`}
            testId="tetris-board-canvas"
            countdownLabel={countdownLabel}
            countdownKey={countdownKey}
            boardAppearKey={boardAppearKey}
          />

          {/* Compact Live Combat Feed beneath board */}
          <div className="mt-1.5 w-full max-w-[360px] bg-black/90 border border-zinc-800 px-2.5 py-1.5">
            <div className="flex items-center justify-between text-[9px] font-mono uppercase text-zinc-500 mb-0.5">
              <span className="inline-flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-[#F5C438]" />
                ALVO: {royale.targetMode.toUpperCase()} ({royale.currentTargetIds.length})
              </span>
              <span className="inline-flex items-center gap-1 text-[#52BD93]">
                <Zap className="w-3 h-3" />
                TECLAS 1–4 TROCAM ALVO
              </span>
            </div>
            <div className="text-[10px] font-mono text-zinc-200 truncate">
              {royale.feed[0]?.text ?? 'Aguardando ataques...'}
            </div>
          </div>

          {/* Match Finished Overlay for Mode 99 (#1 Maximus or Eliminated) */}
          {royale.playerPlacement !== null && finalRankEval && (
            <div
              data-testid="royale-result-modal"
              className="fixed inset-0 z-40 bg-black/85 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label="Modo 99 Resultado Final"
            >
              <div className="w-full max-w-md bg-[#0a0c14] border-2 border-white p-6 space-y-5 text-center">
                <div className="space-y-1">
                  <div
                    className={`text-xs font-mono font-bold uppercase tracking-[0.24em] ${
                      royale.playerPlacement === 1 ? 'text-[#F5C438]' : 'text-[#FF5D7E]'
                    }`}
                  >
                    {royale.playerPlacement === 1
                      ? 'TETRIS MAXIMUS · VITÓRIA #1!'
                      : 'ELIMINADO NO MODO 99'}
                  </div>
                  <div className="font-display text-5xl font-black text-white tabular-nums">
                    #{royale.playerPlacement}
                    <span className="text-lg text-zinc-500 font-mono"> / 99</span>
                  </div>
                </div>

                {/* Match Rank Badge (C- to SS) */}
                <div className="flex items-center justify-center gap-4 py-2 border-y border-zinc-800">
                  <div
                    className="w-14 h-14 flex items-center justify-center font-display text-2xl font-black border-2"
                    style={{
                      color: RANK_META[finalRankEval.rank].color,
                      backgroundColor: RANK_META[finalRankEval.rank].bg,
                      borderColor: RANK_META[finalRankEval.rank].border,
                      boxShadow: `0 0 18px ${RANK_META[finalRankEval.rank].glow}`,
                    }}
                  >
                    {finalRankEval.rank}
                  </div>
                  <div className="text-left font-mono">
                    <div className="text-xs text-zinc-400">RANK DA PARTIDA</div>
                    <div
                      className="text-sm font-display font-black uppercase"
                      style={{ color: RANK_META[finalRankEval.rank].color }}
                    >
                      {RANK_META[finalRankEval.rank].title}
                    </div>
                    <div className="text-xs text-zinc-300 tabular-nums">
                      {finalRankEval.tr.toLocaleString()} TR · CPU {diffCfg.label}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
                  <div className="p-2.5 bg-black border border-zinc-800">
                    <div className="text-[10px] text-zinc-500">K.O.s</div>
                    <div className="text-lg font-bold text-[#F5C438]">{royale.playerKos}</div>
                  </div>
                  <div className="p-2.5 bg-black border border-zinc-800">
                    <div className="text-[10px] text-zinc-500">APM</div>
                    <div className="text-lg font-bold text-[#FF5D7E]">
                      {playerStats.apm.toFixed(1)}
                    </div>
                  </div>
                  <div className="p-2.5 bg-black border border-zinc-800">
                    <div className="text-[10px] text-zinc-500">PPS</div>
                    <div className="text-lg font-bold text-[#52BD93]">
                      {playerStats.pps.toFixed(2)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onRestart}
                  className="w-full py-3 bg-white text-black hover:bg-[#52BD93] font-display font-black uppercase text-xs tracking-[0.18em] cursor-pointer transition-colors"
                >
                  JOGAR NOVAMENTE [R]
                </button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT 49 CPU MINI-BOARDS (7x7 Grid) */}
        <section
          aria-label="49 CPU opponents right bracket"
          className="hidden xl:flex xl:col-span-4 flex-col gap-1.5"
        >
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-zinc-500 px-0.5">
            <span>ARENA DIREITA (CPUs 50–98)</span>
            <span className="text-[#F5C438]">AMARELO = SEU ALVO · VERMELHO = ATACANDO VOCÊ</span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {rightBots.map((bot) => (
              <MiniCpuBoard key={bot.id} bot={bot} isTarget={targetSet.has(bot.id)} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
