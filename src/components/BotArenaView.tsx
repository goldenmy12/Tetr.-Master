import React from 'react';
import {
  BOT_PRESETS,
  BotConfig,
  BotPlaystyle,
  BotPresetId,
  LiveStats,
  PieceType,
} from '../game/types';
import { BoardVisualState } from './TetrisBoardCanvas';
import { SideCalloutData, TetrioBoardFrame } from './TetrioBoardFrame';
import { IconBot } from './TetrioIcons';

export interface BotThoughtEntry {
  id: number;
  piece: PieceType;
  reason: string;
  attack: number;
}

interface BotArenaViewProps {
  playerVisualRef: React.MutableRefObject<BoardVisualState>;
  playerHold: PieceType | null;
  playerCanHold: boolean;
  playerQueue: PieceType[];
  playerStats: LiveStats;
  playerCallout: SideCalloutData | null;
  playerIncomingGarbage: number;

  botVisualRef: React.MutableRefObject<BoardVisualState>;
  botHold: PieceType | null;
  botCanHold: boolean;
  botQueue: PieceType[];
  botStats: LiveStats;
  botCallout: SideCalloutData | null;
  botIncomingGarbage: number;
  botThoughts: BotThoughtEntry[];

  botConfig: BotConfig;
  onChangeBotConfig: (next: BotConfig) => void;
  onRestartMatch: () => void;
  onStepBotOnce: () => void;
  botPaused: boolean;
  onToggleBotPause: () => void;
  matchWinner: 'player' | 'bot' | null;
  paused: boolean;
  countdownLabel?: '3' | '2' | '1' | 'GO!' | null;
  countdownKey?: number;
  boardAppearKey?: number;
}

const STYLE_LABELS: Record<BotPlaystyle, string> = {
  vincehd: 'VinceHD (T-Spin Spike)',
  balanced: 'Balanced (T-Spin + Quad)',
  quad_63: '6-3 Quad Sprinter',
  downstack: 'Cheese Downstacker',
};

function formatShortTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function BotArenaView({
  playerVisualRef,
  playerHold,
  playerCanHold,
  playerQueue,
  playerStats,
  playerCallout,
  playerIncomingGarbage,
  botVisualRef,
  botHold,
  botCanHold,
  botQueue,
  botStats,
  botCallout,
  botIncomingGarbage,
  botThoughts,
  botConfig,
  onChangeBotConfig,
  onRestartMatch,
  onStepBotOnce,
  botPaused,
  onToggleBotPause,
  matchWinner,
  paused,
  countdownLabel = null,
  countdownKey = 0,
  boardAppearKey = 0,
}: BotArenaViewProps) {
  const applyPreset = (id: BotPresetId) => {
    onChangeBotConfig({ ...BOT_PRESETS[id] });
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-between px-3 sm:px-6 py-2.5 gap-3 overflow-y-auto">
      {/* Compact VinceHD Bot Customizer Strip */}
      <div className="w-full max-w-[1380px] bg-black border border-zinc-800 px-3.5 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex items-center gap-1.5 text-xs font-display font-black uppercase tracking-wider text-white">
            <IconBot className="w-4 h-4 text-[#52BD93]" />
            <span>VINCEHD BOT</span>
          </div>
          <div className="h-4 w-px bg-zinc-800" />
          {/* Presets */}
          <div className="flex items-center gap-1 flex-wrap">
            {(['b_rank', 's_plus', 'u_rank', 'vincehd', 'god_demo'] as BotPresetId[]).map((id) => {
              const p = BOT_PRESETS[id];
              const active = botConfig.preset === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    applyPreset(id);
                  }}
                  className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-black border-white font-bold'
                      : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500 hover:text-white'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Speed, Playstyle, Garbage & Watch-to-Learn Controls */}
        <div className="flex items-center gap-3 flex-wrap text-[11px] font-mono">
          <label className="inline-flex items-center gap-2 text-zinc-300">
            <span className="text-zinc-500">SPEED</span>
            <input
              type="range"
              min={0.5}
              max={6.0}
              step={0.1}
              value={botConfig.pps}
              onChange={(e) =>
                onChangeBotConfig({ ...botConfig, pps: Number(e.target.value) })
              }
              className="w-20 accent-[#52BD93] cursor-pointer"
            />
            <span className="text-[#52BD93] font-bold w-12 tabular-nums">
              {botConfig.pps.toFixed(1)} PPS
            </span>
          </label>

          <select
            aria-label="Bot Playstyle"
            value={botConfig.playstyle}
            onChange={(e) =>
              onChangeBotConfig({
                ...botConfig,
                playstyle: e.target.value as BotPlaystyle,
              })
            }
            className="bg-black border border-zinc-700 text-zinc-200 px-2 py-1 text-[11px] font-mono cursor-pointer"
          >
            {(Object.keys(STYLE_LABELS) as BotPlaystyle[]).map((st) => (
              <option key={st} value={st}>
                {STYLE_LABELS[st]}
              </option>
            ))}
          </select>

          <select
            aria-label="Garbage Multiplier"
            value={botConfig.garbageMultiplier}
            onChange={(e) =>
              onChangeBotConfig({
                ...botConfig,
                garbageMultiplier: Number(e.target.value),
              })
            }
            className="bg-black border border-zinc-700 text-zinc-200 px-2 py-1 text-[11px] font-mono cursor-pointer"
          >
            <option value={0}>Garbage: OFF</option>
            <option value={0.5}>Garbage: 0.5×</option>
            <option value={1}>Garbage: 1.0×</option>
            <option value={1.5}>Garbage: 1.5×</option>
          </select>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onChangeBotConfig({
                ...botConfig,
                spectateMode: !botConfig.spectateMode,
              });
            }}
            className={`px-2.5 py-1 text-[10px] font-mono uppercase font-bold border cursor-pointer transition-colors ${
              botConfig.spectateMode
                ? 'bg-[#52BD93] text-black border-[#52BD93]'
                : 'bg-black text-zinc-300 border-zinc-700 hover:border-white'
            }`}
          >
            {botConfig.spectateMode ? 'MODE: WATCH & LEARN' : 'MODE: PLAY VS BOT'}
          </button>

          {botConfig.spectateMode && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleBotPause();
                }}
                className="px-2.5 py-1 text-[10px] font-mono uppercase border border-zinc-700 text-white hover:border-white cursor-pointer"
              >
                {botPaused ? 'Resume Bot' : 'Pause Bot'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onStepBotOnce();
                }}
                className="px-2.5 py-1 text-[10px] font-mono uppercase border border-[#EAD477] text-[#EAD477] hover:bg-[#EAD477]/10 cursor-pointer"
              >
                Step 1 Move →
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Versus / Spectate Stage */}
      <div className="w-full max-w-[1380px] flex-1 flex flex-col lg:flex-row items-center justify-center gap-6 lg:gap-10">
        {/* LEFT BOARD: PLAYER (Hidden in Watch & Learn Spectate Mode so Bot gets full study focus!) */}
        {!botConfig.spectateMode && (
          <TetrioBoardFrame
            visualRef={playerVisualRef}
            cellSize={24}
            paused={paused}
            hold={playerHold}
            canHold={playerCanHold}
            queue={playerQueue}
            stats={playerStats}
            sideCallout={playerCallout}
            boardTag={`YOU · INCOMING ${playerIncomingGarbage}G`}
            bottomTopStat={playerStats.score.toLocaleString()}
            primaryCounterValue={String(playerStats.attackSent)}
            primaryCounterLabel="ATK"
            progressPips={Math.min(5, Math.max(0, playerStats.b2b))}
            vsLabel="APM"
            vsValue={playerStats.apm.toFixed(1)}
            vsSub={`${formatShortTime(playerStats.elapsedMs)}`}
            testId="tetris-board-canvas"
            countdownLabel={countdownLabel}
            countdownKey={countdownKey}
            boardAppearKey={boardAppearKey}
          />
        )}

        {/* CENTER VERSUS DIVIDER OR STUDY FEED */}
        <div
          className={`flex flex-col items-center justify-center gap-3 ${
            botConfig.spectateMode ? 'w-full max-w-sm order-2' : 'w-full lg:w-56'
          }`}
        >
          {matchWinner ? (
            <div className="w-full p-4 bg-black border-2 border-white text-center space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
                MATCH FINISHED
              </div>
              <div
                className={`text-2xl font-display font-black uppercase ${
                  matchWinner === 'player' ? 'text-[#52BD93]' : 'text-[#C24346]'
                }`}
              >
                {matchWinner === 'player' ? 'VICTORY!' : 'BOT WINS'}
              </div>
              <p className="text-xs text-zinc-400 font-mono">
                You {playerStats.apm.toFixed(1)} APM vs Bot {botStats.apm.toFixed(1)} APM
              </p>
              <button
                type="button"
                onClick={onRestartMatch}
                className="w-full py-2 bg-white text-black font-display font-black uppercase text-xs tracking-wider cursor-pointer hover:bg-zinc-200"
              >
                Rematch [R]
              </button>
            </div>
          ) : (
            <div className="w-full bg-black border border-zinc-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                <span className="truncate">DECISION LOG</span>
                <span className="text-[#52BD93] whitespace-nowrap shrink-0">
                  {botConfig.lookahead}-PLY
                  {botConfig.lookahead >= 2 ? ` · K${botConfig.beamWidth ?? 10}` : ''}
                  {botConfig.allowTSpins === false ? ' · NO-TSPIN' : ' · BFS'}
                </span>
              </div>
              <div className="space-y-1.5 min-h-[112px]">
                {botThoughts.length === 0 ? (
                  <div className="text-[11px] font-mono text-zinc-600 py-4 text-center">
                    Analyzing 7-bag &amp; T-Spin setups...
                  </div>
                ) : (
                  botThoughts.slice(0, 4).map((t, idx) => (
                    <div
                      key={t.id}
                      className={`px-2 py-1.5 border text-[11px] font-mono leading-snug ${
                        idx === 0
                          ? 'border-zinc-600 bg-zinc-950 text-white'
                          : 'border-zinc-900 bg-black text-zinc-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#EAD477]">{t.piece}</span>
                        {t.attack > 0 && (
                          <span className="text-[10px] font-bold text-[#C24346]">
                            +{t.attack} ATK
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5">{t.reason}</div>
                    </div>
                  ))
                )}
              </div>
              <div className="pt-1 border-t border-zinc-900 flex items-center justify-between text-[10px] font-mono text-zinc-500">
                <span>Press R to Rematch</span>
                <span>B2B ×{Math.max(0, botStats.b2b - 1)}</span>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT BOARD: HIGH-LEVEL VINCEHD BOT */}
        <TetrioBoardFrame
          visualRef={botVisualRef}
          cellSize={botConfig.spectateMode ? 28 : 24}
          paused={paused}
          hold={botHold}
          canHold={botCanHold}
          queue={botQueue}
          stats={botStats}
          sideCallout={botCallout}
          boardTag={`${botConfig.name.toUpperCase()} · INCOMING ${botIncomingGarbage}G`}
          bottomTopStat={botStats.score.toLocaleString()}
          primaryCounterValue={String(botStats.attackSent)}
          primaryCounterLabel="ATK"
          progressPips={Math.min(5, Math.max(0, botStats.b2b))}
          vsLabel="APM"
          vsValue={botStats.apm.toFixed(1)}
          vsSub={`${botStats.pps.toFixed(2)} PPS`}
          testId="bot-board-canvas"
        />
      </div>
    </div>
  );
}
